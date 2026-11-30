import type { BowTone } from './bowTone';
import type { SampleBank } from './sampleBank';
import { midiToHz } from '../music/pitch';

/** 이만큼 쉬었다가 다시 켜면 처음(어택)부터 */
const RESTART_AFTER = 0.25;
/** 소리 없이 이만큼 지나면 재생 중인 샘플을 멈춘다 */
const STOP_AFTER = 1.0;
/** 운지만 바꿀 때(레가토) 새 샘플을 어택 뒤 이 지점부터 */
const LEGATO_OFFSET = 0.35;
const LEGATO_FADE = 0.025;

interface Layer {
  midi: number;
  sources: AudioBufferSourceNode[]; // [p, f]
  /** 원음 → 목표 음 재생 속도 (sources와 같은 순서) */
  baseRates: number[];
  pGain: GainNode;
  fGain: GainNode;
  gain: GainNode;
}

/**
 * 현 하나의 목소리 (실제 녹음 샘플).
 * p/f 샘플을 동시에 반복 재생하면서 활 속도로 섞는 비율을 바꾼다.
 * 긁힘은 잡음 + 찌그러짐 + 음정 내려감을 덧씌운다.
 */
export class SampleVoice {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode; // 레이어들이 모이는 곳
  private readonly clean: GainNode;
  private readonly drive: GainNode;
  private readonly dirty: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly noiseGain: GainNode;
  private readonly noiseBand: BiquadFilterNode;
  private readonly out: GainNode;

  private layer: Layer | null = null;
  private silentSince: number | null = null;

  constructor(
    ctx: AudioContext,
    private readonly bank: SampleBank,
    destination: AudioNode,
  ) {
    this.ctx = ctx;

    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(destination);

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.Q.value = 0.5;
    this.lowpass.connect(this.out);

    // 깨끗한 길과 찌그러진 길을 나눠서, 긁힐 때만 찌그러진 쪽을 섞는다
    this.bus = ctx.createGain();
    this.clean = ctx.createGain();
    this.bus.connect(this.clean).connect(this.lowpass);

    this.drive = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClipCurve();
    this.dirty = ctx.createGain();
    this.dirty.gain.value = 0;
    this.bus.connect(this.drive);
    this.drive.connect(shaper).connect(this.dirty).connect(this.lowpass);

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer(ctx);
    noise.loop = true;
    this.noiseBand = ctx.createBiquadFilter();
    this.noiseBand.type = 'bandpass';
    this.noiseBand.Q.value = 0.9;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    noise.connect(this.noiseBand).connect(this.noiseGain).connect(this.drive);
    noise.start();
  }

  /** 매 프레임 호출 */
  update(midi: number, tone: BowTone): void {
    const t = this.ctx.currentTime;
    const k = 0.012;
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
      // 느리면 p, 빠르면 f. 같은 음이라 위상이 비슷해서 선형으로 섞어야 합이 1을 안 넘는다
      const d = Math.min(1, Math.max(0, (tone.brightness - 0.35) / 0.65));
      layer.pGain.gain.setTargetAtTime(1 - d, t, 0.03);
      layer.fGain.gain.setTargetAtTime(d, t, 0.03);
      // 긁히면 음정이 내려감 (Tone의 오디오 래퍼에는 detune이 없어서 재생 속도로 처리)
      const flat = 2 ** ((-40 * tone.scratch) / 1200);
      layer.sources.forEach((s, i) => s.playbackRate.setTargetAtTime(layer.baseRates[i] * flat, t, 0.02));
    }

    this.noiseBand.frequency.setTargetAtTime(Math.min(midiToHz(layer?.midi ?? midi) * 4, 6000), t, 0.02);
    this.clean.gain.setTargetAtTime(1 - 0.7 * tone.scratch, t, k);
    this.dirty.gain.setTargetAtTime(0.6 * tone.scratch, t, k);
    this.drive.gain.setTargetAtTime(1 + 5 * tone.scratch, t, k);
    this.noiseGain.gain.setTargetAtTime(0.5 * tone.scratch, t, k);
    this.lowpass.frequency.setTargetAtTime(2500 + tone.brightness * 12000, t, k);
    this.out.gain.setTargetAtTime(tone.gain, t, sounding ? k : 0.03);
  }

  silence(): void {
    const t = this.ctx.currentTime;
    this.silentSince ??= t;
    this.out.gain.setTargetAtTime(0, t, 0.03);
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

    const baseRates: number[] = [];
    const sources = (['p', 'f'] as const).map((dyn) => {
      const s = this.bank.nearest(midi, dyn);
      const src = this.ctx.createBufferSource();
      src.buffer = s.buffer;
      src.loop = true;
      src.loopStart = s.loopStart;
      src.loopEnd = s.loopEnd;
      const rate = 2 ** ((midi - s.midi) / 12);
      src.playbackRate.value = rate;
      baseRates.push(rate);
      src.connect(dyn === 'p' ? pGain : fGain);
      src.start(t, offset);
      return src;
    });

    this.layer = { midi, sources, baseRates, pGain, fGain, gain };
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

function softClipCurve(n = 1024): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(1.2 * x) / Math.tanh(1.2);
  }
  return c;
}

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
