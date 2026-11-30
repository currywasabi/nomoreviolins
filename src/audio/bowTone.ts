/**
 * 활 속도 → 소리 성질. 순수 함수라서 소리 합성과 (5단계) 판정이 같은 기준을 쓴다.
 * 속도 단위: 마우스 px/초 (bow.ts 의 speedPx). 활 길이를 바꿔도 손에 느껴지는 기준은 그대로다.
 */
export interface BowToneConfig {
  /** 이보다 느리면 소리 없음 */
  minSpeed: number;
  /** 이 속도에서 음량 최대 */
  fullSpeed: number;
  /** 소리가 나기 시작할 때의 음량(0..1). 클수록 활 속도에 따른 음량 차이가 작다 */
  minGain: number;
  /** 이 속도부터 긁히기 시작 */
  scratchStart: number;
  /** 이 속도에서 완전히 긁힘 */
  scratchFull: number;
}

export const DEFAULT_BOW_TONE: BowToneConfig = {
  minSpeed: 40,
  fullSpeed: 250,
  minGain: 0.6,
  scratchStart: 1400,
  scratchFull: 2450,
};

export type ToneQuality = 'silent' | 'weak' | 'good' | 'scratch';

export interface BowTone {
  /** 0..1 음량 */
  gain: number;
  /** 0..1 밝기(고음 성분, p/f 샘플 섞는 비율) */
  brightness: number;
  /** 0..1 긁힘 */
  scratch: number;
  quality: ToneQuality;
}

const SILENT: BowTone = { gain: 0, brightness: 0, scratch: 0, quality: 'silent' };

export function bowTone(contact: boolean, speedPx: number, c: BowToneConfig = DEFAULT_BOW_TONE): BowTone {
  if (!contact || speedPx < c.minSpeed) return SILENT;
  const s = smoothstep(c.minSpeed, c.fullSpeed, speedPx);
  const gain = c.minGain + (1 - c.minGain) * s;
  const brightness = 0.35 + 0.65 * smoothstep(c.minSpeed, c.scratchStart, speedPx);
  const scratch = smoothstep(c.scratchStart, c.scratchFull, speedPx);
  const quality: ToneQuality = scratch > 0.3 ? 'scratch' : s < 0.5 ? 'weak' : 'good';
  return { gain, brightness, scratch, quality };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
