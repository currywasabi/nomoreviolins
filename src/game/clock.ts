import * as Tone from 'tone';

/**
 * 게임의 유일한 기준 시계(곡 시간, 초). 오디오·판정·노트 위치는 모두 이 값을 쓴다.
 * AudioContext.currentTime 을 기준으로 배속(rate)을 곱해 흐르고, 일시정지 중엔 멈춘다.
 */
export class GameClock {
  private anchorAudio = 0;
  private anchorSong = 0;
  private pausedSong: number | null = null;
  private _rate = 1;

  private get audioNow(): number {
    return Tone.getContext().rawContext.currentTime;
  }

  get now(): number {
    if (this.pausedSong !== null) return this.pausedSong;
    return this.anchorSong + (this.audioNow - this.anchorAudio) * this._rate;
  }

  get rate(): number {
    return this._rate;
  }

  get paused(): boolean {
    return this.pausedSong !== null;
  }

  /** 곡 시간 at(초)부터 시작. 음수면 곡 시작 전 준비 시간 */
  start(at = 0): void {
    this.anchorAudio = this.audioNow;
    this.anchorSong = at;
    this.pausedSong = null;
  }

  /** 배속 변경. 곡 시간은 끊기지 않고 이어진다. */
  setRate(rate: number): void {
    if (this.pausedSong === null) {
      this.anchorSong = this.now;
      this.anchorAudio = this.audioNow;
    }
    this._rate = rate;
  }

  pause(): void {
    if (this.pausedSong === null) this.pausedSong = this.now;
  }

  resume(): void {
    if (this.pausedSong === null) return;
    this.anchorSong = this.pausedSong;
    this.anchorAudio = this.audioNow;
    this.pausedSong = null;
  }
}
