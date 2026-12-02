import { Container, Graphics, Text } from 'pixi.js';
import type { Layout } from './layout';
import type { Chart, ChartNote, NotePart } from '../music/chart';
import { TAP_WINDOW, type Judge, type JudgeState, type NoteRating } from '../game/judge';
import { INK, PAPER, SHADE } from './style';

/** 노트 속도 1 일 때, 화면 오른쪽 끝에서 현까지 걸리는 실제 시간(초) */
const BASE_TRAVEL = 3.2;
/** 지나간 노트 꼬리를 실제로 몇 초까지 보여 줄지 */
const TRAIL = 0.6;
/** 노트 머리 글자·동그라미 크기(u 단위). 가독성 때문에 처음보다 1.5배 */
const LABEL_FONT = 22;
const LABEL_R = 16;
const GRACE_FONT = 16;
const GRACE_R = 12;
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
 * - 활 노트: 막대. 칠해진 구간은 검게. 더블스톱은 현마다 막대 + 머리끼리 연결선
 * - 꾸밈음: 작은 동그라미("따닥")
 * - 왼손 피치카토: 동그라미 + 위에 "+" (스페이스)
 * - (활) 트레몰로 노트: 몸통 안에 지그재그(~~~)
 * - 왼손 트레몰로 노트: 번갈아 짚을 음 높이에 흐릿한 노트 + 둘을 잇는 지그재그, 글자는 ○↔E 처럼 알약 모양
 * 글자 = 누를 키, ○ = 아무 키도 안 누름(개방현).
 * 노트가 끝날 때마다 한마디가 튀어나오고, 콤보 수가 그 아래에 붙는다.
 */
export class NoteView {
  readonly root = new Container();
  private readonly g = new Graphics();
  private readonly labels = new Map<ChartNote, Text[]>();
  private readonly feedback: Text;
  private readonly score: Text;
  private readonly combo: Text;
  private readonly popups: Popup[] = [];
  private comboShown = 0;
  private comboBump = 0;
  private u = 1;
  private readonly textColor = new WeakMap<Text, number>();

  constructor(
    private readonly chart: Chart,
    keyLabel: (p: NotePart) => string,
  ) {
    this.root.addChild(this.g);
    for (const n of chart.melody) {
      const texts = n.parts.map((p) => {
        const label = n.alt ? `${keyLabel(p)}↔${keyLabel(n.alt)}` : keyLabel(p);
        const t = new Text({ text: label, style: textStyle(16, INK) });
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
  target(L: Layout, p: NotePart): { x: number; y: number } {
    const semis = p.midi - this.chart.tuning.pitches[p.string][0];
    const y = p.finger === 0 ? L.nutY - 14 * L.u : L.stopY(semis) - 2 * L.u;
    return { x: L.stringX(p.string, Math.max(y, L.nutY)), y };
  }

  /**
   * rate = 곡 배속, noteSpeed = 노트 속도(스크롤 속도).
   * 노트가 화면을 지나가는 빠르기는 실제 시간 기준이라 곡 배속과 상관없다(배속을 올리면 노트가 촘촘해짐).
   */
  update(
    L: Layout,
    now: number,
    judge: Judge,
    state: JudgeState,
    current: ChartNote | null,
    showScore: boolean,
    rate = 1,
    noteSpeed = 1,
  ): void {
    const { u } = L;
    if (u !== this.u) {
      this.u = u;
      for (const ts of this.labels.values()) for (const t of ts) t.style.fontSize = LABEL_FONT * u;
      this.feedback.style.fontSize = 24 * u;
      this.score.style.fontSize = 20 * u;
      this.combo.style = outlined(26 * u);
    }
    const g = this.g.clear();
    // 곡 시간 1초당 px: (실제 시간 기준 속도) ÷ 배속
    const pxPerSec = (((L.width - L.cx) / BASE_TRAVEL) * noteSpeed) / rate;
    const LOOK_AHEAD = (L.width - L.cx) / pxPerSec + 0.1; // 곡 시간
    const trail = TRAIL * rate;
    const h = 13 * u; // 노트 두께
    const line = 2.5 * u;

    for (const n of this.chart.melody) {
      const texts = this.labels.get(n)!;
      const end = n.time + Math.max(n.duration, n.kind === 'bow' ? 0 : TAP_WINDOW);
      if (n.time > now + LOOK_AHEAD || end < now - trail) {
        for (const t of texts) t.visible = false;
        continue;
      }
      const past = end < now;
      const fade = past ? Math.max(0, 1 - (now - end) / trail) : 1;
      const isCur = n === current;
      const targets = n.parts.map((p) => this.target(L, p));

      if (n.kind === 'bow') {
        const heads: { x: number; y: number }[] = [];
        targets.forEach((tg, i) => {
          const x0 = tg.x + (n.time - now) * pxPerSec + 1.5 * u;
          const x1 = tg.x + (n.time + n.duration - now) * pxPerSec - 1.5 * u;
          // 왼손 트레몰로: 번갈아 짚을 음 높이의 흐릿한 노트 + 둘을 잇는 지그재그
          if (n.alt) {
            const ta = this.target(L, n.alt);
            const ax0 = ta.x + (n.time - now) * pxPerSec + 1.5 * u;
            const ax1 = ta.x + (n.time + n.duration - now) * pxPerSec - 1.5 * u;
            g.roundRect(ax0, ta.y - h / 2, Math.max(2, ax1 - ax0), h, h / 2)
              .fill({ color: PAPER, alpha: fade * 0.8 })
              .stroke({ width: line * 0.8, color: INK, alpha: fade * 0.45 });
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
              g.stroke({ width: 1.8 * u, color: INK, alpha: fade * 0.6 });
            }
          }
          g.roundRect(x0, tg.y - h / 2, Math.max(2, x1 - x0), h, h / 2)
            .fill({ color: PAPER, alpha: fade })
            .stroke({ width: isCur ? line * 1.6 : line, color: INK, alpha: fade });
          // (활) 트레몰로: 지그재그
          if (n.tremolo && x1 - x0 > h) {
            const step = 7 * u;
            const amp = h * 0.24;
            g.moveTo(x0 + h / 2, tg.y);
            let k = 0;
            for (let x = x0 + h / 2 + step / 2; x < x1 - h / 2; x += step / 2, k++) {
              g.lineTo(x, tg.y + (k % 2 === 0 ? -amp : amp));
            }
            g.stroke({ width: 1.6 * u, color: INK, alpha: fade * 0.7 });
          }
          for (const [a, b] of judge.fills.get(n) ?? []) {
            const xa = Math.max(x0, tg.x + (a - now) * pxPerSec);
            const xb = Math.min(x1, tg.x + (b - now) * pxPerSec);
            if (xb > xa) g.rect(xa, tg.y - h / 2 + line, xb - xa, h - line * 2).fill({ color: INK, alpha: fade * 0.85 });
          }
          // 키 글자: 머리에 붙어 오다가, 연주 중엔 현 위에 고정
          const head = { x: Math.max(x0, tg.x) - 1 * u, y: tg.y };
          heads.push(head);
          this.drawLabelDisc(g, texts[i], head.x, head.y, LABEL_R * u, isCur ? SHADE : PAPER, INK, fade, line * 1.3, !!n.alt);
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
          const r = (n.kind === 'grace' ? GRACE_R : LABEL_R) * u;
          this.drawLabelDisc(g, texts[i], x, tg.y, r, hit ? INK : PAPER, hit ? PAPER : INK, alpha, line * 1.3);
          const fs = (n.kind === 'grace' ? GRACE_FONT : LABEL_FONT) * u;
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
      const tg = this.target(L, current.parts[current.parts.length - 1]);
      this.feedback.position.set(tg.x + 30 * u, tg.y - 34 * u);
    }

    this.score.visible = showScore;
    this.score.text = `정확도 ${(judge.accuracySoFar(now) * 100).toFixed(0)}% · 점수 ${judge.score.toLocaleString()}`;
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
    pill = false,
  ): void {
    if (pill) {
      // 글자가 길어서(예: ○↔E) 알약 모양
      const w = Math.max(2 * r, t.width + 8 * this.u);
      g.roundRect(x - w / 2, y - r, w, 2 * r, r).fill({ color: fill, alpha }).stroke({ width: line, color: INK, alpha });
    } else {
      g.circle(x, y, r).fill({ color: fill, alpha }).stroke({ width: line, color: INK, alpha });
    }
    t.visible = alpha > 0.05;
    t.alpha = alpha;
    if (this.textColor.get(t) !== textColor) {
      // fill 은 읽으면 객체로 바뀌어 비교가 안 돼서 따로 기억한다
      t.style.fill = textColor;
      this.textColor.set(t, textColor);
    }
    t.position.set(Math.round(x), Math.round(y)); // 정수 픽셀: 움직일 때 번짐 줄이기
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
