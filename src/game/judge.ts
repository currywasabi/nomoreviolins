import type { Chart, ChartNote } from '../music/chart';
import type { Fingering } from '../music/pitch';

/** 노트 경계 앞뒤로 이만큼은 이웃 노트를 짚어도 인정(초, 곡 시간) */
export const GRACE = 0.06;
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

export interface JudgeFrame {
  state: JudgeState;
  /** 지금 판정 중인 노트 */
  note: ChartNote | null;
  /** 운지가 맞은 노트(경계 근처면 이웃 노트일 수 있음) */
  matched: ChartNote | null;
  /** 지금 내야 할 정확한 음(왼손 트레몰로면 기본 음 또는 번갈아 짚는 음) */
  matchedMidi: number | null;
}

/** 노트 하나가 끝났을 때의 평가(팝업·콤보·춤추는 캐릭터용) */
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
  /** 0..1, 전체 노트 길이 대비 칠한 시간 */
  accuracy: number;
  perfect: number;
  total: number;
  maxCombo: number;
  score: number;
  grade: string;
  comment: string;
}

/**
 * 판정: 노트 시간 동안 "울리는 음 = 정답 음(하나)" 이면서 활 소리가 나는 시간만큼 칠한다.
 * 틀린 음이 하나라도 섞이면(더블스톱 등) 실패. 트레몰로 노트는 트레몰로로 켜야 칠해진다.
 * 왼손 트레몰로 노트는 두 운지 중 하나를 짚되, 빠르게 번갈아야 칠해진다.
 * 노트가 끝날 때마다 평가(한마디·콤보·점수)를 낸다.
 */
export class Judge {
  /** 노트별 칠한 구간 [시작, 끝] (곡 시간) */
  readonly fills = new Map<ChartNote, [number, number][]>();
  combo = 0;
  maxCombo = 0;
  score = 0;
  private prevNow: number | null = null;
  private lastHit: ChartNote | null = null;
  /** 다음에 평가할 노트 번호 */
  private rated = 0;
  private pending: NoteRating[] = [];

  constructor(private readonly chart: Chart) {}

  reset(): void {
    this.fills.clear();
    this.prevNow = null;
    this.lastHit = null;
    this.rated = 0;
    this.pending = [];
    this.combo = 0;
    this.maxCombo = 0;
    this.score = 0;
  }

  /** 지금 판정할 노트와, 경계 근처면 이웃 노트 */
  candidates(now: number): { note: ChartNote | null; neighbors: ChartNote[] } {
    const m = this.chart.melody;
    const i = m.findIndex((n) => now >= n.time && now < n.time + n.duration);
    if (i < 0) return { note: null, neighbors: [] };
    const note = m[i];
    const neighbors: ChartNote[] = [];
    if (i > 0 && now - note.time < GRACE) neighbors.push(m[i - 1]);
    if (i + 1 < m.length && note.time + note.duration - now < GRACE) neighbors.push(m[i + 1]);
    return { note, neighbors };
  }

  /**
   * 매 프레임. now = 곡 시간. 일시정지 중엔 부르지 않는다(시간이 안 흐르니 칠해질 것도 없음).
   * tremolo = 지금 활을 트레몰로로 켜는 중인가 / fingerTremolo = 왼손 운지를 빠르게 번갈아 바꾸는 중인가
   */
  update(
    now: number,
    fingerings: readonly Fingering[],
    sounding: boolean,
    tremolo = false,
    fingerTremolo = false,
  ): JudgeFrame {
    const from = this.prevNow ?? now;
    this.prevNow = now;
    const { note, neighbors } = this.candidates(now);

    // 직전 프레임까지 맞게 켜던 노트가 끝났으면, 그 노트의 남은 끝부분(프레임 사이)도 칠한다
    const last = this.lastHit;
    if (last && last !== note) this.paint(last, from, last.time + last.duration);

    let frame: JudgeFrame = { state: 'idle', note: null, matched: null, matchedMidi: null };
    if (note) {
      const matched = [note, ...neighbors].find((n) => matches(n, fingerings)) ?? null;
      let state: JudgeState;
      if (matched && sounding) {
        if (note.tremolo && !tremolo) state = 'flat';
        else if (note.alt && !fingerTremolo) state = 'still';
        else state = 'hit';
      } else if (matched) state = 'silent';
      else state = sounding ? 'wrong' : 'miss';
      if (state === 'hit') this.paint(note, Math.max(from, note.time), Math.min(now, note.time + note.duration));
      const matchedMidi = matched ? (matched.alt && same(matched.alt, fingerings[0]) ? matched.alt.midi : matched.midi) : null;
      frame = { state, note, matched, matchedMidi };
    }
    this.lastHit = frame.state === 'hit' ? note : null;
    this.rateFinished(now);
    return frame;
  }

  /** 지난 프레임 이후 끝난 노트들의 평가를 꺼낸다 */
  takeRatings(): NoteRating[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  /** 노트 하나의 칠한 비율 */
  ratio(note: ChartNote): number {
    const segs = this.fills.get(note);
    if (!segs) return 0;
    return segs.reduce((a, [s, e]) => a + (e - s), 0) / note.duration;
  }

  /** 지금까지 지나온 노트 기준 정확도 (플레이 중 표시용) */
  accuracySoFar(now: number): number {
    let filled = 0;
    let length = 0;
    for (const n of this.chart.melody) {
      if (n.time >= now) break;
      const seen = Math.min(n.duration, now - n.time);
      filled += Math.min(seen, this.ratio(n) * n.duration);
      length += seen;
    }
    return length > 0 ? filled / length : 1;
  }

  result(): JudgeResult {
    const total = this.chart.melody.length;
    let filled = 0;
    let length = 0;
    let perfect = 0;
    for (const n of this.chart.melody) {
      const r = Math.min(1, this.ratio(n));
      filled += r * n.duration;
      length += n.duration;
      if (r >= PERFECT_RATIO) perfect++;
    }
    const accuracy = length > 0 ? filled / length : 0;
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
    return { accuracy, perfect, total, maxCombo: this.maxCombo, score: this.score, grade, comment };
  }

  /** 끝난 노트(끝 + GRACE 지남)를 차례로 평가 */
  private rateFinished(now: number): void {
    const m = this.chart.melody;
    while (this.rated < m.length) {
      const n = m[this.rated];
      if (now < n.time + n.duration + GRACE) break;
      this.rated++;
      const ratio = Math.min(1, this.ratio(n));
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
    const last = segs[segs.length - 1];
    if (last && a - last[1] < 1e-3) last[1] = Math.max(last[1], b);
    else segs.push([a, b]);
  }
}

/** 콤보 10마다 0.5배씩, 최대 3배 */
export function comboMultiplier(combo: number): number {
  return Math.min(3, 1 + Math.floor(combo / 10) * 0.5);
}

/** 노트 한마디 */
function ratingWord(ratio: number, n: ChartNote): string {
  if (ratio >= 0.95) return n.alt ? '따르르르!' : n.tremolo ? '파르르르!' : '브라보!';
  if (ratio >= 0.8) return n.alt ? '따르르!' : n.tremolo ? '파르르!' : '좋아!';
  if (ratio >= COMBO_RATIO) return '그럭저럭';
  if (ratio >= 0.2) return '끼익…';
  return '…?';
}

/** 울리는 음이 정확히 이 노트 하나인가(왼손 트레몰로면 두 운지 중 하나) */
function matches(n: ChartNote, fingerings: readonly Fingering[]): boolean {
  if (fingerings.length !== 1) return false;
  return same(n, fingerings[0]) || (n.alt !== null && same(n.alt, fingerings[0]));
}

function same(a: Fingering, b: Fingering): boolean {
  return a.string === b.string && a.finger === b.finger;
}
