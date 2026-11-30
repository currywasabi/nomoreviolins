import type { Pt } from './style';

/**
 * 2관절 IK: 뿌리(base)에서 목표(target)까지 길이 a, b 두 마디로 잇는 가운데 관절 위치.
 * bend = +1 / -1 로 꺾이는 방향을 고른다.
 * 닿지 않으면 마디를 늘려서라도 닿는다(고무 팔 — 병맛 허용).
 */
export function twoBone(base: Pt, target: Pt, a: number, b: number, bend: 1 | -1): { joint: Pt; stretch: number } {
  const dx = target.x - base.x;
  const dy = target.y - base.y;
  const d = Math.max(1e-6, Math.hypot(dx, dy));
  let stretch = 1;
  if (d > a + b) {
    stretch = d / (a + b);
    a *= stretch;
    b *= stretch;
  }
  const dd = Math.max(Math.abs(a - b) + 1e-6, Math.min(a + b, d));
  // 뿌리에서 본 관절 각도(법칙: 코사인 제2법칙)
  const cosA = (a * a + dd * dd - b * b) / (2 * a * dd);
  const angA = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const base0 = Math.atan2(dy, dx);
  const ang = base0 + bend * angA;
  return { joint: { x: base.x + Math.cos(ang) * a, y: base.y + Math.sin(ang) * a }, stretch };
}

/** 프레임 독립 지수 평활 */
export function follow(cur: Pt, target: Pt, dt: number, tau: number): Pt {
  const k = 1 - Math.exp(-dt / tau);
  return { x: cur.x + (target.x - cur.x) * k, y: cur.y + (target.y - cur.y) * k };
}
