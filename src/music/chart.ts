import { noteToMidi, type Finger, type Fingering, type StringIndex, type Tuning, STRINGS } from './pitch';

/**
 * 채보 형식 (사람이 쓰기 쉬운 문자열)
 *
 *   마디는 "|" 로 구분, 각 마디 박 수 합이 박자표와 맞아야 한다(틀리면 에러). 꾸밈음은 박에 안 셈.
 *   토큰: 음[+음…]:길이[플래그]
 *     F#5:0.25       16분음표 (4분음표 = 1박). 셋잇단은 분수로: E6:1/3
 *     A3+A4:0.5      더블스톱(선율) / 화음(반주)
 *     r:1.5          쉼표
 *     A5:g           꾸밈음 — 다음 음 바로 앞에 아주 짧게 ("따닥", 누르는 순간 판정)
 *     E5:0.25p       왼손 피치카토 (스페이스로 튕김, 누르는 순간 판정)
 *     F#5:4~         다음 토큰(같은 음)과 이어붙임(붙임줄)
 *     B5@E3:0.25     운지 직접 지정: E현 3번 손가락 (음마다 붙일 수 있음)
 *     E4:2*          (활) 트레몰로 노트: 활을 빠르게 왔다 갔다 해야 칠해진다 (E4:2~* 처럼 붙임줄과 함께 써도 됨)
 *     A4/B4:1        왼손 트레몰로(트릴): A4 와 B4 운지를 빠르게 번갈아야 칠해진다. 앞이 기본 음. 단음만
 *
 * 선율의 운지는 기본 음 배정(Tuning)에서 자동으로 찾는다 (findFingering 참고).
 */

export interface SongDef {
  id: string;
  title: string;
  /** 메인 페이지 곡 칸에 쓰는 짧은 이름 */
  shortTitle?: string;
  composer: string;
  /** 출처·라이선스 표기 (곡 정보에 보여 줌) */
  credit?: string;
  /** S등급 한마디 */
  cheer?: string;
  /** 4분음표 기준 */
  bpm: number;
  beatsPerBar: number;
  tuning: Tuning;
  melody: string;
  accompaniment?: Record<string, string>;
  /** 반주 트랙별 음량(없으면 기본값) */
  accompanimentGain?: Record<string, number>;
}

/** 꾸밈음 하나의 길이(박) */
export const GRACE_BEATS = 1 / 16;

export type NoteKind = 'bow' | 'grace' | 'pizz';

export interface NotePart extends Fingering {
  /** 실제로 나야 하는 음 */
  midi: number;
}

export interface ChartNote {
  kind: NoteKind;
  /** 1개 = 단음, 2개 이상 = 더블스톱 (현 번호 순) */
  parts: NotePart[];
  /** 박(4분음표 단위) */
  beat: number;
  beats: number;
  /** 초 (배속 1 기준 곡 시간) */
  time: number;
  duration: number;
  /** (활) 트레몰로로 켜야 하는 노트 */
  tremolo: boolean;
  /** 왼손 트레몰로: 기본 음과 번갈아 짚을 음. 없으면 null (단음 활 노트만) */
  alt: NotePart | null;
}

export interface AccompNote {
  beat: number;
  beats: number;
  time: number;
  duration: number;
  midis: number[];
}

export interface Chart {
  id: string;
  title: string;
  composer: string;
  credit?: string;
  cheer: string;
  bpm: number;
  beatsPerBar: number;
  tuning: Tuning;
  /** 시간 순. bow·grace·pizz 섞여 있음 */
  melody: ChartNote[];
  accompaniment: Record<string, AccompNote[]>;
  accompanimentGain: Record<string, number>;
  /** 곡 길이(초, 배속 1) */
  length: number;
}

interface RawPart {
  name: string;
  override?: Fingering;
  /** 왼손 트레몰로로 번갈아 짚을 음 */
  alt?: string;
}

interface RawEvent {
  beat: number;
  beats: number;
  parts: RawPart[]; // 빈 배열 = 쉼표
  kind: NoteKind;
  tremolo: boolean;
}

export function buildChart(def: SongDef): Chart {
  const spb = 60 / def.bpm;
  const melodyRaw = parseTrack(def.melody, def.beatsPerBar, 'melody');
  const melody: ChartNote[] = melodyRaw
    .filter((e) => e.parts.length > 0)
    .map((e) => {
      const where = `beat ${e.beat}`;
      const parts = assignChord(def.tuning, e.parts, where);
      let alt: NotePart | null = null;
      const altName = e.parts[0].alt;
      if (altName) {
        if (e.parts.length !== 1 || e.kind !== 'bow') throw new Error(`${where}: left-hand tremolo is for single bowed notes`);
        const others = assignChord(def.tuning, [{ name: altName }], where);
        alt = others[0];
        if (alt.string === parts[0].string && alt.finger === parts[0].finger) {
          throw new Error(`${where}: left-hand tremolo needs two different fingerings (${e.parts[0].name}/${altName})`);
        }
      }
      return {
        kind: e.kind,
        parts,
        beat: e.beat,
        beats: e.beats,
        time: e.beat * spb,
        duration: e.beats * spb,
        tremolo: e.tremolo,
        alt,
      };
    })
    .sort((a, b) => a.time - b.time);

  const accompaniment: Record<string, AccompNote[]> = {};
  let lengthBeats = endBeat(melodyRaw);
  for (const [name, src] of Object.entries(def.accompaniment ?? {})) {
    const raw = parseTrack(src, def.beatsPerBar, name);
    lengthBeats = Math.max(lengthBeats, endBeat(raw));
    accompaniment[name] = raw
      .filter((e) => e.parts.length > 0)
      .map((e) => ({
        beat: e.beat,
        beats: e.beats,
        time: e.beat * spb,
        duration: e.beats * spb,
        midis: e.parts.map((p) => noteToMidi(p.name)),
      }));
  }

  return {
    id: def.id,
    title: def.title,
    composer: def.composer,
    credit: def.credit,
    cheer: def.cheer ?? '기립박수',
    bpm: def.bpm,
    beatsPerBar: def.beatsPerBar,
    tuning: def.tuning,
    melody,
    accompaniment,
    accompanimentGain: def.accompanimentGain ?? {},
    length: lengthBeats * spb,
  };
}

/** 사람이 볼 운지 표시용: 노트를 내는 키들 */
export function partsLabel(parts: readonly NotePart[], keyLabel: (f: Fingering) => string | null): string {
  return parts.map((p) => keyLabel(p) ?? '○').join('+');
}

// ───────────────────────── 운지 찾기

interface Candidate extends Fingering {
  cost: number;
}

/**
 * 한 음을 낼 수 있는 운지 후보 (싼 것부터).
 *   0  기본 배정에 있는 음
 *   1~2 조성 밖 음: 손가락을 반음 옮겨 짚음 (# 이면 올려 짚기, 아니면 내려 짚기 우선)
 *   10+ 범위 밖 고음: 한 옥타브(두 옥타브) 아래 같은 음이름의 키 — 소리는 실제 높은 음
 */
function candidates(tuning: Tuning, midi: number, name: string): Candidate[] {
  const out: Candidate[] = [];
  const sharp = name.includes('#');
  for (let oct = 0; oct <= 2; oct++) {
    const m = midi - 12 * oct;
    const base = oct * 10;
    for (let s = 0; s < 4; s++) {
      tuning.pitches[s].forEach((p, f) => {
        const fingering = { string: s as StringIndex, finger: f as Finger };
        if (p === m) out.push({ ...fingering, cost: base });
        else if (f > 0 && p === (sharp ? m - 1 : m + 1)) out.push({ ...fingering, cost: base + 1 });
        else if (f > 0 && p === (sharp ? m + 1 : m - 1)) out.push({ ...fingering, cost: base + 2 });
      });
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/** 단음·더블스톱의 운지. 더블스톱은 서로 다른 현이어야 하므로 비용 합이 가장 작은 조합을 고른다 */
function assignChord(tuning: Tuning, raw: RawPart[], where: string): NotePart[] {
  const lists = raw.map((p) => {
    const midi = noteToMidi(p.name);
    const c = p.override ? [{ ...p.override, cost: 0 }] : candidates(tuning, midi, p.name);
    if (c.length === 0) throw new Error(`${where}: no fingering for ${p.name} — specify with @ (e.g. ${p.name}@E3)`);
    return c.map((x) => ({ ...x, midi }));
  });
  let best: (Candidate & { midi: number })[] | null = null;
  let bestCost = Infinity;
  const pick = (i: number, acc: (Candidate & { midi: number })[], cost: number) => {
    if (cost >= bestCost) return;
    if (i === lists.length) {
      best = acc.slice();
      bestCost = cost;
      return;
    }
    for (const c of lists[i]) {
      if (acc.some((a) => a.string === c.string)) continue;
      acc.push(c);
      pick(i + 1, acc, cost + c.cost);
      acc.pop();
    }
  };
  pick(0, [], 0);
  if (!best) throw new Error(`${where}: double stop ${raw.map((p) => p.name).join('+')} needs different strings`);
  return (best as (Candidate & { midi: number })[])
    .map(({ string, finger, midi }) => ({ string, finger, midi }))
    .sort((a, b) => a.string - b.string);
}

// ───────────────────────── 문자열 해석

function parseTrack(src: string, beatsPerBar: number, label: string): RawEvent[] {
  const out: RawEvent[] = [];
  let beat = 0;
  let tiePending = false;
  let graces: RawPart[][] = [];
  const bars = src
    .split('|')
    .map((b) => b.trim())
    .filter(Boolean);
  bars.forEach((bar, bi) => {
    let barBeats = 0;
    for (const tok of bar.split(/\s+/)) {
      const m = /^(.+):(g|[\d.]+(?:\/\d+)?)([~p*]*)$/.exec(tok);
      if (!m) throw new Error(`${label} bar ${bi + 1}: bad token "${tok}"`);
      const parts: RawPart[] =
        m[1] === 'r'
          ? []
          : m[1].split('+').map((p) => {
              const pm = /^([A-G][#b]?-?\d)(?:\/([A-G][#b]?-?\d))?(?:@([GDAE])(\d))?$/.exec(p);
              if (!pm) throw new Error(`${label} bar ${bi + 1}: bad note "${p}" in "${tok}"`);
              return {
                name: pm[1],
                alt: pm[2],
                override: pm[3]
                  ? { string: STRINGS.indexOf(pm[3] as 'G') as StringIndex, finger: Number(pm[4]) as Finger }
                  : undefined,
              };
            });

      if (m[2] === 'g') {
        graces.push(parts);
        continue;
      }
      // 모아 둔 꾸밈음을 이 음 바로 앞에 놓고, 앞 음이 겹치면 그만큼 줄인다
      if (graces.length > 0) {
        const start = beat - graces.length * GRACE_BEATS;
        const prev = out[out.length - 1];
        if (prev && prev.kind !== 'grace' && prev.beat + prev.beats > start) prev.beats = Math.max(GRACE_BEATS, start - prev.beat);
        graces.forEach((g, i) =>
          out.push({ beat: start + i * GRACE_BEATS, beats: GRACE_BEATS, parts: g, kind: 'grace', tremolo: false }),
        );
        graces = [];
      }

      const beats = parseBeats(m[2]);
      const kind: NoteKind = m[3].includes('p') ? 'pizz' : 'bow';
      const tremolo = m[3].includes('*');
      const prev = out[out.length - 1];
      const key = (ps: RawPart[]) => ps.map((p) => p.name + (p.alt ? '/' + p.alt : '')).join('+');
      if (tiePending && prev && prev.kind === kind && key(prev.parts) === key(parts)) {
        prev.beats += beats;
        prev.tremolo ||= tremolo;
      } else {
        out.push({ beat, beats, parts, kind, tremolo });
      }
      tiePending = m[3].includes('~');
      beat += beats;
      barBeats += beats;
    }
    if (Math.abs(barBeats - beatsPerBar) > 1e-6) {
      throw new Error(`${label} bar ${bi + 1}: ${barBeats} beats (expected ${beatsPerBar})`);
    }
  });
  if (graces.length > 0) throw new Error(`${label}: grace notes at the end with no main note`);
  return out;
}

/** "0.25" 또는 "1/3" */
function parseBeats(s: string): number {
  const [a, b] = s.split('/');
  return b ? Number(a) / Number(b) : Number(a);
}

function endBeat(events: RawEvent[]): number {
  return events.reduce((m, e) => Math.max(m, e.beat + e.beats), 0);
}
