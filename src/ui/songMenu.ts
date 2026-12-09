/**
 * 메인 페이지: 왼쪽 레코드판 곡 목록 + 오른쪽 곡 정보.
 *
 * - 곡 칸이 원판 가장자리를 따라 돈다. 오른쪽 끝(정보 쪽)에 온 칸이 선택된 곡.
 * - 휠 / 끌기 / ↑↓ 로 돌린다. 끌다 놓으면 관성으로 미끄러지다 가장 가까운 칸에 붙는다.
 * - 선택이 0.35초 멈춰 있으면 onFocus(곡) → 미리듣기.
 * - 가운데 칸 클릭 또는 Enter → onPick(곡). 다른 칸 클릭하면 그 칸으로 돈다.
 * 목록은 끝없이 이어진다(마지막 다음은 처음).
 */
export interface SongInfo {
  title: string;
  composer: string;
  stars: number;
  lengthSec: number;
  bpm: number;
  key: string;
  credit?: string;
  best: { score: number; grade: string; maxCombo: number; accuracy: number } | null;
}

/** 칸 사이 각도(도) */
const STEP = 26;
/** 이 각도 안의 칸만 그림 */
const VISIBLE = 84;
/** 끌기: 이 px 만큼 움직이면 한 칸 */
const DRAG_PX = 70;
/** 멈춰 있어야 미리듣기를 시작하는 시간(초) */
const SETTLE = 0.35;

export class SongMenu {
  readonly el: HTMLDivElement;
  private readonly disc: HTMLDivElement;
  private readonly items: HTMLButtonElement[] = [];
  private readonly info: HTMLDivElement;
  private readonly status: HTMLParagraphElement;

  /** 연속 위치(칸 단위), 목표 칸, 속도(칸/초) */
  private pos: number;
  private target: number;
  private vel = 0;
  private dragging: { startY: number; startPos: number; lastY: number; lastT: number } | null = null;
  private settledFor = 0;
  private focused = -1;
  private lastWheel = 0;
  private raf = 0;
  private lastFrame = 0;
  private visible = false;

  constructor(
    parent: HTMLElement,
    private readonly count: number,
    private readonly labels: readonly string[],
    private readonly infoOf: (i: number) => SongInfo,
    private readonly onFocus: (i: number) => void,
    /** 미리듣기 중인 곡에서 선택이 떠남 */
    private readonly onLeave: () => void,
    private readonly onPick: (i: number) => void,
    /** 첫 입력(오디오 켜기용) */
    private readonly onFirstInput: () => void,
    start = 0,
    /** 시작 버튼 옆에 붙일 부품(배속 고르기 등) */
    private readonly extra?: HTMLElement,
  ) {
    this.pos = this.target = start;
    this.el = div('menu');
    this.el.hidden = true;

    const logo = div('menu-logo');
    logo.textContent = 'No More Violins';
    const left = div('menu-left');
    this.disc = div('menu-disc');
    for (let r = 0; r < 7; r++) {
      const groove = div('menu-groove');
      groove.style.inset = `${6 + r * 5}%`;
      this.disc.append(groove);
    }
    const label = div('menu-disc-label');
    label.innerHTML = '<span>NO MORE<br>VIOLINS</span>';
    this.disc.append(label);
    left.append(this.disc);
    // 곡 칸: 보이는 범위만큼 만들어 두고 매 프레임 자리·곡을 바꿔 끼운다
    const slots = Math.ceil((VISIBLE * 2) / STEP) + 2;
    for (let s = 0; s < slots; s++) {
      const b = document.createElement('button');
      b.className = 'menu-item';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (left.classList.contains('dragging')) return; // 끌기 끝의 클릭은 무시
        const k = Number(b.dataset.k);
        if (b.dataset.k === '' || Number.isNaN(k)) return;
        if (k === Math.round(this.target) && Math.abs(this.pos - this.target) < 0.15) this.onPick(this.index(k));
        else this.target = k;
      });
      left.append(b);
      this.items.push(b);
    }

    this.info = div('menu-info');
    this.status = document.createElement('p');
    this.status.className = 'menu-status';
    this.el.append(logo, left, this.info, this.status);
    parent.append(this.el);

    // 입력
    this.el.addEventListener('wheel', (e) => {
      e.preventDefault(); // 휠은 브라우저가 '사용자 입력'으로 안 쳐서 소리 켜기(first)는 안 부름
      const now = performance.now();
      if (now - this.lastWheel < 90) return; // 트랙패드 연타 방지
      this.lastWheel = now;
      this.target = Math.round(this.target) + Math.sign(e.deltaY);
    }, { passive: false });
    this.el.addEventListener('pointerdown', () => this.first());
    left.addEventListener('pointerdown', (e) => {
      this.dragging = { startY: e.clientY, startPos: this.pos, lastY: e.clientY, lastT: performance.now() };
      this.vel = 0;
    });
    window.addEventListener('pointermove', (e) => {
      const d = this.dragging;
      if (!d) return;
      const t = performance.now();
      const dy = e.clientY - d.lastY;
      const dtm = Math.max(1, t - d.lastT) / 1000;
      this.vel = this.vel * 0.6 + (-dy / DRAG_PX / dtm) * 0.4;
      d.lastY = e.clientY;
      d.lastT = t;
      this.pos = d.startPos - (e.clientY - d.startY) / DRAG_PX;
      this.target = this.pos;
      if (Math.abs(e.clientY - d.startY) > 4) left.classList.add('dragging');
    });
    window.addEventListener('pointerup', () => {
      if (!this.dragging) return;
      this.dragging = null;
      // 관성: 놓을 때 속도만큼 더 가서 가장 가까운 칸에 붙음
      this.target = Math.round(this.pos + this.vel * 0.25);
      setTimeout(() => left.classList.remove('dragging'), 0);
    });
    window.addEventListener('keydown', (e) => {
      if (!this.visible || document.body.classList.contains('modal-open')) return;
      if (e.code === 'ArrowDown') this.target = Math.round(this.target) + 1;
      else if (e.code === 'ArrowUp') this.target = Math.round(this.target) - 1;
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') this.onPick(this.index(Math.round(this.target)));
      else return;
      e.preventDefault();
      this.first();
    });
  }

  get selected(): number {
    return this.index(Math.round(this.target));
  }

  show(i: number): void {
    // 지금 위치에서 가장 가까운, i 번 곡 칸으로
    const base = Math.round(this.target);
    const off = ((i - this.index(base)) % this.count + this.count) % this.count;
    const k = base + (off > this.count / 2 ? off - this.count : off);
    this.pos = this.target = k;
    this.focused = -1;
    this.settledFor = 0;
    this.visible = true;
    this.el.hidden = false;
    this.refreshInfo();
    this.lastFrame = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }

  hide(): void {
    this.visible = false;
    this.el.hidden = true;
    cancelAnimationFrame(this.raf);
  }

  /** 아래쪽 안내 한 줄 (불러오는 중 / 클릭하면 소리 등) */
  setStatus(text: string): void {
    this.status.textContent = text;
  }

  /** 미리듣기를 다시 시작하게(탭이 다시 보일 때 등): 멈춰 있으면 잠시 뒤 onFocus 가 다시 불린다 */
  refocus(): void {
    this.focused = -1;
    this.settledFor = 0;
  }

  /** 기록이 바뀌었을 때 등 */
  refreshInfo(): void {
    this.renderInfo(this.selected);
  }

  private first(): void {
    this.onFirstInput();
  }

  private index(k: number): number {
    return ((k % this.count) + this.count) % this.count;
  }

  private frame = (t: number) => {
    const dt = Math.min(0.05, (t - this.lastFrame) / 1000);
    this.lastFrame = t;
    if (!this.dragging) {
      this.pos += (this.target - this.pos) * (1 - Math.exp(-dt / 0.12));
      if (Math.abs(this.target - this.pos) < 0.001) this.pos = this.target;
    }

    // 원판 자체도 같이 돈다(라벨이 돌아가는 게 보이게)
    this.disc.style.transform = `translateY(-50%) rotate(${-this.pos * STEP}deg)`;

    // 곡 칸: 원판 가장자리, 오른쪽 끝(0°)이 선택 자리
    const base = Math.floor(this.pos);
    const half = Math.floor(this.items.length / 2);
    this.items.forEach((b, s) => {
      const k = base - half + s + 1;
      const deg = (k - this.pos) * STEP;
      if (Math.abs(deg) > VISIBLE) {
        b.hidden = true;
        b.dataset.k = '';
        return;
      }
      const i = this.index(k);
      b.hidden = false;
      b.dataset.k = String(k);
      if (b.textContent !== this.labels[i]) b.textContent = this.labels[i];
      const rad = (deg * Math.PI) / 180;
      const near = Math.max(0, 1 - Math.abs(deg) / STEP);
      // 원판 중심 기준 극좌표 (CSS 변수로 넘겨 레이아웃은 CSS 에서)
      b.style.setProperty('--x', Math.cos(rad).toFixed(4));
      b.style.setProperty('--y', Math.sin(rad).toFixed(4));
      b.style.setProperty('--near', near.toFixed(3));
      b.style.opacity = String(Math.max(0, 1 - Math.abs(deg) / VISIBLE) ** 0.6);
      b.classList.toggle('selected', near > 0.5);
    });

    // 선택이 멈춰 있으면 미리듣기
    const idx = this.selected;
    if (this.focusedInfo !== idx) {
      this.focusedInfo = idx;
      this.renderInfo(idx);
    }
    const still = !this.dragging && Math.abs(this.target - this.pos) < 0.02;
    this.settledFor = still ? this.settledFor + dt : 0;
    if (this.settledFor >= SETTLE && this.focused !== idx) {
      this.focused = idx;
      this.onFocus(idx);
    } else if (this.focused !== -1 && this.focused !== idx) {
      this.focused = -1;
      this.onLeave();
    }

    if (this.visible) this.raf = requestAnimationFrame(this.frame);
  };

  private focusedInfo = -1;
  /** 시작 버튼 옆에 붙는 추가 버튼들 (함께 연주 등) */
  private readonly actions: HTMLElement[] = [];

  addAction(el: HTMLElement): void {
    this.actions.push(el);
    this.focusedInfo = -1; // 정보 칸을 다시 그려 버튼을 붙인다
  }

  private renderInfo(i: number): void {
    const s = this.infoOf(i);
    const m = Math.floor(s.lengthSec / 60);
    const sec = Math.round(s.lengthSec % 60);
    const best = s.best
      ? `<b>${s.best.grade}</b> · ${s.best.score.toLocaleString()}점 · 최대 ${s.best.maxCombo}콤보 · 정확도 ${(s.best.accuracy * 100).toFixed(1)}%`
      : '기록 없음';
    this.info.innerHTML = `
      <div class="menu-composer"></div>
      <h2 class="menu-title"></h2>
      <div class="menu-stars" aria-label="난이도 ${s.stars}">${'★'.repeat(s.stars)}<span>${'★'.repeat(5 - s.stars)}</span></div>
      <dl class="menu-facts">
        <dt>길이</dt><dd>${m}:${String(sec).padStart(2, '0')}</dd>
        <dt>템포</dt><dd>♩=${Math.round(s.bpm)}</dd>
        <dt>조성</dt><dd>${s.key}</dd>
        <dt>내 최고</dt><dd class="menu-best">${best}</dd>
      </dl>
      <div class="menu-actions"><button class="menu-cta">▶ 시작 (클릭 · Enter)</button></div>
      <p class="menu-credit"></p>`;
    // 사람이 쓴 글자는 textContent 로
    this.info.querySelector('.menu-composer')!.textContent = s.composer;
    this.info.querySelector('.menu-title')!.textContent = s.title;
    this.info.querySelector('.menu-credit')!.textContent = s.credit ? `악보: ${s.credit}` : '';
    this.info.querySelector('.menu-cta')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onPick(i);
    });
    const actions = this.info.querySelector('.menu-actions')!;
    actions.append(...this.actions);
    if (this.extra) actions.append(this.extra);
  }
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}
