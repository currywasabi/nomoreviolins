import type { InstrumentBank } from './instrumentBank';

/** 왼손 피치카토: 스페이스를 누르는 순간 한 번 튕기는 소리 */
export class PizzPlayer {
  constructor(
    private readonly ctx: AudioContext,
    private readonly bank: InstrumentBank,
    private readonly destination: AudioNode,
  ) {}

  /** volume: 합주에서 타인·자동 연주 파트는 작게 (기본 1) */
  pluck(midis: readonly number[], volume = 1): void {
    const t = this.ctx.currentTime;
    const level = (0.8 * volume) / Math.sqrt(Math.max(1, midis.length));
    for (const midi of midis) {
      const s = this.bank.pick(midi);
      const src = this.ctx.createBufferSource();
      src.buffer = s.buffer;
      src.playbackRate.value = 2 ** ((midi - s.midi) / 12);
      const g = this.ctx.createGain();
      g.gain.value = level;
      src.connect(g).connect(this.destination);
      src.start(t);
    }
  }
}
