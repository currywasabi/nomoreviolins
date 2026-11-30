import type { Graphics } from 'pixi.js';

/** 아트 방향: 흰색 위주 + 검은 윤곽선 (옛 플래시 게임 느낌) */
export const PAPER = 0xffffff;
export const INK = 0x111111;
export const SHADE = 0xe6e6e6;

export interface Pt {
  x: number;
  y: number;
}

/**
 * 윤곽선 있는 굵은 선(팔·손가락용): 검은 굵은 선 위에 흰 선을 한 번 더 그린다.
 * width = 바깥(검은) 두께, line = 윤곽선 두께
 */
export function tube(g: Graphics, pts: readonly Pt[], width: number, line: number): void {
  for (const [w, c] of [
    [width, INK],
    [Math.max(1, width - line * 2), PAPER],
  ] as const) {
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke({ width: w, color: c, cap: 'round', join: 'round' });
  }
}

/** 흰 바탕 + 검은 윤곽 원 */
export function blob(g: Graphics, x: number, y: number, r: number, line: number): void {
  g.circle(x, y, r).fill(PAPER).stroke({ width: line, color: INK });
}
