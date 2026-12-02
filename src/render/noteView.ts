import { Container, Graphics, Text } from 'pixi.js';
import type { Layout } from './layout';
import type { Chart, ChartNote, NotePart } from '../music/chart';
import { TAP_WINDOW, type Judge, type JudgeState } from '../game/judge';
import { INK, PAPER, SHADE } from './style';

/** 화면 오른쪽 끝까지 몇 초 앞을 보여 줄지 */
const LOOK_AHEAD = 3.2;
/** 지나간 노트 꼬리를 몇 초까지 보여 줄지 */
const TRAIL = 0.6;

/**
 * 흐르는 노트 (Trombone Champ 식).
 * 노트는 오른쪽에서 왼쪽으로 흘러와, 그 음을 짚는 높이(y)에서 해당 현(x)에 닿는다.
 * - 활 노트: 막대. 칠해진 구간은 검게. 더블스톱은 현마다 막대 + 머리끼리 연결선
 * - 꾸밈음: 작은 동그라미("따닥")
 * - 왼손 피치카토: 동그라미 + 위에 "+" (스페이스)
 * 글자 = 누를 키, ○ = 아무 키도 안 누름(개방현).
 */
export class NoteView {
  readonly root = new Container();
  private readonly g = new Graphics();
  private readonly labels = new Map<ChartNote, Text[]>();
  private readonly feedback: Text;
  private readonly score: Text;
  private u = 1;
  private readonly textColor = new WeakMap<Text, number>();

  constructor(
    private readonly chart: Chart,
    keyLabel: (p: NotePart) => string,
  ) {
    this.root.addChild(this.g);
    for (const n of chart.melody) {
      const texts = n.parts.map((p) => {
        const t = new Text({ text: keyLabel(p), style: textStyle(16, INK) });
        t.anchor.set(0.5);
        t.visible = false;
        this.root.addChild(t);
        return t;
      });
      this.labels.set(n, texts);
    }
    this.feedback = new Text({ text: '', style: textStyle(26, INK) });
    this.feedback.anchor.set(0, 0.5);
    this.score = new Text({ text: '', style: textStyle(22, INK) });
    this.score.anchor.set(0.5, 0);
    this.root.addChild(this.feedback, this.score);
  }

  /** 노트가 도착하는 지점(현 위, 짚는 높이) */
  target(L: Layout, p: NotePart): { x: number; y: number } {
    const semis = p.midi - this.chart.tuning.pitches[p.string][0];
    const y = p.finger === 0 ? L.nutY - 14 * L.u : L.stopY(semis) - 2 * L.u;
    return { x: L.stringX(p.string, Math.max(y, L.nutY)), y };
  }

  update(L: Layout, now: number, judge: Judge, state: JudgeState, current: ChartNote | null, showScore: boolean): void {
    const { u } = L;
    if (u !== this.u) {
      this.u = u;
      for (const ts of this.labels.values()) for (const t of ts) t.style.fontSize = 15 * u;
      this.feedback.style.fontSize = 24 * u;
      this.score.style.fontSize = 20 * u;
    }
    const g = this.g.clear();
    const pxPerSec = (L.width - L.cx) / LOOK_AHEAD;
    const h = 13 * u; // 노트 두께
    const line = 2.5 * u;

    for (const n of this.chart.melody) {
      const texts = this.labels.get(n)!;
      const end = n.time + Math.max(n.duration, n.kind === 'bow' ? 0 : TAP_WINDOW);
      if (n.time > now + LOOK_AHEAD || end < now - TRAIL) {
        for (const t of texts) t.visible = false;
        continue;
      }
      const past = end < now;
      const fade = past ? Math.max(0, 1 - (now - end) / TRAIL) : 1;
      const isCur = n === current;
      const targets = n.parts.map((p) => this.target(L, p));

      if (n.kind === 'bow') {
        const heads: { x: number; y: number }[] = [];
        targets.forEach((tg, i) => {
          const x0 = tg.x + (n.time - now) * pxPerSec + 1.5 * u;
          const x1 = tg.x + (n.time + n.duration - now) * pxPerSec - 1.5 * u;
          g.roundRect(x0, tg.y - h / 2, Math.max(2, x1 - x0), h, h / 2)
            .fill({ color: PAPER, alpha: fade })
            .stroke({ width: isCur ? line * 1.6 : line, color: INK, alpha: fade });
          for (const [a, b] of judge.fills.get(n) ?? []) {
            const xa = Math.max(x0, tg.x + (a - now) * pxPerSec);
            const xb = Math.min(x1, tg.x + (b - now) * pxPerSec);
            if (xb > xa) g.rect(xa, tg.y - h / 2 + line, xb - xa, h - line * 2).fill({ color: INK, alpha: fade * 0.85 });
          }
          // 키 글자: 머리에 붙어 오다가, 연주 중엔 현 위에 고정
          const head = { x: Math.max(x0, tg.x) - 1 * u, y: tg.y };
          heads.push(head);
          this.drawLabelDisc(g, texts[i], head.x, head.y, 11 * u, isCur ? SHADE : PAPER, INK, fade, line);
        });
        if (heads.length > 1) {
          // 더블스톱: 머리끼리 연결
          g.moveTo(heads[0].x, heads[0].y);
          for (const p of heads.slice(1)) g.lineTo(p.x, p.y);
          g.stroke({ width: line * 1.4, color: INK, alpha: fade * 0.6 });
        }
      } else {
        // 탭 노트(꾸밈음·피치카토): 시각에 현에 닿는 동그라미
        const hit = judge.taps.has(n);
        const missed = !hit && now > n.time + TAP_WINDOW;
        const alpha = fade * (missed ? 0.35 : 1);
        targets.forEach((tg, i) => {
          const x = tg.x + (n.time - now) * pxPerSec;
          const r = (n.kind === 'grace' ? 8 : 11) * u;
          this.drawLabelDisc(g, texts[i], x, tg.y, r, hit ? INK : PAPER, hit ? PAPER : INK, alpha, line);
          const fs = (n.kind === 'grace' ? 11 : 15) * u;
          if (texts[i].style.fontSize !== fs) texts[i].style.fontSize = fs;
          if (n.kind === 'pizz') {
            // 스페이스로 튕기라는 "+"
            const py = tg.y - r - 7 * u;
            g.moveTo(x - 5 * u, py).lineTo(x + 5 * u, py).moveTo(x, py - 5 * u).lineTo(x, py + 5 * u);
            g.stroke({ width: 2.5 * u, color: INK, alpha, cap: 'round' });
          }
        });
      }
    }

    // 지금 노트의 목표 지점 표시
    if (current) {
      for (const p of current.parts) {
        const tg = this.target(L, p);
        g.circle(tg.x, tg.y, 17 * u).stroke({ width: 2 * u, color: INK, alpha: 0.5 });
      }
    }

    // 판정 한마디
    const msg: Record<JudgeState, string> = { idle: '', hit: '', silent: '활을 켜!', wrong: '삑사리!', miss: '' };
    this.feedback.text = msg[state];
    if (current) {
      const tg = this.target(L, current.parts[current.parts.length - 1]);
      this.feedback.position.set(tg.x + 30 * u, tg.y - 34 * u);
    }

    this.score.visible = showScore;
    this.score.text = `정확도 ${(judge.accuracySoFar(now) * 100).toFixed(0)}%`;
    this.score.position.set(L.width / 2, 16 * u);
  }

  private drawLabelDisc(
    g: Graphics,
    t: Text,
    x: number,
    y: number,
    r: number,
    fill: number,
    textColor: number,
    alpha: number,
    line: number,
  ): void {
    g.circle(x, y, r).fill({ color: fill, alpha }).stroke({ width: line, color: INK, alpha });
    t.visible = alpha > 0.05;
    t.alpha = alpha;
    if (this.textColor.get(t) !== textColor) {
      // fill 은 읽으면 객체로 바뀌어 비교가 안 돼서 따로 기억한다
      t.style.fill = textColor;
      this.textColor.set(t, textColor);
    }
    t.position.set(x, y);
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
