import { Graphics } from 'pixi.js';
import type { Layout } from './layout';
import { INK, PAPER, SHADE } from './style';

/** 바이올린 몸체(움직이지 않는 부분). 현은 진동 때문에 PlayerView 에서 그린다. */
export class ViolinView {
  readonly g = new Graphics();

  draw(L: Layout): void {
    const { u, cx } = L;
    const g = this.g.clear();
    const line = 3 * u;
    const ink = { width: line, color: INK, join: 'round' as const, cap: 'round' as const };

    // ── 몸통: 위 볼록(upper bout) · 허리(C-bout) · 아래 볼록(lower bout)
    const T = L.bodyTopY;
    const X = (dx: number) => cx + dx * u;
    const Y = (dy: number) => T + dy * u;
    const side = (s: 1 | -1) => {
      const x = (dx: number) => cx + s * dx * u;
      return [
        [x(45), Y(0), x(84), Y(25), x(84), Y(75)],
        [x(84), Y(122), x(56), Y(140), x(56), Y(175)],
        [x(56), Y(212), x(103), Y(215), x(103), Y(270)],
        [x(103), Y(330), x(55), Y(356), X(0), Y(356)],
      ] as const;
    };
    g.moveTo(X(0), Y(0));
    for (const c of side(1)) g.bezierCurveTo(...c);
    // 왼쪽은 아래에서 위로 거꾸로
    const left = side(-1);
    g.bezierCurveTo(X(-55), Y(356), X(-103), Y(330), X(-103), Y(270));
    g.bezierCurveTo(left[2][2], left[2][3], left[2][0], left[2][1], X(-56), Y(175));
    g.bezierCurveTo(left[1][2], left[1][3], left[1][0], left[1][1], X(-84), Y(75));
    g.bezierCurveTo(X(-84), Y(25), X(-45), Y(0), X(0), Y(0));
    g.closePath().fill(PAPER).stroke(ink);

    // 가장자리 안쪽 선(퍼플링) 느낌
    g.ellipse(cx, Y(178), 70 * u, 160 * u).stroke({ width: 1.2 * u, color: INK, alpha: 0.25 });

    // ── f홀
    for (const s of [-1, 1] as const) {
      const fx = cx + s * 38 * u;
      const fy = L.bridgeY;
      g.moveTo(fx - s * 6 * u, fy - 38 * u)
        .bezierCurveTo(fx + s * 8 * u, fy - 20 * u, fx - s * 8 * u, fy + 20 * u, fx + s * 6 * u, fy + 38 * u)
        .stroke({ width: 2.5 * u, color: INK, cap: 'round' });
      g.circle(fx - s * 6 * u, fy - 38 * u, 2.6 * u).fill(INK);
      g.circle(fx + s * 6 * u, fy + 38 * u, 2.6 * u).fill(INK);
    }

    // ── 턱받침 (머리 쪽, 왼편)
    g.ellipse(cx - 48 * u, L.bodyBottomY - 30 * u, 42 * u, 28 * u).fill(SHADE).stroke(ink);

    // ── 줄걸이(테일피스)
    const tTop = L.bridgeY + 28 * u;
    const tBot = L.bodyBottomY - 12 * u;
    g.poly([cx - 14 * u, tTop, cx + 14 * u, tTop, cx + 22 * u, tBot, cx - 22 * u, tBot])
      .fill(PAPER)
      .stroke(ink);

    // ── 목 + 지판
    const nut = L.fbEdge(L.nutY);
    const end = L.fbEdge(L.fbEndY);
    g.poly([nut.left, L.nutY, nut.right, L.nutY, end.right, L.fbEndY, end.left, L.fbEndY])
      .fill(SHADE)
      .stroke(ink);

    // ── 브리지
    g.moveTo(cx - 24 * u, L.bridgeY)
      .lineTo(cx + 24 * u, L.bridgeY)
      .stroke({ width: 5 * u, color: INK, cap: 'round' });

    // ── 줄감개 상자 + 줄감개 + 스크롤
    const pbTop = L.scrollTopY + 32 * u;
    g.roundRect(cx - 11 * u, pbTop, 22 * u, L.nutY - pbTop, 5 * u)
      .fill(PAPER)
      .stroke(ink);
    for (let i = 0; i < 4; i++) {
      const py = pbTop + (12 + i * 16) * u;
      const s = i % 2 === 0 ? -1 : 1;
      g.roundRect(s < 0 ? cx - 34 * u : cx + 11 * u, py - 4 * u, 23 * u, 8 * u, 4 * u)
        .fill(PAPER)
        .stroke({ width: 2.2 * u, color: INK });
    }
    const sy = L.scrollTopY + 17 * u;
    g.circle(cx, sy, 16 * u).fill(PAPER).stroke(ink);
    g.circle(cx + 2 * u, sy + 1 * u, 9 * u).stroke({ width: 2 * u, color: INK });
    g.circle(cx + 3 * u, sy + 2 * u, 3.5 * u).fill(INK);

    // ── 너트
    g.moveTo(nut.left, L.nutY)
      .lineTo(nut.right, L.nutY)
      .stroke({ width: 4 * u, color: INK, cap: 'round' });
  }
}
