import * as Tone from 'tone';
import type { BowTone } from './bowTone';
import { midiToHz } from '../music/pitch';

/**
 * 합성 바이올린 한 목소리.
 * 톱니파 2개(살짝 어긋나게) → 약한 찌그러짐 → 저역통과(밝기) → 몸통 공명 → 음량
 * 긁힘: 대역 잡음 + 찌그러짐 증가 + 음정이 살짝 내려감
 * 비브라토: 같은 음을 오래 켜면 서서히 들어옴
 */
export class ViolinVoice {
  private readonly ctx: AudioContext;
  private readonly saws: OscillatorNode[] = [];
  private readonly drive: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly noiseGain: GainNode;
  private readonly noiseBand: BiquadFilterNode;
  private readonly vibratoDepth: GainNode;
  private readonly out: GainNode;

  private currentMidi = -1;
  private heldSince = 0;

  constructor(masterVolume = 0.22) {
    this.ctx = Tone.getContext().rawContext as unknown as AudioContext;
    const ctx = this.ctx;

    // 출력
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    const master = ctx.createGain();
    master.gain.value = masterVolume;
    this.out.connect(master).connect(ctx.destination);

    // 저역통과(밝기) → 몸통 공명(대충 바이올린 같은 봉우리 몇 개) → 출력
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.Q.value = 0.7;
    let chain: AudioNode = this.lowpass;
    for (const b of [
      { f: 280, q: 1.2, g: 5 },
      { f: 550, q: 1.5, g: 3 },
      { f: 3000, q: 1.0, g: 4 },
    ]) {
      const p = ctx.createBiquadFilter();
      p.type = 'peaking';
      p.frequency.value = b.f;
      p.Q.value = b.q;
      p.gain.value = b.g;
      chain.connect(p);
      chain = p;
    }
    chain.connect(this.out);

    // 찌그러짐
    this.drive = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClipCurve();
    this.drive.connect(shaper).connect(this.lowpass);

    // 비브라토 LFO → 톱니파 detune(센트)
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.6;
    this.vibratoDepth = ctx.createGain();
    this.vibratoDepth.gain.value = 0;
    lfo.connect(this.vibratoDepth);
    lfo.start();

    for (const detune of [0, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = 0.5;
      o.connect(g).connect(this.drive);
      this.vibratoDepth.connect(o.detune);
      o.start();
      this.saws.push(o);
    }

    // 긁힘 잡음
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer(ctx);
    noise.loop = true;
    this.noiseBand = ctx.createBiquadFilter();
    this.noiseBand.type = 'bandpass';
    this.noiseBand.Q.value = 0.9;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    noise.connect(this.noiseBand).connect(this.noiseGain).connect(this.lowpass);
    noise.start();
  }

  /** 매 프레임 호출 */
  update(midi: number, tone: BowTone): void {
    const t = this.ctx.currentTime;
    const k = 0.012; // 반응 시간 상수(초)

    if (midi !== this.currentMidi) {
      this.currentMidi = midi;
      this.heldSince = t;
      const hz = midiToHz(midi);
      for (const o of this.saws) o.frequency.setTargetAtTime(hz, t, 0.008);
      this.noiseBand.frequency.setTargetAtTime(Math.min(hz * 4, 6000), t, 0.01);
    }

    const sounding = tone.gain > 0;
    if (!sounding) this.heldSince = t; // 활을 떼면 비브라토 다시 처음부터

    // 비브라토: 0.35초 뒤부터 0.5초에 걸쳐 ±14센트
    const vib = sounding ? Math.min(1, Math.max(0, (t - this.heldSince - 0.35) / 0.5)) * 14 : 0;
    this.vibratoDepth.gain.setTargetAtTime(vib, t, 0.05);

    // 긁히면 음정이 내려가고 찌그러짐
    this.saws.forEach((o, i) => o.detune.setTargetAtTime(i * 7 - 35 * tone.scratch, t, 0.02));
    this.drive.gain.setTargetAtTime(1 + 6 * tone.scratch, t, k);
    this.noiseGain.gain.setTargetAtTime(0.03 + 0.9 * tone.scratch, t, k);
    this.lowpass.frequency.setTargetAtTime(1200 + tone.brightness * 6500, t, k);
    this.out.gain.setTargetAtTime(tone.gain, t, sounding ? k : 0.03);
  }

  silence(): void {
    const t = this.ctx.currentTime;
    this.heldSince = t; // 다시 울릴 때 비브라토는 처음부터
    this.vibratoDepth.gain.setTargetAtTime(0, t, 0.05);
    this.out.gain.setTargetAtTime(0, t, 0.03);
  }
}

function softClipCurve(n = 1024): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(1.5 * x);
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
