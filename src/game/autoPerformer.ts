import type { BowTone } from '../audio/bowTone';
import type { Chart, ChartNote, NotePart } from '../music/chart';

/**
 * 채보대로 실수 없이 연주하는 자동 연주자 (합주에서 빈 파트·이탈한 파트를 채운다).
 * 판정(Judge)이나 키 입력 없이 곡 시간만으로 "지금 어떤 현을 어떤 음으로 켜는지"를 계산한다.
 * 우선순위는 메인 화면 미리듣기와 같다: 꾸밈음 > 활 노트 > 피치카토.
 */
export const AUTO_TONE: BowTone = { gain: 0.9, forte: 0.55, quality: 'good' };
const SILENT: BowTone = { gain: 0, forte: 0, quality: 'silent' };
/** 트레몰로: 초당 활 바꾸기 횟수 */
const TREMOLO_RATE = 11;
/** 왼손 트레몰로: 초당 운지 바꾸기 횟수 */
const TRILL_RATE = 12;
/** 곡 시간이 이만큼 한꺼번에 건너뛰면(탭 백그라운드 등) 그 사이의 피치카토는 치지 않는다 */
const MAX_STEP = 0.5;

export interface AutoFrame {
  /** 지금 활로 울릴 현·음 (소리 없으면 빈 배열) */
  parts: NotePart[];
  tone: BowTone;
  /** 활 바꾸기(트레몰로의 떨림) */
  articulate: boolean;
  /** 이번 프레임에 튕길 피치카토 음 (없으면 null) */
  pluck: number[] | null;
}

export class AutoPerformer {
  private readonly graces: ChartNote[];
  private readonly bows: ChartNote[];
  private readonly pizzs: ChartNote[];
  private stroke = 0;
  private prevNow: number | null = null;

  constructor(chart: Chart) {
    this.graces = chart.melody.filter((n) => n.kind === 'grace');
    this.bows = chart.melody.filter((n) => n.kind === 'bow');
    this.pizzs = chart.melody.filter((n) => n.kind === 'pizz');
  }

  /** now = 곡 시간(초), wall = 트레몰로·트릴 박자를 세는 실제 시간(초) */
  update(now: number, wall: number): AutoFrame {
    const active = (n: ChartNote) => now >= n.time && now < n.time + n.duration;
    const ev = this.graces.find(active) ?? this.bows.find(active) ?? null;

    let parts: NotePart[] = [];
    let tone = SILENT;
    let articulate = false;
    if (ev) {
      parts = ev.parts;
      if (ev.alt && Math.floor(wall * TRILL_RATE) % 2 === 1) parts = [ev.alt];
      tone = AUTO_TONE;
      if (ev.tremolo) {
        const stroke = Math.floor(wall * TREMOLO_RATE);
        if (stroke !== this.stroke) articulate = true;
        this.stroke = stroke;
      }
    }

    // 피치카토: 지난 프레임 이후 시작 시각이 지난 노트를 한 번씩
    const from = this.prevNow === null || now - this.prevNow > MAX_STEP || now < this.prevNow ? now : this.prevNow;
    this.prevNow = now;
    const hit = this.pizzs.filter((n) => from < n.time && n.time <= now);
    const pluck = hit.length > 0 ? hit.flatMap((n) => n.parts.map((p) => p.midi)) : null;

    return { parts, tone, articulate, pluck };
  }
}
