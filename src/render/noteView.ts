import { Container, Graphics, Text } from 'pixi.js';
import type { Layout } from './layout';
import type { Chart, ChartNote } from '../music/chart';
import type { Judge, JudgeState, NoteRating } from '../game/judge';
import { INK, PAPER, SHADE } from './style';

/** 화면 오른쪽 끝까지 몇 초 앞을 보여 줄지 */
const LOOK_AHEAD = 3.2;
/** 지나간 노트 꼬리를 몇 초까지 보여 줄지 */
const TRAIL = 0.6;
/** 노트 한마디 팝업이 떠 있는 시간(초, 실제 시간) */
const POPUP_LIFE = 0.9;

interface Popup {
  text: Text;
  born: number;
  big: boolean;
}

/**
 * 흐르는 노트 (Trombone Champ 식).
 * 노트는 오른쪽에서 왼쪽으로 흘러와, 그 음을 짚는 높이(y)에서 해당 현(x)에 닿는다.
 * 개방현 노트는 너트 바로 위 높이, 글자 대신 ○.
 * 칠해진 구간은 검게, 지나간 부분은 꼬리로 잠깐 남았다 사라진다.
 * 트레몰로 노트는 몸통 안에 지그재그(~~~)가 그려진다.
 * 왼손 트레몰로 노트는 번갈아 짚을 음 높이에 흐릿한 노트가 같이 오고, 둘 사이를 지그재그가 잇는다.
 * 노트가 끝날 때마다 한마디가 튀어나오고, 콤보 수가 그 아래에 붙는다.
 */
export class NoteView {
  readonly root = new Container();
  private readonly g = new Graphics();
  private readonly labels = new Map<ChartNote, Text>();
  private readonly feedback: Text;
  private readonly score: Text;
  private readonly combo: Text;
  private readonly popups: Popup[] = [];
  private comboShown = 0;
  private comboBump = 0;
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
    this.combo = new Text({ text: '', style: outlined(30) });
    this.combo.anchor.set(0.5);
    this.root.addChild(this.feedback, this.score, this.combo);
  }

  /** 노트 평가를 팝업으로 */
  rate(r: NoteRating): void {
    const big = r.ratio >= 0.95;
    const text = new Text({ text: r.word, style: outlined((big ? 44 : 34) * this.u) });
    text.anchor.set(0.5);
    this.root.addChild(text);
    this.popups.push({ text, born: performance.now() / 1000, big });
    if (this.popups.length > 4) this.popups.shift()!.text.destroy();
    if (r.combo > this.comboShown) this.comboBump = 1;
    this.comboShown = r.combo;
  }

  /** 다시 하기·곡 바꾸기 */
  clearRatings(): void {
    for (const p of this.popups) p.text.destroy();
    this.popups.length = 0;
    this.comboShown = 0;
  }

  /** 노트가 도착하는 지점(현 위, 짚는 높이) */
  target(L: Layout, n: Pick<ChartNote, 'string' | 'finger' | 'midi'>): { x: number; y: number } {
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
      this.combo.style = outlined(26 * u);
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

      // 왼손 트레몰로: 번갈아 짚을 음 높이의 흐릿한 노트 + 둘을 잇는 지그재그
      if (n.alt) {
        const ta = this.target(L, n.alt);
        const ax0 = ta.x + (n.time - now) * pxPerSec + 1.5 * u;
        const ax1 = ta.x + (end - now) * pxPerSec - 1.5 * u;
        g.roundRect(ax0, ta.y - h / 2, Math.max(2, ax1 - ax0), h, h / 2)
          .fill({ color: PAPER, alpha: alpha * 0.8 })
          .stroke({ width: line * 0.8, color: INK, alpha: alpha * 0.45 });
        const step = 16 * u;
        const left = Math.max(x0, ax0) + h / 2;
        const right = Math.min(x1, ax1) - h / 2;
        if (right > left) {
          g.moveTo(left, tg.y);
          let k = 1;
          for (let x = left + step; x < right; x += step, k++) {
            const sx = x + (ta.x - tg.x) * (k % 2); // 현이 다르면 x도 살짝 다르다
            g.lineTo(sx, k % 2 ? ta.y : tg.y);
          }
          g.stroke({ width: 1.8 * u, color: INK, alpha: alpha * 0.6 });
        }
      }

      // 몸통
      g.roundRect(x0, tg.y - h / 2, Math.max(2, x1 - x0), h, h / 2)
        .fill({ color: PAPER, alpha })
        .stroke({ width: isCur ? line * 1.6 : line, color: INK, alpha });
      // 트레몰로: 지그재그
      if (n.tremolo && x1 - x0 > h) {
        const step = 7 * u;
        const amp = h * 0.24;
        g.moveTo(x0 + h / 2, tg.y);
        let k = 0;
        for (let x = x0 + h / 2 + step / 2; x < x1 - h / 2; x += step / 2, k++) {
          g.lineTo(x, tg.y + (k % 2 === 0 ? -amp : amp));
        }
        g.stroke({ width: 1.6 * u, color: INK, alpha: alpha * 0.7 });
      }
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
      if (n.alt) {
        // 글자가 길어서(예: ○↔E) 알약 모양
        const w = Math.max(2 * r, label.width + 8 * u);
        g.roundRect(lx - w / 2, tg.y - r, w, 2 * r, r)
          .fill({ color: isCur ? SHADE : PAPER, alpha })
          .stroke({ width: line, color: INK, alpha });
      } else {
        g.circle(lx, tg.y, r)
          .fill({ color: isCur ? SHADE : PAPER, alpha })
          .stroke({ width: line, color: INK, alpha });
      }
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
      flat: '흔들어!',
      still: '손가락 파닥파닥!',
      wrong: '삑사리!',
      miss: '',
    };
    this.feedback.text = msg[state];
    if (current) {
      const tg = this.target(L, current);
      this.feedback.position.set(tg.x + 30 * u, tg.y - 34 * u);
    }

    this.score.visible = showScore;
    this.score.text = `정확도 ${(judge.accuracySoFar(now) * 100).toFixed(0)}% · 점수 ${judge.score.toLocaleString()}`;
    this.score.anchor.set(0.5, 0);
    this.score.position.set(L.width / 2, 16 * u);

    // 노트 한마디 + 콤보: 현 오른쪽, 노트가 흐르는 줄 아래
    const px = L.cx + 330 * u;
    const py = L.nutY + 150 * u;
    const t = performance.now() / 1000;
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      const a = (t - p.born) / POPUP_LIFE;
      if (a >= 1) {
        p.text.destroy();
        this.popups.splice(i, 1);
        continue;
      }
      const pop = Math.max(0, 1 - a * 6); // 처음에 크게 튀어나왔다 줄어듦
      p.text.scale.set(1 + 0.45 * pop);
      p.text.rotation = (p.big ? -0.08 : -0.04) * (1 - a);
      p.text.alpha = a < 0.55 ? 1 : 1 - (a - 0.55) / 0.45;
      p.text.position.set(px, py - 34 * u * a);
    }
    this.combo.visible = showScore && this.comboShown >= 2;
    if (this.combo.visible) {
      this.comboBump = Math.max(0, this.comboBump - 0.08);
      this.combo.text = `${this.comboShown} 콤보`;
      this.combo.scale.set(1 + 0.3 * this.comboBump);
      this.combo.position.set(px, py + 42 * u);
    }
  }
}

/** 흰 글자 + 굵은 검은 테두리 (팝업용) */
function outlined(size: number) {
  return {
    fontFamily: '"Comic Sans MS", "Malgun Gothic", sans-serif',
    fontSize: size,
    fontWeight: '900' as const,
    fill: PAPER,
    stroke: { color: INK, width: Math.max(4, size * 0.16), join: 'round' as const },
  };
}

function textStyle(size: number, color: number) {
  return {
    fontFamily: '"Comic Sans MS", "Malgun Gothic", sans-serif',
    fontSize: size,
    fontWeight: '900' as const,
    fill: color,
  };
}
