import * as Tone from 'tone';

/**
 * 게임의 유일한 기준 시계. 오디오·판정·노트 위치는 모두 이 값을 기준으로 한다.
 * AudioContext.currentTime 을 그대로 쓰고, 일시정지 동안 흐른 시간은 빼 준다.
 */
export class GameClock {
  private pausedAt: number | null = null;
  private pausedTotal = 0;

  private get audioNow(): number {
    return Tone.getContext().rawContext.currentTime;
  }

  /** 게임 시간(초). 일시정지 중에는 멈춰 있다. */
  get now(): number {
    const base = this.pausedAt ?? this.audioNow;
    return base - this.pausedTotal;
  }

  get paused(): boolean {
    return this.pausedAt !== null;
  }

  pause(): void {
    if (this.pausedAt === null) this.pausedAt = this.audioNow;
  }

  resume(): void {
    if (this.pausedAt === null) return;
    this.pausedTotal += this.audioNow - this.pausedAt;
    this.pausedAt = null;
  }
}
