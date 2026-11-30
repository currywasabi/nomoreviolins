import * as Tone from 'tone';
import type { BowTone } from './bowTone';
import type { SampleBank } from './sampleBank';
import { SampleVoice } from './sampleVoice';
import type { Fingering } from '../music/pitch';

/**
 * 현 4개 = 목소리 4개. 운지가 있는 현만 울린다(더블스톱).
 * 동시에 울리는 음이 많아질수록 한 음당 음량을 줄여 전체 크기를 비슷하게 유지한다.
 */
export class ViolinStrings {
  private readonly voices: SampleVoice[];

  constructor(bank: SampleBank, masterVolume = 0.8) {
    const ctx = Tone.getContext().rawContext as unknown as AudioContext;
    const master = ctx.createGain();
    master.gain.value = masterVolume;
    master.connect(ctx.destination);
    this.voices = [0, 1, 2, 3].map(() => new SampleVoice(ctx, bank, master));
  }

  update(fingerings: readonly Fingering[], midis: readonly number[], tone: BowTone): void {
    const scale = 1 / Math.sqrt(fingerings.length);
    const scaled: BowTone = { ...tone, gain: tone.gain * scale };
    this.voices.forEach((v, s) => {
      const i = fingerings.findIndex((f) => f.string === s);
      if (i >= 0) v.update(midis[i], scaled);
      else v.silence();
    });
  }

  silence(): void {
    for (const v of this.voices) v.silence();
  }
}
