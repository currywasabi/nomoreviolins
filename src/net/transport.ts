import { Peer, type DataConnection } from 'peerjs';

/**
 * 통신 계층: "상대 한 명과의 연결" 단위로 메시지를 주고받는다. 방·멤버 개념은 room.ts 가 맡는다.
 * PeerJS 에 기대는 부분은 이 파일뿐이라, 나중에 웹소켓 서버 등으로 바꿔도 Transport 만 새로 쓰면 된다.
 *
 * 상대마다 채널이 두 개 열린다.
 *   reliable : 순서·도착 보장 (대기방 상태, 시작 신호, 결과)
 *   fast     : 순서 비보장 (연주 상태처럼 최신 값만 의미 있는 것. 낡은 패킷은 받는 쪽이 순번으로 버린다)
 */
export type Channel = 'reliable' | 'fast';

export type NetErrorKind = 'id-taken' | 'no-peer' | 'timeout' | 'full' | 'bad-code' | 'broker' | 'other';

export class NetError extends Error {
  constructor(
    readonly kind: NetErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'NetError';
  }
}

export interface TransportHandlers {
  /** 두 채널이 모두 열려 보낼 수 있게 됨 */
  linkOpen(peerId: string): void;
  /** 열려 있던(또는 열리려던) 연결이 끊김 */
  linkClose(peerId: string): void;
  message(peerId: string, msg: unknown, channel: Channel): void;
  error(err: NetError, peerId?: string): void;
}

export interface Transport {
  /** 내 ID 를 중개 서버에 등록. 이미 쓰는 ID 면 NetError('id-taken') */
  open(id: string): Promise<void>;
  connect(peerId: string): void;
  send(peerId: string, channel: Channel, msg: unknown): void;
  close(peerId: string): void;
  destroy(): void;
}

export type TransportFactory = (handlers: TransportHandlers) => Transport;

interface Pair {
  reliable: DataConnection | null;
  fast: DataConnection | null;
  opened: boolean;
}

const LABEL: Record<Channel, string> = { reliable: 'r', fast: 'f' };

export class PeerTransport implements Transport {
  private peer: Peer | null = null;
  private readonly pairs = new Map<string, Pair>();

  constructor(private readonly h: TransportHandlers) {}

  open(id: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const peer = new Peer(id);
      this.peer = peer;
      let settled = false;
      peer.on('open', () => {
        settled = true;
        resolve();
      });
      peer.on('connection', (conn) => this.attach(conn));
      peer.on('error', (err) => {
        const e = toNetError(err);
        if (!settled) {
          settled = true;
          reject(e);
        } else {
          const m = /peer (\S+)$/.exec(err.message);
          this.h.error(e, m?.[1]);
          // 연결을 걸려던 상대가 없는 경우: 짝이 열린 적 없으니 정리한다
          if (m && e.kind === 'no-peer') this.drop(m[1]);
        }
      });
      // 중개 서버와만 끊긴 경우('disconnected')는 이미 맺은 P2P 연결에 영향이 없어 무시한다
    });
  }

  connect(peerId: string): void {
    if (!this.peer || this.pairs.has(peerId)) return;
    this.pairs.set(peerId, { reliable: null, fast: null, opened: false });
    this.attach(this.peer.connect(peerId, { label: LABEL.reliable, reliable: true, serialization: 'json' }));
    this.attach(this.peer.connect(peerId, { label: LABEL.fast, reliable: false, serialization: 'json' }));
  }

  send(peerId: string, channel: Channel, msg: unknown): void {
    const pair = this.pairs.get(peerId);
    const conn = pair?.opened ? pair[channel] : null;
    if (conn?.open) conn.send(msg);
  }

  close(peerId: string): void {
    this.drop(peerId);
  }

  destroy(): void {
    for (const id of [...this.pairs.keys()]) this.drop(id);
    this.peer?.destroy();
    this.peer = null;
  }

  private attach(conn: DataConnection): void {
    const id = conn.peer;
    const channel: Channel = conn.label === LABEL.fast ? 'fast' : 'reliable';
    let pair = this.pairs.get(id);
    if (!pair) {
      pair = { reliable: null, fast: null, opened: false };
      this.pairs.set(id, pair);
    }
    pair[channel] = conn;

    const check = (): void => {
      const p = this.pairs.get(id);
      if (!p || p.opened || !p.reliable?.open || !p.fast?.open) return;
      p.opened = true;
      this.h.linkOpen(id);
    };
    conn.on('open', check);
    conn.on('data', (data) => this.h.message(id, data, channel));
    conn.on('close', () => this.drop(id));
    conn.on('error', () => this.drop(id));
    check();
  }

  private drop(id: string): void {
    const pair = this.pairs.get(id);
    if (!pair) return;
    this.pairs.delete(id);
    pair.reliable?.close();
    pair.fast?.close();
    this.h.linkClose(id);
  }
}

function toNetError(err: { type?: string; message: string }): NetError {
  switch (err.type) {
    case 'unavailable-id':
      return new NetError('id-taken', err.message);
    case 'peer-unavailable':
      return new NetError('no-peer', err.message);
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
    case 'disconnected':
      return new NetError('broker', err.message);
    default:
      return new NetError('other', err.message);
  }
}
