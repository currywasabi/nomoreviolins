import type { Chart, ChartNote, NotePart } from '../music/chart';
import type { Fingering, StringIndex } from '../music/pitch';

/** 활 노트 경계 앞뒤로 이만큼은 이웃 노트를 짚어도 인정(초, 곡 시간) */
export const GRACE = 0.06;
/** 누르는 순간 판정하는 노트(꾸밈음·피치카토)의 허용 범위 ±(초) */
export const TAP_WINDOW = 0.1;
/** 점수 계산에서 탭 노트 하나를 몇 초어치 활 노트로 칠지 */
const TAP_WEIGHT = 0.15;
/** 이 비율 이상 칠하면 '완벽' */
const PERFECT_RATIO = 0.9;
/** 이 비율 이상 칠해야 콤보가 이어진다 */
const COMBO_RATIO = 0.5;
/** 노트 하나 만점(콤보 배율 전) */
const NOTE_POINTS = 1000;

export type JudgeState =
  /** 노트 없음(준비·끝) */
  | 'idle'
  /** 맞는 운지 + 활 소리 → 칠해짐 */
  | 'hit'
  /** 운지는 맞는데 소리가 안 남(활을 안 켬) */
  | 'silent'
  /** 트레몰로 노트인데 활을 길게만 켬(칠해지지 않음) */
  | 'flat'
  /** 왼손 트레몰로 노트인데 손가락을 안 바꿈(칠해지지 않음) */
  | 'still'
  /** 틀린 음이 남 */
  | 'wrong'
  /** 틀린 운지 + 소리 없음 */
  | 'miss';

export interface JudgeInput {
  now: number;
  fingerings: readonly Fingering[];
  /** 활로 소리가 나는 중 */
  sounding: boolean;
  /** 이번 프레임에 스페이스(왼손 피치카토)를 눌렀나 */
  pluck: boolean;
  /** 활을 트레몰로로 켜는 중 */
  tremolo?: boolean;
  /** 왼손 운지를 빠르게 번갈아 바꾸는 중 */
  fingerTremolo?: boolean;
}

export interface JudgeFrame {
  state: JudgeState;
  /** 지금 판정 중인 활 노트 */
  note: ChartNote | null;
  /** 운지가 맞은 노트(활 노트·꾸밈음) */
  matched: ChartNote | null;
  /** 활로 켤 때 낼 정확한 음들(더블스톱의 개방현, 왼손 트레몰로의 번갈아 짚는 음 포함) */
  soundParts: NotePart[] | null;
  /** 이번 프레임에 맞게 튕긴 피치카토 노트 */
  plucked: ChartNote | null;
}

/** 노트 하나가 끝났을 때의 평가(팝업·콤보·춤추는 관객용) */
export interface NoteRating {
  note: ChartNote;
  ratio: number;
  word: string;
  /** 이 노트 뒤의 콤보 (끊겼으면 0) */
  combo: number;
  /** 콤보가 끊겼나(이전 콤보가 있었는데 0이 됨) */
  broke: boolean;
  points: number;
}

export interface JudgeResult {
  /** 0..1 */
  accuracy: number;
  perfect: number;
  total: number;
  maxCombo: number;
  score: number;
  grade: string;
  comment: string;
}

/**
 * 판정
 * - 활 노트(단음·더블스톱): 노트 시간 동안 "울리는 음 = 정답 음"이면서 활 소리가 나는 시간만큼 칠한다.
 *   더블스톱의 개방현은 자동으로 같이 울린다(짚는 쪽 키만 맞으면 됨). 틀린 음이 섞이면 실패.
 * - 꾸밈음: 노트 시각 ±TAP_WINDOW 안에, 활을 켜면서 그 운지가 맞은 순간이 있으면 성공.
 * - 왼손 피치카토: 노트 시각 ±TAP_WINDOW 안에, 그 운지로 스페이스를 누르면 성공(활 필요 없음).
 * - (활) 트레몰로 노트는 트레몰로로 켜야, 왼손 트레몰로 노트는 두 운지를 빠르게 번갈아야 칠해진다.
 * 노트가 끝날 때마다 평가(한마디·콤보·점수)를 낸다. 탭 노트는 성공 = 다 칠한 것으로 친다.
 */
export class Judge {
  /** 활 노트별 칠한 구간 [시작, 끝] (곡 시간) */
  readonly fills = new Map<ChartNote, [number, number][]>();
  /** 성공한 탭 노트(꾸밈음·피치카토) */
  readonly taps = new Set<ChartNote>();
  private readonly bowNotes: ChartNote[];
  private readonly tapNotes: ChartNote[];
  combo = 0;
  maxCombo = 0;
  score = 0;
  private prevNow: number | null = null;
  private lastHit: ChartNote | null = null;
  /** 다음에 평가할 노트 번호 (chart.melody 순) */
  private rated = 0;
  private pending: NoteRating[] = [];

  constructor(private readonly chart: Chart) {
    this.bowNotes = chart.melody.filter((n) => n.kind === 'bow');
    this.tapNotes = chart.melody.filter((n) => n.kind !== 'bow');
  }

  reset(): void {
    this.fills.clear();
    this.taps.clear();
    this.prevNow = null;
    this.lastHit = null;
    this.rated = 0;
    this.pending = [];
    this.combo = 0;
    this.maxCombo = 0;
    this.score = 0;
  }

  /** 지금 판정할 활 노트와, 경계 근처면 이웃 활 노트 */
  candidates(now: number): { note: ChartNote | null; neighbors: ChartNote[] } {
    const m = this.bowNotes;
    const i = m.findIndex((n) => now >= n.time && now < n.time + n.duration);
    if (i < 0) return { note: null, neighbors: [] };
    const note = m[i];
    const neighbors: ChartNote[] = [];
    if (i > 0 && now - note.time < GRACE && m[i - 1].time + m[i - 1].duration >= note.time - 1e-6) neighbors.push(m[i - 1]);
    if (i + 1 < m.length && note.time + note.duration - now < GRACE) neighbors.push(m[i + 1]);
    return { note, neighbors };
  }

  /** 지금 누를 수 있는(범위 안의) 탭 노트 */
  tapsInWindow(now: number, kind?: 'grace' | 'pizz'): ChartNote[] {
    return this.tapNotes.filter((n) => (!kind || n.kind === kind) && Math.abs(now - n.time) <= TAP_WINDOW);
  }

  /**
   * 키를 안 눌렀을 때 울릴 개방현. 지금(또는 곧) 개방현을 요구하는 노트가 있으면 그 현.
   * (키 없이 켜기 = 개방현 규칙)
   */
  openStringHint(now: number): StringIndex | null {
    const { note, neighbors } = this.candidates(now);
    const near = [...this.tapsInWindow(now), note, ...neighbors];
    for (const n of near) {
      if (n && n.parts.every((p) => p.finger === 0)) return n.parts[0].string;
      if (n?.alt?.finger === 0) return n.alt.string; // 왼손 트레몰로의 개방현 쪽
    }
    return null;
  }

  /** 매 프레임. 일시정지 중엔 부르지 않는다 */
  update(input: JudgeInput): JudgeFrame {
    const { now, fingerings, sounding, pluck, tremolo = false, fingerTremolo = false } = input;
    const from = this.prevNow ?? now;
    this.prevNow = now;

    // 꾸밈음: 범위 안에서 운지가 맞으면 그 음을 내고, 활도 켜고 있으면 성공
    const grace = this.tapsInWindow(now, 'grace').find((n) => matches(n, fingerings)) ?? null;
    if (grace && sounding) this.taps.add(grace);

    // 왼손 피치카토: 스페이스를 누른 순간, 범위 안의 아직 안 친 노트 중 운지가 맞는 가장 가까운 것
    let plucked: ChartNote | null = null;
    if (pluck) {
      plucked =
        this.tapsInWindow(now, 'pizz')
          .filter((n) => !this.taps.has(n) && matches(n, fingerings))
          .sort((a, b) => Math.abs(now - a.time) - Math.abs(now - b.time))[0] ?? null;
      if (plucked) this.taps.add(plucked);
    }

    // 활 노트
    const { note, neighbors } = this.candidates(now);
    const bowMatched = note ? ([note, ...neighbors].find((n) => matches(n, fingerings)) ?? null) : null;
    const matched = grace ?? bowMatched;

    let state: JudgeState = 'idle';
    if (note || grace) {
      if (matched && sounding) {
        if (matched === note && note.tremolo && !tremolo) state = 'flat';
        else if (matched === note && note.alt && !fingerTremolo) state = 'still';
        else state = 'hit';
      } else if (matched) state = 'silent';
      else state = sounding ? 'wrong' : 'miss';
    }

    // 직전 프레임까지 맞게 켜던 노트가 끝났으면, 그 노트의 남은 끝부분(프레임 사이)도 칠한다
    const last = this.lastHit;
    if (last && last !== note) this.paint(last, from, last.time + last.duration);
    const technique = !note || ((!note.tremolo || tremolo) && (!note.alt || fingerTremolo));
    const bowHit = !!note && !!bowMatched && sounding && (bowMatched !== note || technique);
    if (bowHit) this.paint(note!, Math.max(from, note!.time), Math.min(now, note!.time + note!.duration));
    this.lastHit = bowHit ? note : null;
    this.rateFinished(now);

    const soundParts = matched ? soundOf(matched, fingerings) : null;
    return { state, note, matched, soundParts, plucked };
  }

  /** 지난 프레임 이후 끝난 노트들의 평가를 꺼낸다 */
  takeRatings(): NoteRating[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  /** 활 노트 하나의 칠한 비율 */
  ratio(note: ChartNote): number {
    const segs = this.fills.get(note);
    if (!segs) return 0;
    return segs.reduce((a, [s, e]) => a + (e - s), 0) / note.duration;
  }

  /** 지금까지 지나온 노트 기준 정확도 (플레이 중 표시용) */
  accuracySoFar(now: number): number {
    let got = 0;
    let max = 0;
    for (const n of this.chart.melody) {
      if (n.kind === 'bow') {
        if (n.time >= now) continue;
        const seen = Math.min(n.duration, now - n.time);
        got += Math.min(seen, this.ratio(n) * n.duration);
        max += seen;
      } else if (n.time + TAP_WINDOW < now) {
        got += this.taps.has(n) ? TAP_WEIGHT : 0;
        max += TAP_WEIGHT;
      }
    }
    return max > 0 ? got / max : 1;
  }

  result(): JudgeResult {
    let got = 0;
    let max = 0;
    let perfect = 0;
    for (const n of this.chart.melody) {
      if (n.kind === 'bow') {
        const r = Math.min(1, this.ratio(n));
        got += r * n.duration;
        max += n.duration;
        if (r >= PERFECT_RATIO) perfect++;
      } else {
        const hit = this.taps.has(n);
        got += hit ? TAP_WEIGHT : 0;
        max += TAP_WEIGHT;
        if (hit) perfect++;
      }
    }
    const accuracy = max > 0 ? got / max : 0;
    const [grade, comment] =
      accuracy >= 0.95
        ? ['S', this.chart.cheer]
        : accuracy >= 0.85
          ? ['A', '제법인데?']
          : accuracy >= 0.7
            ? ['B', '이웃이 참는 중']
            : accuracy >= 0.5
              ? ['C', '고양이가 도망감']
              : ['F', 'No more violins.'];
    return { accuracy, perfect, total: this.chart.melody.length, maxCombo: this.maxCombo, score: this.score, grade, comment };
  }

  /** 끝난 노트(활 노트는 끝 + GRACE, 탭 노트는 시각 + TAP_WINDOW 지남)를 차례로 평가 */
  private rateFinished(now: number): void {
    const m = this.chart.melody;
    while (this.rated < m.length) {
      const n = m[this.rated];
      const done = n.kind === 'bow' ? n.time + n.duration + GRACE : n.time + TAP_WINDOW;
      if (now < done) break;
      this.rated++;
      const ratio = n.kind === 'bow' ? Math.min(1, this.ratio(n)) : this.taps.has(n) ? 1 : 0;
      const before = this.combo;
      this.combo = ratio >= COMBO_RATIO ? this.combo + 1 : 0;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      const points = Math.round(ratio * NOTE_POINTS * comboMultiplier(this.combo));
      this.score += points;
      this.pending.push({ note: n, ratio, word: ratingWord(ratio, n), combo: this.combo, broke: before > 0 && this.combo === 0, points });
    }
  }

  private paint(note: ChartNote, a: number, b: number): void {
    if (b <= a) return;
    let segs = this.fills.get(note);
    if (!segs) this.fills.set(note, (segs = []));
    const lastSeg = segs[segs.length - 1];
    if (lastSeg && a - lastSeg[1] < 1e-3) lastSeg[1] = Math.max(lastSeg[1], b);
    else segs.push([a, b]);
  }
}

/** 콤보 10마다 0.5배씩, 최대 3배 */
export function comboMultiplier(combo: number): number {
  return Math.min(3, 1 + Math.floor(combo / 10) * 0.5);
}

/** 노트 한마디 */
function ratingWord(ratio: number, n: ChartNote): string {
  if (n.kind !== 'bow') return ratio > 0 ? (n.kind === 'pizz' ? '퉁!' : '따닥!') : '…?';
  if (ratio >= 0.95) return n.alt ? '따르르르!' : n.tremolo ? '파르르르!' : '브라보!';
  if (ratio >= 0.8) return n.alt ? '따르르!' : n.tremolo ? '파르르!' : '좋아!';
  if (ratio >= COMBO_RATIO) return '그럭저럭';
  if (ratio >= 0.2) return '끼익…';
  return '…?';
}

/** 운지가 맞은 노트를 켤 때 실제로 낼 음들 (왼손 트레몰로면 지금 짚은 쪽) */
function soundOf(n: ChartNote, fingerings: readonly Fingering[]): NotePart[] {
  if (n.alt && fingerings.length === 1 && same(n.alt, fingerings[0])) return [n.alt];
  return n.parts;
}

function same(a: Fingering, b: Fingering): boolean {
  return a.string === b.string && a.finger === b.finger;
}

/**
 * 울리는 음이 정확히 이 노트인가.
 * - 왼손 트레몰로 노트: 기본 음 또는 번갈아 짚는 음 중 하나
 * - 짚는 음이 없는 노트(개방현만): 키를 안 누른 상태 + 그 현
 * - 짚는 음이 있는 노트: 눌린 운지가 짚는 음들과 정확히 같아야 함(개방현은 자동으로 같이 울림)
 */
export function matches(n: ChartNote, fingerings: readonly Fingering[]): boolean {
  if (n.alt && fingerings.length === 1 && same(n.alt, fingerings[0])) return true;
  const fingered = n.parts.filter((p) => p.finger > 0);
  if (fingered.length === 0) {
    return fingerings.length === 1 && fingerings[0].finger === 0 && n.parts.some((p) => p.string === fingerings[0].string);
  }
  return (
    fingerings.length === fingered.length &&
    fingered.every((p) => fingerings.some((f) => f.string === p.string && f.finger === p.finger))
  );
}
