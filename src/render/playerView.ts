import { Graphics } from 'pixi.js';
import type { Layout } from './layout';
import { twoBone, follow } from './ik';
import { INK, PAPER, SHADE, blob, tube, type Pt } from './style';
import type { Fingering, Tuning } from '../music/pitch';

export interface PlayerFrame {
  dt: number;
  /** 초. 현 진동 애니메이션용 */
  time: number;
  fingerings: readonly Fingering[];
  /** fingerings 와 같은 순서의 실제 음. 반음 옮겨 짚는 음이면 기본 배정과 다르다 */
  midis: readonly number[];
  /** 0..1. 0이면 현이 안 떨린다 */
  soundGain: number;
  /** 활 위치 0(프로그)..1(팁) */
  bowPosition: number;
  bowContact: boolean;
  /** 이번 프레임에 왼손 피치카토로 튕긴 현들 */
  plucked?: readonly number[];
}

/**
 * 연주자(스틱맨) + 현 + 활. 매 프레임 다시 그린다.
 * back: 몸통·왼팔 (바이올린 아래) / front: 현·왼손·활·오른팔·머리 (바이올린 위)
 */
export class PlayerView {
  readonly back = new Graphics();
  readonly front = new Graphics();

  /** 손가락 1~4 끝 위치(평활) */
  private tips: (Pt | null)[] = [null, null, null, null];
  private bowLift = 0;
  /** 현별 튕긴 떨림 (1 → 0으로 줄어듦) */
  private pluckDecay = [0, 0, 0, 0];

  constructor(private tuning: Tuning) {}

  /** 곡이 바뀌면 음 배정도 바뀐다(손가락 기본 자리) */
  setTuning(t: Tuning): void {
    this.tuning = t;
  }

  update(L: Layout, f: PlayerFrame): void {
    const { u } = L;
    const back = this.back.clear();
    const front = this.front.clear();
    const line = 3 * u;

    // ── 왼손 기준점: 1포지션, 지판 왼쪽
    const palm: Pt = { x: L.fbEdge(L.nutY).left - 30 * u, y: L.nutY + 48 * u };
    const wrist: Pt = { x: palm.x - 12 * u, y: palm.y + 30 * u };

    // ── 몸통(어깨선) + 왼팔
    tube(back, [L.leftShoulder, L.rightShoulder], 70 * u, line);
    const le = twoBone(L.leftShoulder, wrist, 300 * u, 280 * u, -1).joint;
    tube(back, [L.leftShoulder, le, wrist], 30 * u, line);

    // ── 현 (짚은 곳~브리지가 떨림)
    const tailY = L.bridgeY + 28 * u;
    for (let s = 0; s < 4; s++) {
      const fi = f.fingerings.findIndex((x) => x.string === s);
      const fg = fi >= 0 ? f.fingerings[fi] : undefined;
      if (f.plucked?.includes(s)) this.pluckDecay[s] = 1;
      this.pluckDecay[s] *= Math.exp(-f.dt / 0.25);
      const level = Math.max(fg && f.soundGain > 0 ? f.soundGain : 0, this.pluckDecay[s]);
      const sounding = level > 0.02 && (!!fg || this.pluckDecay[s] > 0.02);
      const stopY = fg && fg.finger > 0 ? L.stopY(this.actualSemis(s, f.midis[fi])) : L.nutY;
      const w = (0.9 + s * -0.15 + 0.6) * u; // G현이 가장 굵다
      front.moveTo(L.stringX(s, L.nutY), L.nutY);
      if (sounding) {
        front.lineTo(L.stringX(s, stopY), stopY);
        const amp = level * 2.2 * u;
        const n = 18;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const y = stopY + (L.bridgeY - stopY) * t;
          const wob = amp * Math.sin(Math.PI * t) * Math.sin(f.time * 70 + s * 1.7 + (i % 2) * Math.PI);
          front.lineTo(L.stringX(s, y) + wob, y);
        }
      }
      front.lineTo(L.stringX(s, tailY), tailY);
      front.stroke({ width: w, color: INK });
    }

    // ── 왼손: 손바닥 + 엄지(지판 아래로 살짝) + 손가락 4개
    tube(front, [wrist, palm], 34 * u, line);
    front.ellipse(palm.x, palm.y, 20 * u, 36 * u).fill(PAPER).stroke({ width: line, color: INK });
    tube(front, [{ x: palm.x + 6 * u, y: palm.y + 22 * u }, { x: L.fbEdge(L.nutY).left + 3 * u, y: L.nutY + 30 * u }], 12 * u, line);

    const targets = this.fingerTargets(L, f.fingerings, f.midis);
    for (let i = 3; i >= 0; i--) {
      const knuckle: Pt = { x: palm.x + 14 * u, y: palm.y - 30 * u + i * 19 * u };
      const goal = targets[i]?.tip ?? { x: knuckle.x + 22 * u, y: knuckle.y + 6 * u };
      const tip = (this.tips[i] = this.tips[i] ? follow(this.tips[i]!, goal, f.dt, 0.035) : goal);
      const j = twoBone(knuckle, tip, 30 * u, 27 * u, -1).joint;
      tube(front, [knuckle, j, tip], 12 * u, line * 0.8);
      const pressed = !!targets[i];
      front
        .circle(tip.x, tip.y, (pressed ? 6.5 : 5) * u)
        .fill(pressed ? SHADE : PAPER)
        .stroke({ width: line * 0.8, color: INK });
    }

    // ── 활: 팁이 왼쪽, 프로그(손잡이)가 오른쪽. 다운보우 = 오른쪽으로
    this.bowLift = follow({ x: this.bowLift, y: 0 }, { x: f.bowContact ? 0 : 1, y: 0 }, f.dt, 0.05).x;
    const by = L.bowY - this.bowLift * 12 * u;
    const frogX = L.cx + f.bowPosition * L.bowLength;
    const tipX = frogX - L.bowLength;
    if (this.bowLift > 0.05) {
      // 들렸을 때 그림자
      front
        .moveTo(tipX, L.bowY + 6 * u)
        .lineTo(frogX, L.bowY + 6 * u)
        .stroke({ width: 4 * u, color: INK, alpha: 0.15 * this.bowLift, cap: 'round' });
    }
    front.moveTo(tipX + 8 * u, by + 5 * u).lineTo(frogX, by + 5 * u).stroke({ width: 1.6 * u, color: INK });
    tube(front, [{ x: tipX, y: by }, { x: frogX + 28 * u, y: by - 1 * u }], 7 * u, 2 * u);
    front.poly([tipX, by - 4 * u, tipX + 10 * u, by - 4 * u, tipX + 8 * u, by + 6 * u, tipX - 1 * u, by + 6 * u])
      .fill(PAPER)
      .stroke({ width: 2 * u, color: INK, join: 'round' });
    front.roundRect(frogX - 4 * u, by - 5 * u, 26 * u, 15 * u, 3 * u).fill(PAPER).stroke({ width: 2.2 * u, color: INK });

    // ── 오른팔 + 오른손 (닿지 않으면 고무처럼 늘어남)
    const hand: Pt = { x: frogX + 12 * u, y: by + 4 * u };
    const re = twoBone(L.rightShoulder, hand, 300 * u, 280 * u, 1).joint;
    tube(front, [L.rightShoulder, re, hand], 30 * u, line);
    blob(front, hand.x, hand.y, 17 * u, line);

    // ── 머리 (위에서 본 정수리)
    const h = L.head;
    front.ellipse(h.x - h.r * 0.98, h.y + 4 * u, 9 * u, 14 * u).fill(PAPER).stroke({ width: line, color: INK });
    front.ellipse(h.x + h.r * 0.98, h.y + 4 * u, 9 * u, 14 * u).fill(PAPER).stroke({ width: line, color: INK });
    front.ellipse(h.x, h.y - h.r * 0.95, 11 * u, 14 * u).fill(PAPER).stroke({ width: line, color: INK }); // 코
    blob(front, h.x, h.y, h.r, line);
    // 가마 + 머리카락
    front.circle(h.x + 8 * u, h.y + 12 * u, 3 * u).fill(INK);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const r0 = 6 * u;
      const r1 = h.r * 0.8;
      front
        .moveTo(h.x + 8 * u + Math.cos(a) * r0, h.y + 12 * u + Math.sin(a) * r0)
        .quadraticCurveTo(
          h.x + 8 * u + Math.cos(a + 0.5) * r1 * 0.6,
          h.y + 12 * u + Math.sin(a + 0.5) * r1 * 0.6,
          h.x + 8 * u + Math.cos(a + 0.9) * r1,
          h.y + 12 * u + Math.sin(a + 0.9) * r1,
        )
        .stroke({ width: 2 * u, color: INK, cap: 'round' });
    }
  }

  /** 현 s 의 손가락 n 기본 자리가 개방현보다 몇 반음 위인지 */
  private semis(s: number, n: number): number {
    return this.tuning.pitches[s][n] - this.tuning.pitches[s][0];
  }

  /** 현 s 에서 midi 음을 내는 자리가 개방현보다 몇 반음 위인지 */
  private actualSemis(s: number, midi: number): number {
    return midi - this.tuning.pitches[s][0];
  }

  /**
   * 손가락별 목표 지점.
   * - 그 손가락이 맨 위 운지인 현 → 실제 음 자리 (여러 현이면 가운데: 한 손가락으로 두 현 짚기)
   * - 더 높은 손가락을 짚은 현 → 아래 손가락도 기본 자리에 내려 둠 (실제 연주 습관)
   * - 4번(새끼)은 지금 운지 방식에선 안 씀
   */
  private fingerTargets(
    L: Layout,
    fingerings: readonly Fingering[],
    midis: readonly number[],
  ): ({ tip: Pt } | null)[] {
    const out: ({ tip: Pt } | null)[] = [null, null, null, null];
    for (let n = 1; n <= 3; n++) {
      let picks = fingerings.flatMap((x, i) => (x.finger === n ? [{ s: x.string as number, semis: this.actualSemis(x.string, midis[i]) }] : []));
      if (picks.length === 0) {
        picks = fingerings.flatMap((x) => (x.finger > n ? [{ s: x.string as number, semis: this.semis(x.string, n) }] : []));
      }
      if (picks.length === 0) continue;
      let sx = 0;
      let sy = 0;
      for (const { s, semis } of picks) {
        const y = L.stopY(semis) - 4 * L.u; // 손끝은 짚는 점 바로 위(너트 쪽)
        sx += L.stringX(s, y);
        sy += y;
      }
      out[n - 1] = { tip: { x: sx / picks.length, y: sy / picks.length } };
    }
    return out;
  }
}
