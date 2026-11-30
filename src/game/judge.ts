import type { Chart, ChartNote } from '../music/chart';
import type { Fingering } from '../music/pitch';

/** 노트 경계 앞뒤로 이만큼은 이웃 노트를 짚어도 인정(초, 곡 시간) */
export const GRACE = 0.06;
/** 이 비율 이상 칠하면 '완벽' */
const PERFECT_RATIO = 0.9;

export type JudgeState =
  /** 노트 없음(준비·끝) */
  | 'idle'
  /** 맞는 운지 + 활 소리 → 칠해짐 */
  | 'hit'
  /** 운지는 맞는데 소리가 안 남(활을 안 켬) */
  | 'silent'
  /** 틀린 음이 남 */
  | 'wrong'
  /** 틀린 운지 + 소리 없음 */
  | 'miss';

export interface JudgeFrame {
  state: JudgeState;
  /** 지금 판정 중인 노트 */
  note: ChartNote | null;
  /** 운지가 맞은 노트(경계 근처면 이웃 노트일 수 있음). 이 노트의 음을 낸다 */
  matched: ChartNote | null;
}

export interface JudgeResult {
  /** 0..1, 전체 노트 길이 대비 칠한 시간 */
  accuracy: number;
  perfect: number;
  total: number;
  grade: string;
  comment: string;
}

/**
 * 판정: 노트 시간 동안 "울리는 음 = 정답 음(하나)" 이면서 활 소리가 나는 시간만큼 칠한다.
 * 틀린 음이 하나라도 섞이면(더블스톱 등) 실패.
 */
export class Judge {
  /** 노트별 칠한 구간 [시작, 끝] (곡 시간) */
  readonly fills = new Map<ChartNote, [number, number][]>();
  private prevNow: number | null = null;
  private lastHit: ChartNote | null = null;

  constructor(private readonly chart: Chart) {}

  reset(): void {
    this.fills.clear();
    this.prevNow = null;
    this.lastHit = null;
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
   */
  update(now: number, fingerings: readonly Fingering[], sounding: boolean): JudgeFrame {
    const from = this.prevNow ?? now;
    this.prevNow = now;
    const { note, neighbors } = this.candidates(now);
    if (!note) return { state: 'idle', note: null, matched: null };

    const matched = [note, ...neighbors].find((n) => matches(n, fingerings)) ?? null;
    let state: JudgeState;
    if (matched && sounding) state = 'hit';
    else if (matched) state = 'silent';
    else state = sounding ? 'wrong' : 'miss';

    // 직전 프레임까지 맞게 켜던 노트가 끝났으면, 그 노트의 남은 끝부분(프레임 사이)도 칠한다
    const last = this.lastHit;
    if (last && last !== note) this.paint(last, from, last.time + last.duration);
    if (state === 'hit') this.paint(note, Math.max(from, note.time), Math.min(now, note.time + note.duration));
    this.lastHit = state === 'hit' ? note : null;
    return { state, note, matched };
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
        ? ['S', '바흐가 무덤에서 기립박수']
        : accuracy >= 0.85
          ? ['A', '제법인데?']
          : accuracy >= 0.7
            ? ['B', '이웃이 참는 중']
            : accuracy >= 0.5
              ? ['C', '고양이가 도망감']
              : ['F', 'No more violins.'];
    return { accuracy, perfect, total, grade, comment };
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

/** 울리는 음이 정확히 이 노트 하나인가 */
function matches(n: ChartNote, fingerings: readonly Fingering[]): boolean {
  return fingerings.length === 1 && fingerings[0].string === n.string && fingerings[0].finger === n.finger;
}
