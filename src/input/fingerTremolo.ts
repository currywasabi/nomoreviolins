import type { Fingering } from '../music/pitch';

/**
 * 왼손 트레몰로(핑거 트레몰로·트릴) 감지: 운지가 짧은 시간에 여러 번 바뀌면 active.
 * 예) 개방 A현 ↔ E키(B4): 아무것도 안 누른 채 E를 톡톡 / D현 X(G4) ↔ 개방 A현: X를 눌렀다 뗐다.
 * 같은 현에서 아래 손가락을 누른 채 위 손가락을 톡톡 쳐도 된다(같은 열에선 높은 손가락이 이김).
 */
export class FingerTremolo {
  private last: string | null = null;
  /** 운지가 바뀐 시각(초, performance.now 기준) */
  private times: number[] = [];

  constructor(
    /** 최근 이 시간(초) 안에 */
    private readonly window = 0.5,
    /** 운지가 이만큼 이상 바뀌면 트레몰로 */
    private readonly minChanges = 2,
  ) {}

  /** 매 프레임: 지금 울리는 운지 */
  update(fingerings: readonly Fingering[]): void {
    const key = fingerings.map((f) => `${f.string}:${f.finger}`).join(',');
    const t = performance.now() / 1000;
    if (this.last !== null && key !== this.last) this.times.push(t);
    this.last = key;
    while (this.times.length && this.times[0] < t - this.window) this.times.shift();
  }

  get active(): boolean {
    return this.times.length >= this.minChanges;
  }

  reset(): void {
    this.last = null;
    this.times = [];
  }
}
