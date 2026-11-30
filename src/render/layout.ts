import type { StringIndex } from '../music/pitch';

/**
 * 화면 배치(탑뷰). 스크롤이 위, 연주자 머리가 아래.
 * 단위 u = 실제 바이올린 1mm 정도. 현 길이(너트→브리지) 330, 몸통 356 등 실제 비율을 따른다.
 */
export interface Layout {
  width: number;
  height: number;
  u: number;
  /** 현들의 가운데 x */
  cx: number;
  scrollTopY: number;
  nutY: number;
  bodyTopY: number;
  fbEndY: number;
  bridgeY: number;
  bodyBottomY: number;
  /** 활이 현을 지나는 y (지판 끝과 브리지 사이) */
  bowY: number;
  bowLength: number;
  head: { x: number; y: number; r: number };
  leftShoulder: { x: number; y: number };
  rightShoulder: { x: number; y: number };
  /** 현 s 의 y 위치에서의 x (너트에서 브리지로 갈수록 벌어짐) */
  stringX(s: StringIndex | number, y: number): number;
  /** 개방현에서 semis 반음 위를 짚는 y (실제 현 길이 공식) */
  stopY(semis: number): number;
  /** y 위치에서의 지판 왼쪽/오른쪽 끝 */
  fbEdge(y: number): { left: number; right: number };
}

const STRING_LEN = 330;
const NECK = 130; // 너트 → 몸통 위 끝
const BODY = 356;
const FB_LEN = 270;
const SCROLL = 100; // 너트 위로 줄감개 상자 + 스크롤
const HEAD_R = 60;

export function computeLayout(width: number, height: number): Layout {
  const total = SCROLL + NECK + BODY + HEAD_R * 2.2;
  const u = Math.max(0.6, (height - 30) / total);
  const cx = Math.max(150 * u, Math.min(width * 0.2, 260 * u));
  const scrollTopY = 15 + 6 * u;
  const nutY = scrollTopY + SCROLL * u;
  const bodyTopY = nutY + NECK * u;
  const bridgeY = nutY + STRING_LEN * u;
  const fbEndY = nutY + FB_LEN * u;
  const bodyBottomY = bodyTopY + BODY * u;

  const nutHalf = 8 * u; // 바깥 두 현 사이 절반 (너트)
  const bridgeHalf = 17 * u; // (브리지)
  const halfAt = (y: number) => nutHalf + (bridgeHalf - nutHalf) * ((y - nutY) / (bridgeY - nutY));
  const fbHalfNut = 12 * u;
  const fbHalfEnd = 21 * u;

  const head = { x: cx - 25 * u, y: bodyBottomY + HEAD_R * 0.75 * u, r: HEAD_R * u };

  return {
    width,
    height,
    u,
    cx,
    scrollTopY,
    nutY,
    bodyTopY,
    fbEndY,
    bridgeY,
    bodyBottomY,
    bowY: fbEndY + (bridgeY - fbEndY) * 0.55,
    bowLength: 420 * u,
    head,
    leftShoulder: { x: head.x - 140 * u, y: head.y + 25 * u },
    rightShoulder: { x: head.x + 140 * u, y: head.y + 25 * u },
    stringX(s, y) {
      const h = halfAt(y);
      return cx - h + (2 * h * s) / 3;
    },
    stopY(semis) {
      return nutY + STRING_LEN * u * (1 - 2 ** (-semis / 12));
    },
    fbEdge(y) {
      const t = Math.min(1, Math.max(0, (y - nutY) / (fbEndY - nutY)));
      const h = fbHalfNut + (fbHalfEnd - fbHalfNut) * t;
      return { left: cx - h, right: cx + h };
    },
  };
}
