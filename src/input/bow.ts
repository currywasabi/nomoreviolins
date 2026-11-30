/**
 * 활. 마우스 세로 이동량 → 화면에서 가로로 움직이는 활.
 *
 * position: 현에 닿는 지점이 활의 어디인지 (0 = 손잡이/프로그, 1 = 끝/팁)
 * 다운보우(position 증가) = 활이 화면 오른쪽으로 이동 = 마우스를 아래로.
 * 마우스 버튼을 누르고 있을 때만 현에 닿는다(contact). 떼면 공중에서 이동만 한다.
 */
export interface BowConfig {
  /** 활 전체 길이를 쓰는 데 필요한 마우스 이동량(px) */
  pxPerBow: number;
  /** 관성: 목표 위치를 따라가는 시간 상수(초). 클수록 굼뜸 */
  followTau: number;
  /** 속도 표시/판정용 평활 시간 상수(초) */
  speedTau: number;
  /** true면 마우스 위 = 다운보우 */
  invertY: boolean;
}

export const DEFAULT_BOW: BowConfig = {
  pxPerBow: 2100,
  followTau: 0.06,
  speedTau: 0.05,
  invertY: false,
};

export class Bow {
  /** 현재 활 위치 0..1 */
  position = 0.5;
  /** 평활된 속도(활 길이/초). + = 다운보우 */
  velocity = 0;
  /** 마우스 버튼 눌림 = 현에 활이 닿음 */
  contact = false;

  private target = 0.5;
  private pendingPx = 0;

  constructor(
    private readonly el: HTMLElement,
    readonly config: BowConfig = DEFAULT_BOW,
  ) {
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.el) return;
      this.pendingPx += e.movementY;
    });
    document.addEventListener('mousedown', (e) => {
      if (e.button === 0 && document.pointerLockElement === this.el) this.contact = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.contact = false;
    });
  }

  get speed(): number {
    return Math.abs(this.velocity);
  }

  /** 마우스 기준 속도(px/초). 소리·판정 기준은 이걸 쓴다 */
  get speedPx(): number {
    return this.speed * this.config.pxPerBow;
  }

  /** 활 끝(프로그 또는 팁)에 붙어 있는지 */
  get atEnd(): 'frog' | 'tip' | null {
    if (this.position <= 0.001) return 'frog';
    if (this.position >= 0.999) return 'tip';
    return null;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const sign = this.config.invertY ? -1 : 1;
    // 목표는 활 범위 안에서만 움직인다 → 끝에 닿으면 즉시 반대로 켜야 함(빚 없음)
    this.target = clamp01(this.target + (sign * this.pendingPx) / this.config.pxPerBow);
    this.pendingPx = 0;

    const prev = this.position;
    this.position += (this.target - this.position) * (1 - Math.exp(-dt / this.config.followTau));
    const raw = (this.position - prev) / dt;
    this.velocity += (raw - this.velocity) * (1 - Math.exp(-dt / this.config.speedTau));
  }

  /** 일시정지 등에서 입력 상태를 비운다(위치는 유지) */
  release(): void {
    this.contact = false;
    this.pendingPx = 0;
    this.velocity = 0;
    this.target = this.position;
  }
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
