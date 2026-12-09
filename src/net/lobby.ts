import type { Member, Room } from './room';
import type { MultiSongDef } from '../songs/multi';

/**
 * 대기방 상태. 정답은 방장이 가진다: 다른 사람은 '이 파트 할래요'만 보내고,
 * 방장이 받아들일 수 있으면 반영해서 전원에게 최신 상태를 돌려준다(선착순 충돌도 여기서 정리).
 */
export interface LobbyState {
  /** 입장 순서 (방장이 맨 앞). 캐릭터 룩이 이 순서대로 정해진다 */
  order: string[];
  /** 파트별로 맡은 사람의 id (빈 파트는 null) */
  parts: (string | null)[];
}

export const LOOKS = ['hat', 'cat', 'plain', 'bun'] as const;
export type Look = (typeof LOOKS)[number];

// ---- 상태 전이 (순수 함수: 새 상태를 돌려준다) ----

export function emptyState(hostId: string, partCount: number): LobbyState {
  return { order: [hostId], parts: new Array<string | null>(partCount).fill(null) };
}

export function withMember(s: LobbyState, id: string): LobbyState {
  return s.order.includes(id) ? s : { ...s, order: [...s.order, id] };
}

export function withoutMember(s: LobbyState, id: string): LobbyState {
  return { order: s.order.filter((x) => x !== id), parts: s.parts.map((p) => (p === id ? null : p)) };
}

/** part = null 이면 내 파트를 내려놓음. 이미 남이 맡은 파트·없는 파트는 무시 */
export function withClaim(s: LobbyState, id: string, part: number | null): LobbyState {
  if (!s.order.includes(id)) return s;
  if (part === null) return { ...s, parts: s.parts.map((p) => (p === id ? null : p)) };
  if (!Number.isInteger(part) || part < 0 || part >= s.parts.length) return s;
  if (s.parts[part] !== null && s.parts[part] !== id) return s;
  // 한 사람은 한 파트만: 다른 파트를 쥐고 있었다면 옮겨 앉는다
  return { ...s, parts: s.parts.map((p, i) => (i === part ? id : p === id ? null : p)) };
}

/** 아직 파트를 못 고른 사람들 */
export function unassigned(s: LobbyState): string[] {
  return s.order.filter((id) => !s.parts.includes(id));
}

function isLobbyState(v: unknown, partCount: number): v is LobbyState {
  const s = v as LobbyState | null;
  return (
    !!s &&
    Array.isArray(s.order) &&
    s.order.every((x) => typeof x === 'string') &&
    Array.isArray(s.parts) &&
    s.parts.length === partCount &&
    s.parts.every((p) => p === null || typeof p === 'string')
  );
}

// ---- 메시지 ----

type LobbyMsg = { t: 'lobby/claim'; part: number | null } | { t: 'lobby/state'; s: LobbyState };

export interface LobbyMember {
  id: string;
  name: string;
  look: Look;
  isHost: boolean;
  isSelf: boolean;
  part: number | null;
}

export class Lobby {
  private state: LobbyState;
  private readonly offs: (() => void)[] = [];
  private readonly changeFns = new Set<() => void>();
  private readonly closedFns = new Set<() => void>();

  constructor(
    readonly room: Room,
    readonly song: MultiSongDef,
  ) {
    this.state = emptyState(room.hostId, song.parts.length);
    this.offs.push(
      room.on('join', (m) => {
        if (room.isHost) {
          this.state = withMember(this.state, m.id);
          this.broadcast();
        }
        this.emitChange();
      }),
      room.on('leave', (m) => {
        if (room.isHost) {
          this.state = withoutMember(this.state, m.id);
          this.broadcast();
        } else if (m.id === room.hostId) {
          for (const fn of this.closedFns) fn(); // 방장이 나가면 대기방은 끝
          return;
        }
        this.emitChange();
      }),
      room.on('message', (from, msg) => this.onMessage(from, msg)),
    );
  }

  /** 대기방이 바뀜(입퇴장·파트 선택) */
  onChange(fn: () => void): () => void {
    this.changeFns.add(fn);
    return () => this.changeFns.delete(fn);
  }

  /** 방장이 나가서 대기방이 닫힘 */
  onClosed(fn: () => void): () => void {
    this.closedFns.add(fn);
    return () => this.closedFns.delete(fn);
  }

  /** 입장 순서대로 (방장 먼저) */
  members(): LobbyMember[] {
    const people = new Map<string, Member>([[this.room.self.id, this.room.self]]);
    for (const m of this.room.remoteMembers) people.set(m.id, m);
    return this.state.order.map((id, i) => ({
      id,
      name: people.get(id)?.name ?? '…', // 방장이 알려 줬지만 아직 서로 인사 전인 사람
      look: LOOKS[i % LOOKS.length],
      isHost: id === this.room.hostId,
      isSelf: id === this.room.self.id,
      part: this.partOf(id),
    }));
  }

  get partOwners(): readonly (string | null)[] {
    return this.state.parts;
  }

  get myPart(): number | null {
    return this.partOf(this.room.self.id);
  }

  /** 파트 고르기(null = 내려놓기). 방장이 아니면 방장에게 부탁하고 결과 상태를 기다린다 */
  claim(part: number | null): void {
    if (this.room.isHost) {
      this.state = withClaim(this.state, this.room.self.id, part);
      this.broadcast();
      this.emitChange();
    } else {
      this.room.send({ t: 'lobby/claim', part } satisfies LobbyMsg, { to: this.room.hostId });
    }
  }

  /** 시작 못 하는 이유(없으면 null). 방장 화면용 */
  startBlocker(): string | null {
    const waiting = unassigned(this.state);
    if (waiting.length === 0) return null;
    const names = this.members()
      .filter((m) => waiting.includes(m.id))
      .map((m) => m.name);
    return `${names.join(', ')} 님이 아직 파트를 고르지 않았어요`;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.changeFns.clear();
    this.closedFns.clear();
  }

  private partOf(id: string): number | null {
    const i = this.state.parts.indexOf(id);
    return i < 0 ? null : i;
  }

  private onMessage(from: Member, raw: unknown): void {
    const msg = raw as LobbyMsg | null;
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'lobby/claim' && this.room.isHost) {
      this.state = withClaim(this.state, from.id, msg.part);
      this.broadcast();
      this.emitChange();
    } else if (msg.t === 'lobby/state' && !this.room.isHost && from.id === this.room.hostId) {
      if (isLobbyState(msg.s, this.song.parts.length)) {
        this.state = msg.s;
        this.emitChange();
      }
    }
  }

  private broadcast(): void {
    this.room.send({ t: 'lobby/state', s: this.state } satisfies LobbyMsg);
  }

  private emitChange(): void {
    for (const fn of this.changeFns) fn();
  }
}
