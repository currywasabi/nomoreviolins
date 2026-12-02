import { noteToMidi, type Finger, type Fingering, type StringIndex, type Tuning, STRINGS } from './pitch';

/**
 * 채보 형식 (사람이 쓰기 쉬운 문자열)
 *
 *   마디는 "|" 로 구분, 각 마디 박 수 합이 박자표와 맞아야 한다(틀리면 에러).
 *   토큰: 음이름:박[~][@현손가락]
 *     F#5:0.25       F#5 16분음표 (4분음표 = 1박)
 *     A3+D4:2        화음(반주용)
 *     r:1.5          쉼표
 *     F#5:4~         다음 토큰(같은 음)과 이어붙임(붙임줄, 마디를 넘어가도 됨)
 *     B5:0.25@E3     운지 직접 지정: E현 3번 손가락
 *     E4:2*          트레몰로 노트: 활을 빠르게 왔다 갔다 해야 칠해진다 (E4:2~* 처럼 붙임줄과 함께 써도 됨)
 *     A4/B4:1        왼손 트레몰로(트릴): A4 와 B4 운지를 빠르게 번갈아야 칠해진다. 앞이 기본 음.
 *
 * 선율의 운지는 기본 음 배정(Tuning)에서 자동으로 찾는다.
 *   - 배정에 있는 음 → 그 현·손가락
 *   - 조성 밖 음 → 반음 옆 손가락을 옮겨 짚음. 이름에 # 이 있으면 올려 짚기, 아니면 내려 짚기 우선
 *   - 그래도 없으면 @ 로 직접 지정해야 한다
 */

export interface SongDef {
  title: string;
  composer: string;
  /** S등급 한마디 */
  cheer: string;
  /** 4분음표 기준 */
  bpm: number;
  beatsPerBar: number;
  tuning: Tuning;
  melody: string;
  accompaniment: Record<string, string>;
  /** 반주 트랙별 음량(없으면 기본값) */
  accompanimentGain?: Record<string, number>;
}

export interface ChartNote extends Fingering {
  /** 박(4분음표 단위) */
  beat: number;
  beats: number;
  /** 초 (배속 1 기준 곡 시간) */
  time: number;
  duration: number;
  /** 실제로 나야 하는 음 */
  midi: number;
  /** 트레몰로로 켜야 하는 노트 */
  tremolo: boolean;
  /** 왼손 트레몰로: 기본 음과 번갈아 짚을 음. 없으면 null */
  alt: AltPitch | null;
}

export interface AltPitch extends Fingering {
  midi: number;
}

export interface AccompNote {
  beat: number;
  beats: number;
  time: number;
  duration: number;
  midis: number[];
}

export interface Chart {
  title: string;
  composer: string;
  cheer: string;
  bpm: number;
  beatsPerBar: number;
  tuning: Tuning;
  melody: ChartNote[];
  accompaniment: Record<string, AccompNote[]>;
  accompanimentGain: Record<string, number>;
  /** 곡 길이(초, 배속 1) */
  length: number;
}

interface RawEvent {
  beat: number;
  beats: number;
  names: string[]; // 빈 배열 = 쉼표
  override?: Fingering;
  tremolo: boolean;
}

export function buildChart(def: SongDef): Chart {
  const spb = 60 / def.bpm;
  const melodyRaw = parseTrack(def.melody, def.beatsPerBar, 'melody');
  const melody: ChartNote[] = melodyRaw
    .filter((e) => e.names.length > 0)
    .map((e) => {
      if (e.names.length !== 1) throw new Error(`melody chord not supported at beat ${e.beat}`);
      const [mainName, altName, extra] = e.names[0].split('/');
      if (extra !== undefined) throw new Error(`left-hand tremolo takes two notes at beat ${e.beat}: ${e.names[0]}`);
      const midi = noteToMidi(mainName);
      const f = e.override ?? assignFingering(def.tuning, midi, mainName);
      let alt: AltPitch | null = null;
      if (altName) {
        const altMidi = noteToMidi(altName);
        alt = { ...assignFingering(def.tuning, altMidi, altName), midi: altMidi };
        if (alt.string === f.string && alt.finger === f.finger) {
          throw new Error(`left-hand tremolo needs two different fingerings at beat ${e.beat}: ${e.names[0]}`);
        }
      }
      return {
        ...f,
        midi,
        tremolo: e.tremolo,
        alt,
        beat: e.beat,
        beats: e.beats,
        time: e.beat * spb,
        duration: e.beats * spb,
      };
    });

  const accompaniment: Record<string, AccompNote[]> = {};
  let lengthBeats = endBeat(melodyRaw);
  for (const [name, src] of Object.entries(def.accompaniment)) {
    const raw = parseTrack(src, def.beatsPerBar, name);
    lengthBeats = Math.max(lengthBeats, endBeat(raw));
    accompaniment[name] = raw
      .filter((e) => e.names.length > 0)
      .map((e) => ({
        beat: e.beat,
        beats: e.beats,
        time: e.beat * spb,
        duration: e.beats * spb,
        midis: e.names.map(noteToMidi),
      }));
  }

  return {
    title: def.title,
    composer: def.composer,
    cheer: def.cheer,
    bpm: def.bpm,
    beatsPerBar: def.beatsPerBar,
    tuning: def.tuning,
    melody,
    accompaniment,
    accompanimentGain: def.accompanimentGain ?? {},
    length: lengthBeats * spb,
  };
}

/** 지금(곡 시간 t)에 해당하는 선율 노트 */
export function noteAt(chart: Chart, t: number): ChartNote | null {
  for (const n of chart.melody) {
    if (t >= n.time && t < n.time + n.duration) return n;
    if (n.time > t) break;
  }
  return null;
}

export function assignFingering(tuning: Tuning, midi: number, name: string): Fingering {
  for (let s = 0; s < 4; s++) {
    for (let f = 0; f < tuning.pitches[s].length; f++) {
      if (tuning.pitches[s][f] === midi) return { string: s as StringIndex, finger: f as Finger };
    }
  }
  // 조성 밖 음: 같은 손가락을 반음 옮겨 짚는다 (개방현은 못 옮김)
  const sharp = name.includes('#');
  const preferred = sharp ? midi - 1 : midi + 1; // # → 아래 손가락을 올려 짚기 / 그 외 → 위 손가락을 내려 짚기
  const other = sharp ? midi + 1 : midi - 1;
  for (const target of [preferred, other]) {
    for (let s = 0; s < 4; s++) {
      for (let f = 1; f < tuning.pitches[s].length; f++) {
        if (tuning.pitches[s][f] === target) return { string: s as StringIndex, finger: f as Finger };
      }
    }
  }
  throw new Error(`no fingering for ${name} — specify with @ (e.g. ${name}:1@E3)`);
}

function parseTrack(src: string, beatsPerBar: number, label: string): RawEvent[] {
  const out: RawEvent[] = [];
  let beat = 0;
  let tiePending = false;
  const bars = src
    .split('|')
    .map((b) => b.trim())
    .filter(Boolean);
  bars.forEach((bar, bi) => {
    let barBeats = 0;
    for (const tok of bar.split(/\s+/)) {
      const m = /^([^:]+):([\d.]+)([~*]*)(?:@([GDAE])(\d))?$/.exec(tok);
      if (!m) throw new Error(`${label} bar ${bi + 1}: bad token "${tok}"`);
      const names = m[1] === 'r' ? [] : m[1].split('+');
      const beats = Number(m[2]);
      const override = m[4]
        ? { string: STRINGS.indexOf(m[4] as 'G') as StringIndex, finger: Number(m[5]) as Finger }
        : undefined;
      const tremolo = m[3].includes('*');
      const prev = out[out.length - 1];
      if (tiePending && prev && prev.names.join('+') === names.join('+')) {
        prev.beats += beats;
        prev.tremolo ||= tremolo;
      } else {
        out.push({ beat, beats, names, override, tremolo });
      }
      tiePending = m[3].includes('~');
      beat += beats;
      barBeats += beats;
    }
    if (Math.abs(barBeats - beatsPerBar) > 1e-9) {
      throw new Error(`${label} bar ${bi + 1}: ${barBeats} beats (expected ${beatsPerBar})`);
    }
  });
  return out;
}

function endBeat(events: RawEvent[]): number {
  const last = events[events.length - 1];
  return last ? last.beat + last.beats : 0;
}
