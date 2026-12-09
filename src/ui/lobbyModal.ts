import { Lobby, type Look } from '../net/lobby';
import { Room } from '../net/room';
import { NetError } from '../net/transport';
import type { MultiSongDef } from '../songs/multi';

/**
 * '함께 연주' 모달. 두 화면을 오간다.
 *   입장 화면 : 닉네임 → [방 만들기] 또는 방 코드 입력 후 [입장]
 *   대기방    : 방 코드, 파트 칸(눌러서 고르기/내려놓기), 참가자 목록, 방장만 [시작]
 * 모달이 열려 있는 동안엔 body 에 modal-open 이 붙어 메인 화면의 키 조작이 멈춘다.
 */
const NICK_KEY = 'nomoreviolins.nick';
const NICK_MAX = 12;
const LOOK_ICON: Record<Look, string> = { hat: '🎩', cat: '🐱', plain: '🙂', bun: '👩' };

const ERROR_TEXT: Record<NetError['kind'], string> = {
  'id-taken': '빈 방 코드를 찾지 못했어요. 다시 시도해 주세요',
  'no-peer': '그 코드의 방을 찾지 못했어요',
  timeout: '방장에게서 응답이 없어요',
  full: '방이 가득 찼어요',
  'bad-code': '방 코드는 숫자 4자리예요',
  broker: '연결 서버에 닿지 못했어요 (인터넷 확인)',
  other: '연결에 실패했어요',
};

export interface LobbyModalHooks {
  /** 모달이 열릴 때(미리듣기 끄기 등) */
  onOpen(): void;
  /** 모달이 닫힐 때 */
  onClose(): void;
  /** 방장이 [시작]을 누름 */
  onStart(lobby: Lobby): void;
  /** 방에 들어감(만들었거나 입장함) */
  onEnter(lobby: Lobby): void;
  /** 모달 쪽에서 방을 떠남(나가기·방장이 방을 닫음). main 이 직접 떠날 땐 불리지 않는다 */
  onLeave(): void;
}

export class LobbyModal {
  /** 메인 화면에 붙일 진입 버튼 */
  readonly button: HTMLButtonElement;
  private readonly root: HTMLDivElement;
  private readonly box: HTMLDivElement;
  private lobby: Lobby | null = null;
  private offs: (() => void)[] = [];
  private busy = false;
  private error = '';
  private nick = loadNick();
  private codeInput = '';
  /** 연주가 시작돼 모달을 숨겨 둔 상태: 방은 유지하고, 방장 이탈로 대기방을 닫지 않는다 */
  private inGame = false;

  constructor(
    parent: HTMLElement,
    private readonly song: MultiSongDef,
    private readonly hooks: LobbyModalHooks,
  ) {
    this.button = el('button', 'menu-cta menu-cta-multi', '👥 함께 연주') as HTMLButtonElement;
    this.button.addEventListener('click', (e) => {
      e.stopPropagation();
      this.open();
    });
    this.root = el('div', 'lobby') as HTMLDivElement;
    this.root.hidden = true;
    this.box = el('div', 'lobby-box') as HTMLDivElement;
    this.box.addEventListener('click', (e) => e.stopPropagation());
    this.root.append(this.box);
    this.root.addEventListener('click', (e) => e.stopPropagation()); // 바깥 클릭은 무시(실수로 방을 닫지 않게)
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && !this.root.hidden) this.close();
    });
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.inGame = false;
    this.error = '';
    this.busy = false;
    this.root.hidden = false;
    document.body.classList.add('modal-open');
    this.hooks.onOpen();
    this.render();
  }

  close(): void {
    const inRoom = this.lobby !== null;
    this.leave();
    this.root.hidden = true;
    document.body.classList.remove('modal-open');
    if (inRoom) this.hooks.onLeave();
    this.hooks.onClose();
  }

  /** 연주가 시작됨: 방은 그대로 두고 모달만 치운다 */
  hide(): void {
    this.inGame = true;
    this.root.hidden = true;
    document.body.classList.remove('modal-open');
  }

  /** main 이 연주를 끝내고 방을 떠날 때 */
  leaveRoom(): void {
    this.inGame = false;
    this.leave();
  }

  // ---- 방 입퇴장 ----

  private async create(): Promise<void> {
    await this.connect(() => Room.create(this.cleanNick(), { capacity: this.song.parts.length }));
  }

  private async join(): Promise<void> {
    const code = this.codeInput.trim();
    await this.connect(() => Room.join(code, this.cleanNick()));
  }

  private async connect(make: () => Promise<Room>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    saveNick(this.cleanNick());
    this.render();
    try {
      const room = await make();
      if (this.root.hidden) {
        room.leave(); // 연결 중에 모달을 닫았다
        return;
      }
      this.enterLobby(room);
    } catch (e) {
      this.error = e instanceof NetError ? ERROR_TEXT[e.kind] : ERROR_TEXT.other;
    } finally {
      this.busy = false;
      if (!this.root.hidden) this.render();
    }
  }

  private enterLobby(room: Room): void {
    const lobby = new Lobby(room, this.song);
    this.lobby = lobby;
    this.offs = [
      lobby.onChange(() => this.render()),
      lobby.onClosed(() => {
        if (this.inGame) return;
        this.leave();
        this.error = '방장이 방을 닫았어요';
        this.hooks.onLeave();
        this.render();
      }),
    ];
    this.hooks.onEnter(lobby);
  }

  private leave(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.lobby?.dispose();
    this.lobby?.room.leave();
    this.lobby = null;
  }

  private cleanNick(): string {
    return this.nick.trim().slice(0, NICK_MAX) || '연주자';
  }

  // ---- 그리기 ----

  private render(): void {
    this.box.replaceChildren(this.head(), this.lobby ? this.lobbyView(this.lobby) : this.entryView());
  }

  private head(): HTMLElement {
    const head = el('div', 'lobby-head');
    head.append(el('h2', undefined, '함께 연주'));
    const x = el('button', 'lobby-close', this.lobby ? '나가기 ✕' : '닫기 ✕');
    x.addEventListener('click', () => this.close());
    head.append(x);
    return head;
  }

  private songLine(): HTMLElement {
    return el('p', 'lobby-song', `${this.song.title} · ${this.song.parts.length}명까지`);
  }

  private entryView(): HTMLElement {
    const v = el('div', 'lobby-view');

    const nick = el('input', 'lobby-input') as HTMLInputElement;
    nick.type = 'text';
    nick.maxLength = NICK_MAX;
    nick.placeholder = '닉네임';
    nick.value = this.nick;
    nick.addEventListener('input', () => (this.nick = nick.value));
    isolateKeys(nick);

    const make = el('button', 'lobby-btn', '방 만들기') as HTMLButtonElement;
    make.disabled = this.busy;
    make.addEventListener('click', () => void this.create());

    const code = el('input', 'lobby-input lobby-code-input') as HTMLInputElement;
    code.type = 'text';
    code.inputMode = 'numeric';
    code.maxLength = 4;
    code.placeholder = '방 코드 4자리';
    code.value = this.codeInput;
    code.addEventListener('input', () => {
      code.value = code.value.replace(/\D/g, '');
      this.codeInput = code.value;
    });
    code.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') void this.join();
    });
    isolateKeys(code);
    const enter = el('button', 'lobby-btn', '입장') as HTMLButtonElement;
    enter.disabled = this.busy;
    enter.addEventListener('click', () => void this.join());

    const joinRow = el('div', 'lobby-row');
    joinRow.append(code, enter);

    v.append(
      this.songLine(),
      el('label', 'lobby-label', '닉네임'),
      nick,
      make,
      el('div', 'lobby-or', '또는 친구가 만든 방에 들어가기'),
      joinRow,
      el('p', 'lobby-msg' + (this.error ? ' err' : ''), this.busy ? '연결 중…' : this.error),
    );
    return v;
  }

  private lobbyView(lobby: Lobby): HTMLElement {
    const v = el('div', 'lobby-view');
    const members = lobby.members();

    const codeRow = el('div', 'lobby-coderow');
    codeRow.append(el('span', 'lobby-label', '방 코드'), el('b', 'lobby-code', lobby.room.code));
    const copy = el('button', 'lobby-copy', '복사');
    copy.addEventListener('click', () => {
      navigator.clipboard.writeText(lobby.room.code).then(
        () => (copy.textContent = '복사됨'),
        () => (copy.textContent = '복사 실패'),
      );
    });
    codeRow.append(copy);

    const parts = el('div', 'lobby-parts');
    this.song.parts.forEach((p, i) => {
      const ownerId = lobby.partOwners[i];
      const owner = members.find((m) => m.id === ownerId);
      const btn = el('button', 'lobby-part' + (owner?.isSelf ? ' mine' : owner ? ' taken' : '')) as HTMLButtonElement;
      btn.append(el('span', 'lobby-part-label', p.label));
      btn.append(el('span', 'lobby-part-who', owner ? `${LOOK_ICON[owner.look]} ${owner.name}` : '비어 있음 (눌러서 고르기)'));
      btn.disabled = !!owner && !owner.isSelf;
      btn.addEventListener('click', () => lobby.claim(owner?.isSelf ? null : i));
      parts.append(btn);
    });

    const list = el('div', 'lobby-members');
    for (const m of members) {
      const label = `${LOOK_ICON[m.look]} ${m.name}${m.isHost ? ' (방장)' : ''}${m.isSelf ? ' · 나' : ''}`;
      const chip = el('span', 'lobby-chip' + (m.part === null ? ' idle' : ''), label);
      chip.title = m.part === null ? '파트 미선택' : this.song.parts[m.part].label;
      list.append(chip);
    }

    const foot = el('div', 'lobby-foot');
    if (lobby.room.isHost) {
      const blocker = lobby.startBlocker();
      const start = el('button', 'lobby-btn', '▶ 시작') as HTMLButtonElement;
      start.disabled = blocker !== null;
      start.addEventListener('click', () => this.hooks.onStart(lobby));
      foot.append(start, el('p', 'lobby-msg', blocker ?? '빈 파트는 자동 연주로 채워져요'));
    } else {
      foot.append(el('p', 'lobby-msg', '방장이 시작하기를 기다리는 중…'));
    }

    v.append(
      this.songLine(),
      codeRow,
      el('div', 'lobby-label', `연주자 ${members.length} / ${this.song.parts.length}`),
      list,
      el('div', 'lobby-label', '파트'),
      parts,
      foot,
    );
    return v;
  }
}

/** 입력 중인 글자가 게임 단축키(P 등)로 새지 않게 막는다 */
function isolateKeys(input: HTMLInputElement): void {
  for (const type of ['keydown', 'keyup'] as const) {
    input.addEventListener(type, (e) => {
      if (e.code !== 'Escape') e.stopPropagation();
    });
  }
}

function loadNick(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveNick(nick: string): void {
  try {
    localStorage.setItem(NICK_KEY, nick);
  } catch {
    /* 저장소를 못 쓰면 매번 입력 */
  }
}

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
