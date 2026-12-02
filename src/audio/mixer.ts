import * as Tone from 'tone';

/**
 * 공용 출력단: 바이올린·반주가 모두 여기로 모인 뒤 전체 음량 → 리미터를 거쳐 스피커로.
 *
 * 깨짐 방지 계산(최악의 경우)
 *   바이올린 ≤ 2.8 × 0.3 = 0.84  (violinStrings.ts 참고)
 *   반주     ≤ (피치카토 겹침 1.5 + 오르간 2음 2.0) × 0.2 = 0.7
 *   합 1.54 → 리미터(-3dB, 20:1, 브라우저 내장 선행 감지)가 약 -2.7dB로 눌러 1을 넘지 않는다.
 *   평소(선율 1음 + 반주)는 리미터에 거의 안 닿는다. 전체 음량(master)은 1 이하로만 쓴다.
 */
export class Mixer {
  readonly ctx: AudioContext;
  readonly violin: GainNode;
  readonly accompaniment: GainNode;
  private readonly master: GainNode;
  private readonly user: GainNode;

  /** 사용자 음량(0..1). 1 = 기본(최대) — 깨짐 방지 계산이 이 기준이라 1을 넘기지 않는다 */
  setUserVolume(v: number): void {
    const t = this.ctx.currentTime;
    this.user.gain.cancelScheduledValues(t);
    this.user.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), t, 0.03);
  }

  constructor() {
    this.ctx = Tone.getContext().rawContext as unknown as AudioContext;
    const ctx = this.ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.12;
    limiter.connect(ctx.destination);

    // master(미리듣기 페이드) → user(사용자 음량, 최대 1 = 지금 음량) → 리미터
    this.user = ctx.createGain();
    this.user.gain.value = 1;
    this.user.connect(limiter);
    this.master = ctx.createGain();
    this.master.gain.value = 1;
    this.master.connect(this.user);

    this.violin = ctx.createGain();
    this.violin.gain.value = 0.3;
    this.violin.connect(this.master);

    this.accompaniment = ctx.createGain();
    this.accompaniment.gain.value = 0.2;
    this.accompaniment.connect(this.master);
  }

  /** 전체 음량(0..1)을 fade 초 동안 바꾼다. 메인 페이지 미리듣기는 작게 */
  setVolume(v: number, fade = 0.25): void {
    const t = this.ctx.currentTime;
    const g = this.master.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(Math.max(0, Math.min(1, v)), t + fade);
  }
}
