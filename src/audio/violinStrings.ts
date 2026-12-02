import type { BowTone } from './bowTone';
import type { SampleBank } from './sampleBank';
import { SampleVoice } from './sampleVoice';
import type { Fingering } from '../music/pitch';

/**
 * 현 4개 = 목소리 4개. 운지가 있는 현만 울린다(더블스톱).
 * 동시에 울리는 음이 많아질수록 한 음당 음량을 줄여 전체 크기를 비슷하게 유지한다.
 *
 * 음량 여유: 샘플 최대 진폭 ≤ 0.98, 운지 바꿀 때 겹침 포함 한 현 ≤ ~1.4,
 * 4현 × 1/√4 = 2배 → 최대 2.8. 출력 음량(×0.3)과 리미터는 Mixer 에서.
 */
export class ViolinStrings {
  private readonly voices: SampleVoice[];

  constructor(ctx: AudioContext, bank: SampleBank, destination: AudioNode) {
    this.voices = [0, 1, 2, 3].map(() => new SampleVoice(ctx, bank, destination));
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

  /** 활 바꾸기(울리는 현만 반응) */
  articulate(): void {
    for (const v of this.voices) v.articulate();
  }

  silence(): void {
    for (const v of this.voices) v.silence();
  }
}
