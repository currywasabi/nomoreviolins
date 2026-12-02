import type { BowTone } from './bowTone';
import type { SampleBank } from './sampleBank';

/** 이만큼 쉬었다가 다시 켜면 처음(어택)부터 */
const RESTART_AFTER = 0.25;
/** 소리 없이 이만큼 지나면 재생 중인 샘플을 멈춘다 */
const STOP_AFTER = 1.0;
/** 운지만 바꿀 때(레가토) 새 샘플을 어택 뒤 이 지점부터 */
const LEGATO_OFFSET = 0.35;
const LEGATO_FADE = 0.025;
/** 활 바꾸기: 소리가 이만큼(배율)까지 살짝 꺼졌다가 다시 살아난다 */
const CHANGE_DIP = 0.45;

interface Layer {
  midi: number;
  sources: AudioBufferSourceNode[]; // [p, f]
  pGain: GainNode;
  fGain: GainNode;
  gain: GainNode;
}

/**
 * 현 하나의 목소리 (실제 녹음 샘플).
 * p/f 샘플을 동시에 반복 재생하면서 활 속도로 섞는 비율을 바꾼다.
 * 찌그러짐·잡음 같은 가공은 하지 않는다(소리가 깨지면 안 됨).
 */
export class SampleVoice {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode;
  /** 활 바꾸기 표현용(bus 뒤). 평소 1 */
  private readonly env: GainNode;

  private layer: Layer | null = null;
  private silentSince: number | null = null;

  constructor(
    ctx: AudioContext,
    private readonly bank: SampleBank,
    destination: AudioNode,
  ) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.env = ctx.createGain();
    this.env.gain.value = 1;
    this.bus.connect(this.env).connect(destination);
  }

  /**
   * 활 바꾸기: 아주 짧게 소리가 꺼졌다가 다시 문질러지는 느낌.
   * 트레몰로(빠른 활 바꾸기)면 이게 연달아 나서 파르르 떨린다. 1을 넘지 않는다.
   */
  articulate(): void {
    if (!this.layer) return;
    const t = this.ctx.currentTime;
    const g = this.env.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(CHANGE_DIP, t + 0.012);
    g.linearRampToValueAtTime(1, t + 0.05);
  }

  /** 매 프레임 호출 */
  update(midi: number, tone: BowTone): void {
    const t = this.ctx.currentTime;
    const sounding = tone.gain > 0;

    if (sounding) {
      const rested = this.silentSince !== null && t - this.silentSince > RESTART_AFTER;
      if (!this.layer || rested) this.switchLayer(midi, 0, 0.005);
      else if (midi !== this.layer.midi) this.switchLayer(midi, LEGATO_OFFSET, LEGATO_FADE);
      this.silentSince = null;
    } else {
      this.silentSince ??= t;
      if (this.layer && t - this.silentSince > STOP_AFTER) this.dropLayer(this.layer, 0.02);
    }

    const layer = this.layer;
    if (layer) {
      // 같은 음이라 위상이 비슷해서 선형으로 섞어야 합이 1을 안 넘는다
      layer.pGain.gain.setTargetAtTime(1 - tone.forte, t, 0.04);
      layer.fGain.gain.setTargetAtTime(tone.forte, t, 0.04);
    }
    this.bus.gain.setTargetAtTime(tone.gain, t, sounding ? 0.015 : 0.03);
  }

  silence(): void {
    const t = this.ctx.currentTime;
    this.silentSince ??= t;
    this.bus.gain.setTargetAtTime(0, t, 0.03);
    if (this.layer && t - this.silentSince > STOP_AFTER) this.dropLayer(this.layer, 0.02);
  }

  private switchLayer(midi: number, offset: number, fade: number): void {
    const t = this.ctx.currentTime;
    if (this.layer) this.dropLayer(this.layer, fade);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1, t + fade);
    gain.connect(this.bus);
    const pGain = this.ctx.createGain();
    const fGain = this.ctx.createGain();
    pGain.connect(gain);
    fGain.connect(gain);

    const sources = (['p', 'f'] as const).map((dyn) => {
      const s = this.bank.nearest(midi, dyn);
      const src = this.ctx.createBufferSource();
      src.buffer = s.buffer;
      src.loop = true;
      src.loopStart = s.loopStart;
      src.loopEnd = s.loopEnd;
      src.playbackRate.value = 2 ** ((midi - s.midi) / 12);
      src.connect(dyn === 'p' ? pGain : fGain);
      src.start(t, offset);
      return src;
    });

    this.layer = { midi, sources, pGain, fGain, gain };
  }

  private dropLayer(layer: Layer, fade: number): void {
    const t = this.ctx.currentTime;
    layer.gain.gain.cancelScheduledValues(t);
    layer.gain.gain.setValueAtTime(layer.gain.gain.value, t);
    layer.gain.gain.linearRampToValueAtTime(0, t + fade);
    for (const s of layer.sources) s.stop(t + fade + 0.05);
    if (this.layer === layer) this.layer = null;
  }
}
