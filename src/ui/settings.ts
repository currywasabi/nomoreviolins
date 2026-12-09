/**
 * 배속·음량 설정 + 여러 화면에 두는 조절 부품.
 * 같은 설정을 메인 페이지·일시정지 화면·설정 창에 각각 그려도 값은 하나 — 바꾸면 모두 갱신된다.
 * 음량은 이 브라우저에 저장(못 쓰면 기본값).
 */
export const SPEEDS = [0.5, 1, 2] as const;
const VOLUME_KEY = 'nomoreviolins.volume';
const MUTE_KEY = 'nomoreviolins.muted';
const NOTE_SPEED_KEY = 'nomoreviolins.noteSpeed';
const TEAM_VOLUME_KEY = 'nomoreviolins.teamVolume';
/** 노트 속도(스크롤 속도) 고르기 */
export const NOTE_SPEEDS = [0.5, 0.75, 1, 1.5, 2, 3] as const;

export class Settings {
  rate = 1;
  /** 0..1, 1 = 기본(최대) */
  volume = 1;
  /** 음소거 (슬라이더 값은 그대로 두고 소리만 끔) */
  muted = false;
  /** 노트 속도(스크롤 속도). 곡 배속과 별개 */
  noteSpeed = 1;
  /** (합주) 다른 연주자·자동 연주 소리 크기 0..1 */
  teamVolume = 0.7;
  private readonly renders: (() => void)[] = [];

  constructor(
    private readonly onRate: (rate: number) => void,
    private readonly onVolume: (v: number) => void,
  ) {
    try {
      const v = Number(localStorage.getItem(VOLUME_KEY));
      if (localStorage.getItem(VOLUME_KEY) !== null && Number.isFinite(v)) this.volume = Math.max(0, Math.min(1, v));
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
      const tv = localStorage.getItem(TEAM_VOLUME_KEY);
      if (tv !== null && Number.isFinite(Number(tv))) this.teamVolume = Math.max(0, Math.min(1, Number(tv)));
      const ns = Number(localStorage.getItem(NOTE_SPEED_KEY));
      if ((NOTE_SPEEDS as readonly number[]).includes(ns)) this.noteSpeed = ns;
    } catch {
      // 저장소를 못 쓰면 기본값
    }
  }

  setRate(r: number): void {
    this.rate = r;
    this.onRate(r);
    this.refresh();
  }

  setNoteSpeed(v: number): void {
    this.noteSpeed = v;
    try {
      localStorage.setItem(NOTE_SPEED_KEY, String(v));
    } catch {
      // 무시
    }
    this.refresh();
  }

  /** 노트 속도 고르기: [0.5][0.75][1][1.5][2][3] */
  noteSpeedPicker(): HTMLElement {
    return this.segment('노트 속도', NOTE_SPEEDS, (v) => `${v}`, () => this.noteSpeed, (v) => this.setNoteSpeed(v));
  }

  /** 실제로 내보낼 음량 */
  get effectiveVolume(): number {
    return this.muted ? 0 : this.volume;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.volume > 0) this.muted = false; // 슬라이더를 올리면 음소거 풀림
    this.applyVolume();
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.applyVolume();
  }

  private applyVolume(): void {
    this.onVolume(this.effectiveVolume);
    try {
      localStorage.setItem(VOLUME_KEY, String(this.volume));
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // 무시
    }
    this.refresh();
  }

  /** 곡 배속 고르기: [x0.5][x1][x2] */
  speedPicker(): HTMLElement {
    return this.segment('곡 배속', SPEEDS, (v) => `x${v}`, () => this.rate, (v) => this.setRate(v));
  }

  /** 버튼 여러 개 중 하나 고르기 */
  private segment(
    label: string,
    values: readonly number[],
    text: (v: number) => string,
    get: () => number,
    set: (v: number) => void,
  ): HTMLElement {
    const wrap = el('div', 'seg');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', label);
    wrap.append(el('span', 'seg-label', label));
    const buttons = values.map((v) => {
      const b = el('button', 'seg-btn', text(v)) as HTMLButtonElement;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        set(v);
      });
      wrap.append(b);
      return { b, v };
    });
    const render = () => buttons.forEach(({ b, v }) => b.classList.toggle('on', v === get()));
    this.renders.push(render);
    render();
    return wrap;
  }

  setTeamVolume(v: number): void {
    this.teamVolume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem(TEAM_VOLUME_KEY, String(this.teamVolume));
    } catch {
      // 무시
    }
    this.refresh();
  }

  /** (합주) 팀원 소리 슬라이더: 0~100% */
  teamVolumeSlider(): HTMLElement {
    const wrap = el('label', 'vol');
    wrap.addEventListener('click', (e) => e.stopPropagation());
    const text = el('span', 'seg-label', '팀원 소리');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '5';
    const pct = el('span', 'vol-pct');
    input.addEventListener('input', () => this.setTeamVolume(Number(input.value) / 100));
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    wrap.append(text, input, pct);
    const render = () => {
      input.value = String(Math.round(this.teamVolume * 100));
      pct.textContent = `${Math.round(this.teamVolume * 100)}%`;
    };
    this.renders.push(render);
    render();
    return wrap;
  }

  /** 음량 슬라이더 + 음소거 버튼: 0~100% (100% = 기본) */
  volumeSlider(): HTMLElement {
    const wrap = el('label', 'vol');
    wrap.addEventListener('click', (e) => e.stopPropagation());
    const text = el('span', 'seg-label', '음량');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '5';
    const pct = el('span', 'vol-pct');
    const mute = el('button', 'seg-btn vol-mute') as HTMLButtonElement;
    mute.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleMute();
    });
    input.addEventListener('input', () => this.setVolume(Number(input.value) / 100));
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    wrap.append(text, input, pct, mute);
    const render = () => {
      input.value = String(Math.round(this.volume * 100));
      pct.textContent = this.muted ? '음소거' : `${Math.round(this.volume * 100)}%`;
      mute.textContent = this.muted ? '🔇 켜기' : '🔊 음소거';
      mute.classList.toggle('on', this.muted);
      input.classList.toggle('muted', this.muted);
    };
    this.renders.push(render);
    render();
    return wrap;
  }

  private refresh(): void {
    for (const r of this.renders) r();
  }
}

/** 화면 가운데 큰 3 · 2 · 1 */
export class Countdown {
  private readonly el: HTMLDivElement;
  private shown = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'countdown';
    this.el.hidden = true;
    parent.append(this.el);
  }

  /** n > 0 이면 숫자 표시, 아니면 숨김 */
  set(n: number): void {
    const text = n > 0 ? String(n) : '';
    if (text === this.shown) return;
    this.shown = text;
    this.el.hidden = !text;
    this.el.textContent = text;
    // 숫자가 바뀔 때마다 톡 튀어나오는 애니메이션
    this.el.classList.remove('pop');
    void this.el.offsetWidth;
    if (text) this.el.classList.add('pop');
  }
}

/** 우상단 설정·도움말 버튼 + 창. 창 내용은 열 때마다 새로 만든다(지금 곡의 키 배정 등) */
export class SettingsPanel {
  private readonly btn: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private readonly body: HTMLDivElement;

  constructor(
    parent: HTMLElement,
    private readonly content: () => Node[],
  ) {
    this.btn = el('button', 'settings-btn', '⚙ 설정 · 도움말') as HTMLButtonElement;
    this.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.open();
    });
    this.panel = el('div', 'settings') as HTMLDivElement;
    this.panel.hidden = true;
    const box = el('div', 'settings-box');
    const head = el('div', 'settings-head');
    head.append(el('h2', undefined, '설정 · 도움말'));
    const close = el('button', 'settings-close', '닫기 ✕');
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    head.append(close);
    this.body = el('div', 'settings-body') as HTMLDivElement;
    box.append(head, this.body);
    box.addEventListener('click', (e) => e.stopPropagation());
    this.panel.append(box);
    this.panel.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close(); // 바깥 누르면 닫힘
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && !this.panel.hidden) this.close();
    });
    parent.append(this.btn, this.panel);
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  /** 플레이 중엔 버튼을 숨긴다(커서가 잠겨 누를 수 없음) */
  set buttonVisible(v: boolean) {
    this.btn.hidden = !v;
  }

  open(): void {
    this.body.replaceChildren(...this.content());
    this.panel.hidden = false;
    document.body.classList.add('modal-open');
  }

  close(): void {
    this.panel.hidden = true;
    document.body.classList.remove('modal-open');
  }
}

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
