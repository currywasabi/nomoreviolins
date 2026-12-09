import type { Room } from './room';

/**
 * 연주 상태 전송: 오디오가 아니라 "지금 어느 현을 어떤 음·세기로 켜고 있나"만 보낸다.
 * 받는 쪽이 자기 샘플로 다시 합성하므로 틀린 음·약한 소리·끊김이 연주자가 낸 그대로 들린다.
 *
 *   play/s (fast)     : 연주 상태 한 프레임. 값이 바뀔 때만(최대 약 30Hz) + 안 바뀌어도 주기적으로(연결이 살아 있다는 신호)
 *   play/p (reliable) : 왼손 피치카토 한 번 (놓치면 안 되는 사건)
 * 시각(t)은 곡 시간이다. 모두의 곡 시계가 같은 순간에 0 이라서 받는 쪽이 그대로 맞춰 재생한다.
 */
export interface PlayFrame {
  /** 곡 시간(초) */
  t: number;
  /** 현(0~3)별 울리는 음의 midi. 안 울리면 0 */
  m: [number, number, number, number];
  /** 활 소리 세기·음색 (0..1) */
  g: number;
  f: number;
  /** 활 바꾸기 누적 횟수 (늘어난 만큼 활 바꾸기 소리) */
  a: number;
}

export type PlayMsg =
  | { t: 'play/s'; q: number; fr: PlayFrame }
  | { t: 'play/p'; q: number; at: number; midis: number[] };

/** 상태를 새로 보내는 최소 간격(ms) */
const MIN_GAP_MS = 33;
/** 안 바뀌어도 이 간격마다는 보낸다(ms): 받는 쪽이 '신호 끊김'을 가려내는 기준 */
export const KEEPALIVE_MS = 400;

export class PlaySender {
  private seq = 0;
  private lastSentAt = -Infinity;
  private last: PlayFrame | null = null;
  private articulations = 0;

  constructor(
    private readonly room: Room,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** 매 프레임: 지금 내 소리 (strings: 울리는 현과 음, tone: 활 소리) */
  frame(
    songTime: number,
    strings: readonly { string: number; midi: number }[],
    tone: { gain: number; forte: number },
    articulated: boolean,
  ): void {
    if (articulated) this.articulations++;
    const m: PlayFrame['m'] = [0, 0, 0, 0];
    for (const s of strings) if (s.string >= 0 && s.string < 4) m[s.string] = s.midi;
    const silent = tone.gain <= 0 || strings.length === 0;
    const fr: PlayFrame = {
      t: round(songTime, 3),
      m: silent ? [0, 0, 0, 0] : m,
      g: silent ? 0 : round(tone.gain, 2),
      f: silent ? 0 : round(tone.forte, 2),
      a: this.articulations,
    };

    const wall = this.now();
    const changed = !this.last || !sameSound(this.last, fr);
    if (changed ? wall - this.lastSentAt < MIN_GAP_MS : wall - this.lastSentAt < KEEPALIVE_MS) return;
    this.lastSentAt = wall;
    this.last = fr;
    this.room.send({ t: 'play/s', q: ++this.seq, fr } satisfies PlayMsg, { channel: 'fast' });
  }

  /** 피치카토 한 번 */
  pluck(songTime: number, midis: readonly number[]): void {
    this.room.send({ t: 'play/p', q: ++this.seq, at: round(songTime, 3), midis: [...midis] } satisfies PlayMsg);
  }
}

function sameSound(a: PlayFrame, b: PlayFrame): boolean {
  return a.g === b.g && a.f === b.f && a.a === b.a && a.m.every((x, i) => x === b.m[i]);
}

function round(v: number, digits: number): number {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
}
