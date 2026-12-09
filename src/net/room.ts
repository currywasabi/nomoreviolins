import {
  NetError,
  PeerTransport,
  type Channel,
  type Transport,
  type TransportFactory,
  type TransportHandlers,
} from './transport';

/**
 * 방: 숫자 4자리 코드 하나로 모이는 최대 4명의 풀 메시(모두가 서로 직접 연결).
 *
 * 방장은 "접속 지점 + 소개"만 한다. 방 코드가 곧 방장의 중개 서버 ID 이고,
 * 새 사람이 들어오면 방장이 기존 멤버 목록을 알려 줘서 서로 직접 연결한다.
 * 이후엔 방장이 나가도 이미 연결된 사람들끼리 유지된다(새 입장만 불가).
 *
 * 연결 규칙: 두 사람 사이는 ID 문자열이 작은 쪽이 먼저 건다 (양쪽이 동시에 걸어 중복되는 걸 막음).
 */
export const MAX_PLAYERS = 4;

const ID_PREFIX = 'nmv-';
const JOIN_TIMEOUT_MS = 12000;
const CODE_RETRIES = 8;

export interface Member {
  id: string;
  name: string;
}

/** 방 내부용 메시지 (r) 와 게임이 쓰는 메시지 (a) 를 구분하는 봉투 */
type Internal =
  | { t: 'hello'; name: string }
  | { t: 'peers'; ids: string[] }
  | { t: 'joined'; id: string }
  | { t: 'full' };
type Envelope = { r: Internal } | { a: unknown };

interface Listeners {
  join: (m: Member) => void;
  leave: (m: Member) => void;
  message: (from: Member, msg: unknown, channel: Channel) => void;
}

interface JoinWaiter {
  resolve: () => void;
  reject: (e: NetError) => void;
  timer: ReturnType<typeof setTimeout>;
}

const defaultFactory: TransportFactory = (h) => new PeerTransport(h);

export class Room {
  readonly self: Member;
  private readonly others = new Map<string, Member>();
  /** 연결을 걸었거나 맺은 상대 (중복 연결 방지) */
  private readonly linked = new Set<string>();
  private readonly transport: Transport;
  private readonly listeners: { [K in keyof Listeners]: Set<Listeners[K]> } = {
    join: new Set(),
    leave: new Set(),
    message: new Set(),
  };
  private joinWaiter: JoinWaiter | null = null;
  private closed = false;
  private joinsOpen = true;

  private constructor(
    readonly code: string,
    myId: string,
    name: string,
    /** 방 정원 (방장이 정함. 입장하는 쪽은 방장의 판단을 따름) */
    readonly capacity: number,
    factory: TransportFactory,
  ) {
    this.self = { id: myId, name };
    this.transport = factory(this.handlers());
  }

  get hostId(): string {
    return idOfCode(this.code);
  }

  get isHost(): boolean {
    return this.self.id === this.hostId;
  }

  /** 나를 뺀 멤버 */
  get remoteMembers(): Member[] {
    return [...this.others.values()];
  }

  /** 방 만들기. 코드가 겹치면 다른 코드로 다시 시도한다 */
  static async create(
    name: string,
    opts: { capacity?: number; factory?: TransportFactory } = {},
  ): Promise<Room> {
    const capacity = Math.min(MAX_PLAYERS, Math.max(1, opts.capacity ?? MAX_PLAYERS));
    for (let i = 0; i < CODE_RETRIES; i++) {
      const code = randomCode();
      const room = new Room(code, idOfCode(code), name, capacity, opts.factory ?? defaultFactory);
      try {
        await room.transport.open(room.self.id);
        return room;
      } catch (e) {
        room.leave();
        if (!(e instanceof NetError && e.kind === 'id-taken')) throw e;
      }
    }
    throw new NetError('id-taken', '빈 방 코드를 찾지 못했습니다');
  }

  /** 코드로 입장. 방장이 받아 줄 때까지 기다린다 (없는 방·꽉 찬 방·시간 초과면 NetError) */
  static async join(code: string, name: string, factory: TransportFactory = defaultFactory): Promise<Room> {
    if (!/^\d{4}$/.test(code)) throw new NetError('bad-code', '방 코드는 숫자 4자리입니다');
    const room = new Room(code, 'nmv-u-' + Math.random().toString(36).slice(2, 10), name, MAX_PLAYERS, factory);
    try {
      await room.transport.open(room.self.id);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new NetError('timeout', '방장에게서 응답이 없습니다')), JOIN_TIMEOUT_MS);
        room.joinWaiter = { resolve, reject, timer };
        room.linked.add(room.hostId);
        room.transport.connect(room.hostId);
      });
    } catch (e) {
      room.leave();
      throw e;
    }
    return room;
  }

  on<K extends keyof Listeners>(event: K, fn: Listeners[K]): () => void {
    this.listeners[event].add(fn);
    return () => this.listeners[event].delete(fn);
  }

  /** 게임 메시지 보내기. to 를 생략하면 방 전원(나 제외) */
  send(msg: unknown, opts: { channel?: Channel; to?: string } = {}): void {
    const env: Envelope = { a: msg };
    const channel = opts.channel ?? 'reliable';
    const targets = opts.to ? [opts.to] : [...this.others.keys()];
    for (const id of targets) this.transport.send(id, channel, env);
  }

  /** 방장 전용: 연주가 시작되면 새 입장을 막고, 대기방으로 돌아오면 다시 연다 */
  setJoinsOpen(open: boolean): void {
    this.joinsOpen = open;
  }

  leave(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.joinWaiter) clearTimeout(this.joinWaiter.timer);
    this.joinWaiter = null;
    this.transport.destroy();
    for (const set of Object.values(this.listeners)) set.clear();
    this.others.clear();
    this.linked.clear();
  }

  // ---- 내부 ----

  private handlers(): TransportHandlers {
    return {
      linkOpen: (id) => {
        this.linked.add(id);
        this.sendInternal(id, { t: 'hello', name: this.self.name });
      },
      linkClose: (id) => this.onLinkClosed(id),
      message: (id, raw, channel) => this.onRaw(id, raw, channel),
      error: (err, id) => {
        // 방장에게 못 닿으면 입장 실패, 그 외 상대와의 메시 연결 실패는 그 상대만 포기
        if (id === this.hostId && this.joinWaiter) this.failJoin(err);
        else if (id) this.linked.delete(id);
      },
    };
  }

  private onRaw(id: string, raw: unknown, channel: Channel): void {
    const env = raw as Partial<Envelope> | null;
    if (!env || typeof env !== 'object') return;
    if ('r' in env && env.r) {
      this.onInternal(id, env.r);
    } else if ('a' in env) {
      const from = this.others.get(id);
      if (from) for (const fn of this.listeners.message) fn(from, env.a, channel);
    }
  }

  private onInternal(id: string, m: Internal): void {
    switch (m.t) {
      case 'hello': {
        if (this.others.has(id)) return;
        if (this.isHost && (!this.joinsOpen || this.others.size + 1 >= this.capacity)) {
          this.sendInternal(id, { t: 'full' });
          this.transport.close(id);
          return;
        }
        const member: Member = { id, name: String(m.name).slice(0, 12) };
        this.others.set(id, member);
        if (this.isHost) {
          // 새 사람에게 기존 멤버를 알려 주고, 기존 멤버에게 새 사람을 알린다
          const existing = [...this.others.keys()].filter((x) => x !== id);
          this.sendInternal(id, { t: 'peers', ids: existing });
          for (const x of existing) this.sendInternal(x, { t: 'joined', id });
        }
        for (const fn of this.listeners.join) fn(member);
        return;
      }
      case 'peers':
        // 방장이 받아 줬다 = 입장 성공
        if (id === this.hostId && this.joinWaiter) {
          clearTimeout(this.joinWaiter.timer);
          this.joinWaiter.resolve();
          this.joinWaiter = null;
        }
        if (id === this.hostId) for (const x of m.ids) this.meshTo(x);
        return;
      case 'joined':
        if (id === this.hostId) this.meshTo(m.id);
        return;
      case 'full':
        if (id === this.hostId) this.failJoin(new NetError('full', '방이 가득 찼습니다'));
        return;
    }
  }

  private meshTo(id: string): void {
    if (id === this.self.id || this.linked.has(id)) return;
    if (this.self.id < id) {
      this.linked.add(id);
      this.transport.connect(id);
    }
    // 큰 쪽은 상대가 걸어 오기를 기다린다
  }

  private onLinkClosed(id: string): void {
    this.linked.delete(id);
    const member = this.others.get(id);
    this.others.delete(id);
    if (id === this.hostId && this.joinWaiter) {
      this.failJoin(new NetError('no-peer', '방장과 연결이 끊겼습니다'));
    }
    if (member) for (const fn of this.listeners.leave) fn(member);
  }

  private failJoin(err: NetError): void {
    const w = this.joinWaiter;
    if (!w) return;
    clearTimeout(w.timer);
    this.joinWaiter = null;
    w.reject(err);
  }

  private sendInternal(id: string, r: Internal): void {
    const env: Envelope = { r };
    this.transport.send(id, 'reliable', env);
  }
}

function idOfCode(code: string): string {
  return ID_PREFIX + code;
}

function randomCode(): string {
  return String(Math.floor(Math.random() * 10000)).padStart(4, '0');
}
