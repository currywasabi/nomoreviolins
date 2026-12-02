/**
 * 활. 마우스 가로 이동량 → 화면에서 가로로 움직이는 활.
 *
 * position: 현에 닿는 지점이 활의 어디인지 (0 = 손잡이/프로그, 1 = 끝/팁)
 * 다운보우(position 증가) = 활이 화면 오른쪽으로 이동 = 마우스를 오른쪽으로.
 * 마우스 버튼을 누르고 있을 때만 현에 닿는다(contact). 떼면 공중에서 이동만 한다.
 *
 * 끊김 보정: 활 방향을 바꾸거나 마우스 이벤트가 잠깐 비는 순간엔 속도가 0 근처로 떨어져
 * 소리가 뚝 끊긴다. 현에 닿은 채로 짧게(gapHold) 느려진 건 직전 속도를 이어 써서 메운다.
 *
 * 트레몰로: 활 바꾸기(방향 전환)를 마우스 원래 움직임에서 바로 센다(관성 없이).
 * 짧은 시간에 여러 번 바꾸면 tremolo = true. 트레몰로 중엔 관성을 줄여 화면의 활도 파르르 떤다.
 */
export interface BowConfig {
  /** 활 전체 길이를 쓰는 데 필요한 마우스 이동량(px) */
  pxPerBow: number;
  /** 관성: 목표 위치를 따라가는 시간 상수(초). 클수록 굼뜸 */
  followTau: number;
  /** 트레몰로 중의 관성(초) */
  tremoloFollowTau: number;
  /** 속도 표시/판정용 평활 시간 상수(초) */
  speedTau: number;
  /** true면 마우스 왼쪽 = 다운보우 */
  invertX: boolean;
  /** 활 바꾸기 등으로 잠깐 느려져도 소리를 이어 주는 시간(초) */
  gapHold: number;
  /** 이 속도(px/초) 이상이면 '켜는 중'으로 보고 직전 속도로 기억한다 */
  holdMinSpeed: number;
  /** 반대 방향으로 이만큼(px) 움직여야 활 바꾸기로 친다(손떨림 무시) */
  reversePx: number;
  /** 최근 이 시간(초) 안에 */
  tremoloWindow: number;
  /** 활을 이만큼 이상 바꾸면 트레몰로 */
  tremoloMinChanges: number;
}

export const DEFAULT_BOW: BowConfig = {
  pxPerBow: 2100,
  followTau: 0.15,
  tremoloFollowTau: 0.025,
  speedTau: 0.05,
  invertX: false,
  gapHold: 0.18,
  holdMinSpeed: 60,
  reversePx: 6,
  tremoloWindow: 0.5,
  tremoloMinChanges: 2,
};

export class Bow {
  /** 현재 활 위치 0..1 */
  position = 0.5;
  /** 평활된 속도(활 길이/초). + = 다운보우 */
  velocity = 0;
  /** 마우스 버튼 눌림 = 현에 활이 닿음 */
  contact = false;
  /** 현에 닿은 채 활을 바꾼 횟수(계속 늘어남). 소리의 활 바꾸기 표현에 쓴다 */
  changes = 0;

  private target = 0.5;
  private pendingPx = 0;
  /** 끊김 보정: 마지막으로 제대로 켜던 속도와 남은 유지 시간 */
  private heldSpeedPx = 0;
  private holdLeft = 0;
  /** 마우스 원래 움직임 속도(px/초, 관성 없음) */
  private rawSpeedPx = 0;
  /** 활 바꾸기 감지: 지금 방향(+1/-1/0)과 반대로 움직인 양 */
  private dir = 0;
  private againstPx = 0;
  /** 최근 활 바꾸기 시각(초, performance.now 기준) */
  private changeTimes: number[] = [];

  constructor(
    private readonly el: HTMLElement,
    readonly config: BowConfig = DEFAULT_BOW,
  ) {
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.el) return;
      this.pendingPx += e.movementX;
      this.trackDirection(e.movementX * (this.config.invertX ? -1 : 1));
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

  /**
   * 소리·판정용 속도(px/초). 활 바꾸기 순간처럼 짧게 느려진 구간은 직전 속도로 메운다.
   * 현에서 활을 떼면(버튼 놓음) 바로 0.
   */
  get soundSpeedPx(): number {
    if (!this.contact) return 0;
    const now = Math.max(this.speedPx, this.rawSpeedPx);
    return this.holdLeft > 0 ? Math.max(now, this.heldSpeedPx) : now;
  }

  /** 지금 트레몰로(빠른 활 바꾸기) 중인가 */
  get tremolo(): boolean {
    if (!this.contact) return false;
    const since = performance.now() / 1000 - this.config.tremoloWindow;
    let n = 0;
    for (const t of this.changeTimes) if (t >= since) n++;
    return n >= this.config.tremoloMinChanges;
  }

  /** 활 끝(프로그 또는 팁)에 붙어 있는지 */
  get atEnd(): 'frog' | 'tip' | null {
    if (this.position <= 0.001) return 'frog';
    if (this.position >= 0.999) return 'tip';
    return null;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const sign = this.config.invertX ? -1 : 1;
    // 목표는 활 범위 안에서만 움직인다 → 끝에 닿으면 즉시 반대로 켜야 함(빚 없음)
    this.target = clamp01(this.target + (sign * this.pendingPx) / this.config.pxPerBow);
    const k = 1 - Math.exp(-dt / this.config.speedTau);
    this.rawSpeedPx += (Math.abs(this.pendingPx) / dt - this.rawSpeedPx) * k;
    this.pendingPx = 0;

    const tau = this.tremolo ? this.config.tremoloFollowTau : this.config.followTau;
    const prev = this.position;
    this.position += (this.target - this.position) * (1 - Math.exp(-dt / tau));
    const raw = (this.position - prev) / dt;
    this.velocity += (raw - this.velocity) * k;

    // 끊김 보정: 켜는 중이면 속도를 기억, 느려지면 gapHold 동안만 그 속도를 이어 준다
    const moving = Math.max(this.speedPx, this.rawSpeedPx);
    if (!this.contact) {
      this.holdLeft = 0;
    } else if (moving >= this.config.holdMinSpeed) {
      this.heldSpeedPx = moving;
      this.holdLeft = this.config.gapHold;
    } else {
      this.holdLeft = Math.max(0, this.holdLeft - dt);
    }

    const old = performance.now() / 1000 - this.config.tremoloWindow * 2;
    while (this.changeTimes.length && this.changeTimes[0] < old) this.changeTimes.shift();
  }

  /** 일시정지 등에서 입력 상태를 비운다(위치는 유지) */
  release(): void {
    this.contact = false;
    this.pendingPx = 0;
    this.velocity = 0;
    this.rawSpeedPx = 0;
    this.holdLeft = 0;
    this.dir = 0;
    this.againstPx = 0;
    this.changeTimes = [];
    this.target = this.position;
  }

  /** 마우스 한 번 움직임마다: 방향이 바뀌었는지(활 바꾸기) 센다 */
  private trackDirection(dx: number): void {
    if (dx === 0) return;
    const d = Math.sign(dx);
    if (this.dir === 0 || d === this.dir) {
      this.dir = d;
      this.againstPx = 0;
      return;
    }
    this.againstPx += Math.abs(dx);
    if (this.againstPx < this.config.reversePx) return;
    this.dir = d;
    this.againstPx = 0;
    if (!this.contact) return;
    this.changes++;
    this.changeTimes.push(performance.now() / 1000);
  }
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
