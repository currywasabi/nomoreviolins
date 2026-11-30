/**
 * 활 속도 → 소리 성질. 순수 함수라서 소리 합성과 (5단계) 판정이 같은 기준을 쓴다.
 * 속도 단위: 활 길이/초 (bow.ts 의 velocity 절댓값)
 */
export interface BowToneConfig {
  /** 이보다 느리면 소리 없음 */
  minSpeed: number;
  /** 이 속도에서 음량 최대 */
  fullSpeed: number;
  /** 이 속도부터 긁히기 시작 */
  scratchStart: number;
  /** 이 속도에서 완전히 긁힘 */
  scratchFull: number;
}

export const DEFAULT_BOW_TONE: BowToneConfig = {
  minSpeed: 0.06,
  fullSpeed: 0.35,
  scratchStart: 2.0,
  scratchFull: 3.5,
};

export type ToneQuality = 'silent' | 'weak' | 'good' | 'scratch';

export interface BowTone {
  /** 0..1 음량 */
  gain: number;
  /** 0..1 밝기(고음 성분) */
  brightness: number;
  /** 0..1 긁힘 */
  scratch: number;
  quality: ToneQuality;
}

const SILENT: BowTone = { gain: 0, brightness: 0, scratch: 0, quality: 'silent' };

export function bowTone(contact: boolean, speed: number, c: BowToneConfig = DEFAULT_BOW_TONE): BowTone {
  if (!contact || speed < c.minSpeed) return SILENT;
  const gain = smoothstep(c.minSpeed, c.fullSpeed, speed);
  const brightness = 0.35 + 0.65 * smoothstep(c.minSpeed, c.scratchStart, speed);
  const scratch = smoothstep(c.scratchStart, c.scratchFull, speed);
  const quality: ToneQuality = scratch > 0.3 ? 'scratch' : gain < 0.5 ? 'weak' : 'good';
  return { gain, brightness, scratch, quality };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
