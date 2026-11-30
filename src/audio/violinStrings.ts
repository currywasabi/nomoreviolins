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

  /**
   * 음량 여유 계산: 샘플 최대 진폭 ≤ 0.98, 운지 바꿀 때 겹침 포함 한 현 ≤ ~1.4,
   * 4현 × 1/√4 = 2배 → 2.8 × 0.35 ≈ 0.98 이라 리미터 전 단계에서도 1을 넘지 않는다.
   */
  constructor(bank: SampleBank, masterVolume = 0.35) {
    const ctx = Tone.getContext().rawContext as unknown as AudioContext;
    const master = ctx.createGain();
    master.gain.value = masterVolume;
    // 최종 단 리미터: 여러 현 + 긁힘이 겹쳐도 출력이 깨지지 않게
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.1;
    master.connect(limiter).connect(ctx.destination);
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
