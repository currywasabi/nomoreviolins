import type { Chart, ChartNote } from '../music/chart';
import type { Fingering, StringIndex } from '../music/pitch';

/** 활 노트 경계 앞뒤로 이만큼은 이웃 노트를 짚어도 인정(초, 곡 시간) */
export const GRACE = 0.06;
/** 누르는 순간 판정하는 노트(꾸밈음·피치카토)의 허용 범위 ±(초) */
export const TAP_WINDOW = 0.1;
/** 점수 계산에서 탭 노트 하나를 몇 초어치 활 노트로 칠지 */
const TAP_WEIGHT = 0.15;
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

export interface JudgeInput {
  now: number;
  fingerings: readonly Fingering[];
  /** 활로 소리가 나는 중 */
  sounding: boolean;
  /** 이번 프레임에 스페이스(왼손 피치카토)를 눌렀나 */
  pluck: boolean;
}

export interface JudgeFrame {
  state: JudgeState;
  /** 지금 판정 중인 활 노트 */
  note: ChartNote | null;
  /** 활로 켤 때 낼 노트(운지가 맞은 활 노트·꾸밈음). 이 노트의 음을 낸다 */
  matched: ChartNote | null;
  /** 이번 프레임에 맞게 튕긴 피치카토 노트 */
  plucked: ChartNote | null;
}

export interface JudgeResult {
  /** 0..1 */
  accuracy: number;
  perfect: number;
  total: number;
  grade: string;
  comment: string;
}

/**
 * 판정
 * - 활 노트(단음·더블스톱): 노트 시간 동안 "울리는 음 = 정답 음"이면서 활 소리가 나는 시간만큼 칠한다.
 *   더블스톱의 개방현은 자동으로 같이 울린다(짚는 쪽 키만 맞으면 됨). 틀린 음이 섞이면 실패.
 * - 꾸밈음: 노트 시각 ±TAP_WINDOW 안에, 활을 켜면서 그 운지가 맞은 순간이 있으면 성공.
 * - 왼손 피치카토: 노트 시각 ±TAP_WINDOW 안에, 그 운지로 스페이스를 누르면 성공(활 필요 없음).
 */
export class Judge {
  /** 활 노트별 칠한 구간 [시작, 끝] (곡 시간) */
  readonly fills = new Map<ChartNote, [number, number][]>();
  /** 성공한 탭 노트(꾸밈음·피치카토) */
  readonly taps = new Set<ChartNote>();
  private readonly bowNotes: ChartNote[];
  private readonly tapNotes: ChartNote[];
  private prevNow: number | null = null;
  private lastHit: ChartNote | null = null;

  constructor(private readonly chart: Chart) {
    this.bowNotes = chart.melody.filter((n) => n.kind === 'bow');
    this.tapNotes = chart.melody.filter((n) => n.kind !== 'bow');
  }

  reset(): void {
    this.fills.clear();
    this.taps.clear();
    this.prevNow = null;
    this.lastHit = null;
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
    }
    return null;
  }

  /** 매 프레임. 일시정지 중엔 부르지 않는다 */
  update(input: JudgeInput): JudgeFrame {
    const { now, fingerings, sounding, pluck } = input;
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
      if (matched && sounding) state = 'hit';
      else if (matched) state = 'silent';
      else state = sounding ? 'wrong' : 'miss';
    }

    // 직전 프레임까지 맞게 켜던 노트가 끝났으면, 그 노트의 남은 끝부분(프레임 사이)도 칠한다
    const last = this.lastHit;
    if (last && last !== note) this.paint(last, from, last.time + last.duration);
    const bowHit = !!note && !!bowMatched && sounding;
    if (bowHit) this.paint(note!, Math.max(from, note!.time), Math.min(now, note!.time + note!.duration));
    this.lastHit = bowHit ? note : null;

    return { state, note, matched, plucked };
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
        ? ['S', '바흐가 무덤에서 기립박수']
        : accuracy >= 0.85
          ? ['A', '제법인데?']
          : accuracy >= 0.7
            ? ['B', '이웃이 참는 중']
            : accuracy >= 0.5
              ? ['C', '고양이가 도망감']
              : ['F', 'No more violins.'];
    return { accuracy, perfect, total: this.chart.melody.length, grade, comment };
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

/**
 * 울리는 음이 정확히 이 노트인가.
 * - 짚는 음이 없는 노트(개방현만): 키를 안 누른 상태 + 그 현
 * - 짚는 음이 있는 노트: 눌린 운지가 짚는 음들과 정확히 같아야 함(개방현은 자동으로 같이 울림)
 */
export function matches(n: ChartNote, fingerings: readonly Fingering[]): boolean {
  const fingered = n.parts.filter((p) => p.finger > 0);
  if (fingered.length === 0) {
    return fingerings.length === 1 && fingerings[0].finger === 0 && n.parts.some((p) => p.string === fingerings[0].string);
  }
  return (
    fingerings.length === fingered.length &&
    fingered.every((p) => fingerings.some((f) => f.string === p.string && f.finger === p.finger))
  );
}
