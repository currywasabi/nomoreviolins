import { Container, Graphics } from 'pixi.js';
import type { Layout } from './layout';
import { INK, PAPER, tube, type Pt } from './style';

export interface DanceFrame {
  /** 곡 박(4분음표 단위). null 이면 곡 밖(시작 화면·준비) → 느긋하게 흔들기 */
  beat: number | null;
  /** 실제 시간(초) */
  time: number;
  dt: number;
  combo: number;
  /** 지금 삑사리가 나는 중 → 귀 막기 */
  cringe: boolean;
}

type Look = 'plain' | 'hat' | 'bun' | 'cat';

interface Dancer {
  look: Look;
  /** 박 어긋남(0..1) — 다 같이 똑같이 움직이면 심심하다 */
  phase: number;
  scale: number;
}

const CAST: Dancer[] = [
  { look: 'hat', phase: 0, scale: 1 },
  { look: 'cat', phase: 0.25, scale: 1 },
  { look: 'plain', phase: 0.5, scale: 1.08 },
  { look: 'bun', phase: 0.15, scale: 0.95 },
];

/**
 * 뒤에서 춤추는 관객들. 노트가 흐르는 줄 아래 빈 바닥에 선다.
 *   콤보 0~2  : 설렁설렁 흔들기
 *   콤보 3~9  : 박마다 들썩 + 팔 번갈아 올리기
 *   콤보 10~  : 박마다 점프 + 만세
 *   삑사리 / 콤보 끊김 : 귀 막고 움찔
 */
export class Dancers {
  readonly root = new Container();
  private readonly g = new Graphics();
  /** 콤보 끊김 움찔 남은 시간(초) */
  private flinch = 0;

  constructor() {
    this.root.addChild(this.g);
    this.root.alpha = 0.8;
  }

  /** 콤보가 끊기면 다 같이 움찔 */
  comboBroke(): void {
    this.flinch = 0.9;
  }

  reset(): void {
    this.flinch = 0;
  }

  update(L: Layout, f: DanceFrame): void {
    const { u } = L;
    const g = this.g.clear();
    this.flinch = Math.max(0, this.flinch - f.dt);

    const left = L.cx + 480 * u; // 연주자 오른팔·활 끝보다 오른쪽
    const right = L.width - 50 * u;
    const ground = L.height - 16 * u;
    const slot = 150 * u;
    const count = Math.max(0, Math.min(CAST.length, Math.floor((right - left) / slot) + 1));
    if (count === 0) return;
    const gap = count > 1 ? (right - left) / (count - 1) : 0;

    // 바닥 선
    g.moveTo(left - 60 * u, ground).lineTo(right + 60 * u, ground).stroke({ width: 2.5 * u, color: INK, alpha: 0.5 });

    const cringe = f.cringe || this.flinch > 0;
    const level = f.beat === null ? 0 : f.combo >= 10 ? 2 : f.combo >= 3 ? 1 : 0;
    for (let i = 0; i < count; i++) {
      const d = CAST[i];
      // 곡 밖에선 실제 시간으로 느긋하게(1.2초에 한 번)
      const beat = (f.beat ?? f.time / 1.2) + d.phase;
      const x = count > 1 ? left + gap * i : (left + right) / 2;
      const s = u * d.scale;
      if (d.look === 'cat') drawCat(g, x, ground, s, beat, level, cringe, f.time);
      else drawPerson(g, x, ground, s, beat, level, cringe, f.time, d.look);
    }
  }
}

/** 박 안에서의 들썩임 0..1 (박 시작에 바닥, 반 박에 꼭대기) */
function bounce(beat: number): number {
  return Math.abs(Math.sin(Math.PI * beat));
}

function drawPerson(
  g: Graphics,
  x: number,
  ground: number,
  s: number,
  beat: number,
  level: number,
  cringe: boolean,
  time: number,
  look: Look,
): void {
  const line = 3 * s;
  const limb = 10 * s;
  const b = bounce(beat);
  const odd = Math.floor(beat) % 2 === 0 ? 1 : -1;

  let jump = 0;
  let sway = 0;
  let crouch = 0;
  if (cringe) {
    crouch = 14 * s;
    sway = Math.sin(time * 40) * 3 * s; // 부들부들
  } else if (level === 0) {
    sway = Math.sin(Math.PI * beat) * 10 * s;
    crouch = b * 4 * s;
  } else if (level === 1) {
    crouch = (1 - b) * 10 * s;
    sway = odd * b * 6 * s;
  } else {
    jump = b * 28 * s;
    crouch = (1 - b) * 8 * s;
  }

  const legLen = 70 * s;
  const hip: Pt = { x: x + sway * 0.4, y: ground - legLen + crouch - jump };
  const neck: Pt = { x: x + sway, y: hip.y - 62 * s };
  const headR = 19 * s;
  const head: Pt = { x: neck.x + sway * 0.3, y: neck.y - headR - 4 * s };

  // 다리: 무릎이 바깥으로 굽는다
  const spread = (level === 2 ? 22 : 15) * s;
  for (const side of [-1, 1]) {
    const foot: Pt = { x: x + side * spread, y: ground - jump };
    const knee: Pt = { x: (hip.x + foot.x) / 2 + side * (crouch * 0.9 + 3 * s), y: (hip.y + foot.y) / 2 };
    tube(g, [hip, knee, foot], limb, line);
  }
  // 몸통
  tube(g, [hip, neck], 14 * s, line);

  // 팔
  const shoulder: Pt = { x: neck.x, y: neck.y + 8 * s };
  for (const side of [-1, 1]) {
    let hand: Pt;
    let elbow: Pt;
    if (cringe) {
      // 귀 막기
      hand = { x: head.x + side * (headR + 2 * s), y: head.y };
      elbow = { x: shoulder.x + side * 30 * s, y: shoulder.y - 6 * s };
    } else if (level === 0) {
      const a = Math.PI / 2 + side * (0.35 + 0.15 * Math.sin(Math.PI * beat));
      hand = { x: shoulder.x + Math.cos(a) * 52 * s, y: shoulder.y + Math.sin(a) * 52 * s };
      elbow = mid(shoulder, hand, side * 6 * s);
    } else if (level === 1) {
      // 박마다 한쪽 팔씩 번쩍
      const up = side === odd;
      const a = up ? -Math.PI / 2 + side * 0.35 : Math.PI / 2 + side * 0.6;
      const r = up ? 50 + 6 * b : 46;
      hand = { x: shoulder.x + Math.cos(a) * r * s, y: shoulder.y + Math.sin(a) * r * s };
      elbow = mid(shoulder, hand, side * 10 * s);
    } else {
      // 만세 + 흔들기
      const a = -Math.PI / 2 + side * (0.55 + 0.2 * Math.sin(Math.PI * 2 * beat));
      hand = { x: shoulder.x + Math.cos(a) * 54 * s, y: shoulder.y + Math.sin(a) * 54 * s };
      elbow = mid(shoulder, hand, side * 8 * s);
    }
    tube(g, [shoulder, elbow, hand], limb, line);
    g.circle(hand.x, hand.y, 6 * s).fill(PAPER).stroke({ width: line, color: INK });
  }

  // 머리 + 꾸밈
  if (look === 'bun') g.circle(head.x, head.y - headR - 4 * s, 9 * s).fill(PAPER).stroke({ width: line, color: INK });
  g.circle(head.x, head.y, headR).fill(PAPER).stroke({ width: line, color: INK });
  if (look === 'hat') {
    g.rect(head.x - 13 * s, head.y - headR - 26 * s, 26 * s, 24 * s).fill(INK);
    g.rect(head.x - 22 * s, head.y - headR - 4 * s, 44 * s, 5 * s).fill(INK);
  }
  drawFace(g, head, s, cringe, level);
}

function drawCat(
  g: Graphics,
  x: number,
  ground: number,
  s: number,
  beat: number,
  level: number,
  cringe: boolean,
  time: number,
): void {
  const line = 3 * s;
  const b = bounce(beat);
  // 삑사리엔 털이 서서 펄쩍
  const jump = cringe ? 30 * s + Math.sin(time * 30) * 3 * s : level === 2 ? b * 30 * s : level === 1 ? b * 12 * s : b * 3 * s;
  const squash = level === 0 || cringe ? 1 : 1 - (1 - b) * 0.15;
  const bw = 42 * s;
  const bh = 30 * s * squash;
  const by = ground - bh - jump;
  const sway = level === 0 ? Math.sin(Math.PI * beat) * 4 * s : 0;

  // 꼬리 (박에 맞춰 흔들)
  const wag = Math.sin(Math.PI * 2 * beat) * (cringe ? 0.2 : 0.8);
  const tailBase: Pt = { x: x - bw * 0.9, y: by + bh * 0.4 };
  const tailMid: Pt = { x: tailBase.x - 18 * s, y: tailBase.y - 20 * s };
  const tailTip: Pt = { x: tailMid.x + Math.sin(wag) * 22 * s, y: tailMid.y - Math.cos(wag) * 22 * s };
  tube(g, [tailBase, tailMid, tailTip], 9 * s, line);

  // 다리 4개
  for (const lx of [-0.6, -0.25, 0.25, 0.6]) {
    const top: Pt = { x: x + sway + lx * bw, y: by + bh * 0.6 };
    tube(g, [top, { x: top.x + (cringe ? lx * 10 * s : 0), y: ground - jump * (cringe ? 0.3 : 0.6) }], 9 * s, line);
  }
  // 몸통
  g.ellipse(x + sway, by + bh * 0.5, bw, bh * 0.6).fill(PAPER).stroke({ width: line, color: INK });
  if (cringe) {
    // 곤두선 털
    for (let i = -3; i <= 3; i++) {
      const px = x + sway + i * bw * 0.25;
      g.moveTo(px, by + bh * 0.05).lineTo(px + 3 * s, by - 9 * s).stroke({ width: 2 * s, color: INK });
    }
  }

  // 머리 + 귀
  const hr = 20 * s;
  const head: Pt = { x: x + sway + bw * 0.85, y: by - hr * 0.3 - (level >= 1 && !cringe ? b * 4 * s : 0) };
  const earUp = cringe ? 0.45 : 1; // 삑사리엔 귀가 눕는다
  for (const side of [-1, 1]) {
    const ex = head.x + side * hr * 0.6;
    g.poly([ex - 8 * s, head.y - hr * 0.6, ex + 8 * s, head.y - hr * 0.6, ex + side * 5 * s, head.y - hr * (0.6 + 0.8 * earUp)])
      .fill(PAPER)
      .stroke({ width: line, color: INK, join: 'round' });
  }
  g.circle(head.x, head.y, hr).fill(PAPER).stroke({ width: line, color: INK });
  drawFace(g, head, s, cringe, level);
  // 수염
  for (const side of [-1, 1]) {
    for (const dy of [-2, 3]) {
      g.moveTo(head.x + side * 8 * s, head.y + 6 * s + dy * s)
        .lineTo(head.x + side * 24 * s, head.y + 3 * s + dy * 2 * s)
        .stroke({ width: 1.5 * s, color: INK });
    }
  }
}

function drawFace(g: Graphics, head: Pt, s: number, cringe: boolean, level: number): void {
  if (cringe) {
    // 질끈 감은 눈 > <
    for (const side of [-1, 1]) {
      const ex = head.x + side * 7 * s;
      g.moveTo(ex - side * 4 * s, head.y - 7 * s)
        .lineTo(ex + side * 3 * s, head.y - 3 * s)
        .lineTo(ex - side * 4 * s, head.y + 1 * s)
        .stroke({ width: 2.2 * s, color: INK, cap: 'round', join: 'round' });
    }
    // 삐뚤빼뚤 입
    g.moveTo(head.x - 7 * s, head.y + 9 * s);
    for (let i = 1; i <= 4; i++) g.lineTo(head.x - 7 * s + i * 3.5 * s, head.y + 9 * s + (i % 2 ? -2.5 : 0) * s);
    g.stroke({ width: 2 * s, color: INK, cap: 'round', join: 'round' });
    return;
  }
  for (const side of [-1, 1]) g.circle(head.x + side * 7 * s, head.y - 3 * s, 2.6 * s).fill(INK);
  if (level >= 2) {
    // 신나서 입 벌림
    g.ellipse(head.x, head.y + 8 * s, 5 * s, 4 * s).fill(INK);
  } else {
    g.moveTo(head.x + Math.cos(0.3) * 7 * s, head.y + 3 * s + Math.sin(0.3) * 7 * s)
      .arc(head.x, head.y + 3 * s, 7 * s, 0.3, Math.PI - 0.3)
      .stroke({ width: 2 * s, color: INK, cap: 'round' });
  }
}

function mid(a: Pt, b: Pt, out: number): Pt {
  return { x: (a.x + b.x) / 2 + out, y: (a.y + b.y) / 2 + Math.abs(out) * 0.4 };
}
