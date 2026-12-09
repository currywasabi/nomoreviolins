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

  /**
   * 내 performance.now() 로 perfMs 인 순간에 곡 시간이 songAt 이 되도록 시작한다 (합주: 모두 같은 순간에 0).
   * 소리가 실제로 들리는 시각 기준으로 맞춘다 — 기기마다 출력 지연이 달라서, 화면 시계(currentTime)가 아니라
   * getOutputTimestamp 의 (소리 나는 순간) 짝을 쓴다. 지원 안 하는 브라우저는 currentTime 기준으로 대신한다.
   */
  startAtPerf(perfMs: number, songAt = 0): void {
    const ctx = Tone.getContext().rawContext as AudioContext;
    const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
    this.anchorAudio =
      ts && ts.performanceTime && ts.contextTime !== undefined
        ? ts.contextTime + (perfMs - ts.performanceTime) / 1000
        : ctx.currentTime + (perfMs - performance.now()) / 1000;
    this.anchorSong = songAt;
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
