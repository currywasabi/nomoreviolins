import { Container, Graphics, Text } from 'pixi.js';
import type { Layout } from './layout';
import type { Chart, ChartNote } from '../music/chart';
import type { Judge, JudgeState } from '../game/judge';
import { INK, PAPER, SHADE } from './style';

/** 화면 오른쪽 끝까지 몇 초 앞을 보여 줄지 */
const LOOK_AHEAD = 3.2;
/** 지나간 노트 꼬리를 몇 초까지 보여 줄지 */
const TRAIL = 0.6;

/**
 * 흐르는 노트 (Trombone Champ 식).
 * 노트는 오른쪽에서 왼쪽으로 흘러와, 그 음을 짚는 높이(y)에서 해당 현(x)에 닿는다.
 * 개방현 노트는 너트 바로 위 높이, 글자 대신 ○.
 * 칠해진 구간은 검게, 지나간 부분은 꼬리로 잠깐 남았다 사라진다.
 */
export class NoteView {
  readonly root = new Container();
  private readonly g = new Graphics();
  private readonly labels = new Map<ChartNote, Text>();
  private readonly feedback: Text;
  private readonly score: Text;
  private u = 1;

  constructor(
    private readonly chart: Chart,
    keyLabel: (n: ChartNote) => string,
  ) {
    this.root.addChild(this.g);
    for (const n of chart.melody) {
      const t = new Text({ text: keyLabel(n), style: textStyle(16, INK) });
      t.anchor.set(0.5);
      t.visible = false;
      this.labels.set(n, t);
      this.root.addChild(t);
    }
    this.feedback = new Text({ text: '', style: textStyle(26, INK) });
    this.feedback.anchor.set(0, 0.5);
    this.score = new Text({ text: '', style: textStyle(22, INK) });
    this.root.addChild(this.feedback, this.score);
  }

  /** 노트가 도착하는 지점(현 위, 짚는 높이) */
  target(L: Layout, n: ChartNote): { x: number; y: number } {
    const y = n.finger === 0 ? L.nutY - 14 * L.u : L.stopY(n.midi - this.chart.tuning.pitches[n.string][0]) - 2 * L.u;
    return { x: L.stringX(n.string, Math.max(y, L.nutY)), y };
  }

  update(L: Layout, now: number, judge: Judge, state: JudgeState, current: ChartNote | null, showScore: boolean): void {
    const { u } = L;
    if (u !== this.u) {
      this.u = u;
      for (const t of this.labels.values()) t.style.fontSize = 15 * u;
      this.feedback.style.fontSize = 24 * u;
      this.score.style.fontSize = 20 * u;
    }
    const g = this.g.clear();
    const pxPerSec = (L.width - L.cx) / LOOK_AHEAD;
    const h = 13 * u; // 노트 두께
    const line = 2.5 * u;

    for (const n of this.chart.melody) {
      const label = this.labels.get(n)!;
      const end = n.time + n.duration;
      if (n.time > now + LOOK_AHEAD || end < now - TRAIL) {
        label.visible = false;
        continue;
      }
      const tg = this.target(L, n);
      const x0 = tg.x + (n.time - now) * pxPerSec + 1.5 * u;
      const x1 = tg.x + (end - now) * pxPerSec - 1.5 * u;
      const past = end < now;
      const alpha = past ? Math.max(0, 1 - (now - end) / TRAIL) : 1;
      const isCur = n === current;

      // 몸통
      g.roundRect(x0, tg.y - h / 2, Math.max(2, x1 - x0), h, h / 2)
        .fill({ color: PAPER, alpha })
        .stroke({ width: isCur ? line * 1.6 : line, color: INK, alpha });
      // 칠한 구간
      for (const [a, b] of judge.fills.get(n) ?? []) {
        const xa = tg.x + (a - now) * pxPerSec;
        const xb = tg.x + (b - now) * pxPerSec;
        g.rect(Math.max(x0, xa), tg.y - h / 2 + line, Math.max(0, Math.min(x1, xb) - Math.max(x0, xa)), h - line * 2).fill({
          color: INK,
          alpha: alpha * 0.85,
        });
      }

      // 키 글자: 머리에 붙어 오다가, 연주 중엔 현 위에 고정
      const lx = Math.max(x0, tg.x) - 1 * u;
      const r = 11 * u;
      g.circle(lx, tg.y, r)
        .fill({ color: isCur ? SHADE : PAPER, alpha })
        .stroke({ width: line, color: INK, alpha });
      label.visible = alpha > 0.05;
      label.alpha = alpha;
      label.position.set(lx, tg.y);
    }

    // 지금 노트의 목표 지점 표시
    if (current) {
      const tg = this.target(L, current);
      g.circle(tg.x, tg.y, 17 * u).stroke({ width: 2 * u, color: INK, alpha: 0.5 });
    }

    // 판정 한마디
    const msg: Record<JudgeState, string> = {
      idle: '',
      hit: '',
      silent: '활을 켜!',
      wrong: '삑사리!',
      miss: '',
    };
    this.feedback.text = msg[state];
    if (current) {
      const tg = this.target(L, current);
      this.feedback.position.set(tg.x + 30 * u, tg.y - 34 * u);
    }

    this.score.visible = showScore;
    this.score.text = `정확도 ${(judge.accuracySoFar(now) * 100).toFixed(0)}%`;
    this.score.anchor.set(0.5, 0);
    this.score.position.set(L.width / 2, 16 * u);
  }
}

function textStyle(size: number, color: number) {
  return {
    fontFamily: '"Comic Sans MS", "Malgun Gothic", sans-serif',
    fontSize: size,
    fontWeight: '900' as const,
    fill: color,
  };
}
