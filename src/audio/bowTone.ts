/**
 * 활 속도 → 소리 성질. 순수 함수라서 소리 재생과 (5단계) 판정이 같은 기준을 쓴다.
 * 속도 단위: 마우스 px/초 (bow.ts 의 speedPx). 활 길이를 바꿔도 손에 느껴지는 기준은 그대로다.
 * 소리는 절대 찌그러지지 않는다: 빠르게 켤수록 음량보다 음색(p → f 샘플)이 바뀐다.
 */
export interface BowToneConfig {
  /** 이보다 느리면 소리 없음 */
  minSpeed: number;
  /** 이 속도에서 음량 최대 */
  fullSpeed: number;
  /** 소리가 나기 시작할 때의 음량(0..1). 클수록 활 속도에 따른 음량 차이가 작다 */
  minGain: number;
  /** 이 속도에서 완전히 f(센) 음색 */
  forteSpeed: number;
}

export const DEFAULT_BOW_TONE: BowToneConfig = {
  minSpeed: 40,
  fullSpeed: 250,
  minGain: 0.75,
  forteSpeed: 1200,
};

export type ToneQuality = 'silent' | 'weak' | 'good';

export interface BowTone {
  /** 0..1 음량 */
  gain: number;
  /** 0..1 음색: 0 = p 샘플, 1 = f 샘플 */
  forte: number;
  quality: ToneQuality;
}

const SILENT: BowTone = { gain: 0, forte: 0, quality: 'silent' };

export function bowTone(contact: boolean, speedPx: number, c: BowToneConfig = DEFAULT_BOW_TONE): BowTone {
  if (!contact || speedPx < c.minSpeed) return SILENT;
  const s = smoothstep(c.minSpeed, c.fullSpeed, speedPx);
  const gain = c.minGain + (1 - c.minGain) * s;
  const forte = smoothstep(c.minSpeed, c.forteSpeed, speedPx);
  const quality: ToneQuality = s < 0.5 ? 'weak' : 'good';
  return { gain, forte, quality };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
