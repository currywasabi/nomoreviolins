import type { ClockSync } from './clockSync';
import type { Lobby } from './lobby';
import type { Member } from './room';

/**
 * 연주 시작 절차 (정답은 방장):
 *   방장 [시작] → prepare(전원에게 준비 화면) → 각자 클릭해서 ready → 전원 ready 면 go(시작 시각) → 모두 같은 순간에 3·2·1
 *   누가 안 하고 버티면 방장이 forceStart: 미준비자는 absent 로 알리고(그 파트는 자동 연주) 그대로 go.
 *   미준비자도 go 를 받으므로, 나중에 준비하면 진행 중인 곡에 뒤늦게 합류할 수 있다.
 *
 * 시작 시각 at 은 방장 시계(ms)로 보낸다. 받는 쪽이 ClockSync 로 자기 시계로 옮긴다.
 */
type SessionMsg =
  | { t: 'game/prepare'; parts: (string | null)[] }
  | { t: 'game/ready' }
  | { t: 'game/ready-state'; ready: string[]; need: string[] }
  | { t: 'game/go'; at: number; absent: string[] };

/** go 를 보내고 곡 시간 0 이 되기까지(ms): 3·2·1 세는 시간 + 메시지가 도착할 여유 */
export const GO_LEAD_MS = 3300;
/** 옮긴 시각이 기대와 이만큼(ms) 넘게 다르면 시계 측정이 틀렸다고 보고 믿지 않는다 */
const SANITY_MS = 5000;

export interface PrepareInfo {
  parts: (string | null)[];
  /** 내가 맡은 파트(없으면 null) */
  myPart: number | null;
}

export interface ReadyInfo {
  ready: string[];
  need: string[];
}

export interface GoInfo {
  /** 곡 시간 0 이 되는 시각: 내 performance.now() 기준(ms) */
  localAt: number;
  /** 방장 시계와 맞췄는지 (못 쟀으면 false: 이 기기만 어긋날 수 있음) */
  synced: boolean;
  /** 준비하지 못한 채 시작된 사람들 (그 파트는 자동 연주) */
  absentIds: string[];
  imAbsent: boolean;
}

export class Session {
  private need = new Set<string>();
  private ready = new Set<string>();
  private went = false;
  private readonly offs: (() => void)[] = [];
  private readonly fns = {
    prepare: new Set<(i: PrepareInfo) => void>(),
    readyState: new Set<(i: ReadyInfo) => void>(),
    go: new Set<(i: GoInfo) => void>(),
  };

  constructor(
    private readonly lobby: Lobby,
    private readonly sync: ClockSync,
    private readonly now: () => number = () => performance.now(),
  ) {
    const room = lobby.room;
    this.offs.push(
      room.on('message', (from, msg) => this.onMessage(from, msg)),
      room.on('leave', (m) => {
        if (!room.isHost || this.went || this.need.size === 0) return;
        this.need.delete(m.id);
        this.ready.delete(m.id);
        this.publishReady();
        this.maybeGo();
      }),
    );
  }

  get isHost(): boolean {
    return this.lobby.room.isHost;
  }

  /** 준비 화면을 열어야 함 (방장 자신에게도 불린다) */
  onPrepare(fn: (i: PrepareInfo) => void): () => void {
    this.fns.prepare.add(fn);
    return () => this.fns.prepare.delete(fn);
  }

  /** 준비 현황이 바뀜 */
  onReadyState(fn: (i: ReadyInfo) => void): () => void {
    this.fns.readyState.add(fn);
    return () => this.fns.readyState.delete(fn);
  }

  /** 시작 시각이 정해짐 */
  onGo(fn: (i: GoInfo) => void): () => void {
    this.fns.go.add(fn);
    return () => this.fns.go.delete(fn);
  }

  /** 방장: 준비 화면을 연다. 새 입장은 막는다 */
  beginPrepare(): void {
    const room = this.lobby.room;
    if (!room.isHost || this.lobby.startBlocker() !== null) return;
    room.setJoinsOpen(false);
    this.went = false;
    this.need = new Set(this.lobby.members().map((m) => m.id));
    this.ready.clear();
    const parts = [...this.lobby.partOwners];
    room.send({ t: 'game/prepare', parts } satisfies SessionMsg);
    this.handlePrepare(parts);
  }

  /** 나는 준비됐다 (커서 잠금까지 끝남) */
  sendReady(): void {
    const room = this.lobby.room;
    if (room.isHost) this.markReady(room.self.id);
    else room.send({ t: 'game/ready' } satisfies SessionMsg, { to: room.hostId });
  }

  /** 방장: 아직 준비 안 한 사람을 두고 시작 */
  forceStart(): void {
    if (!this.isHost || this.went || this.need.size === 0) return;
    this.go([...this.need].filter((id) => !this.ready.has(id)));
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.fns.prepare.clear();
    this.fns.readyState.clear();
    this.fns.go.clear();
  }

  // ---- 방장 쪽 ----

  private markReady(id: string): void {
    if (!this.need.has(id) || this.went) return;
    this.ready.add(id);
    this.publishReady();
    this.maybeGo();
  }

  private maybeGo(): void {
    if (this.went || this.need.size === 0) return;
    if ([...this.need].every((id) => this.ready.has(id))) this.go([]);
  }

  private publishReady(): void {
    const info: ReadyInfo = { ready: [...this.ready], need: [...this.need] };
    this.lobby.room.send({ t: 'game/ready-state', ...info } satisfies SessionMsg);
    for (const fn of this.fns.readyState) fn(info);
  }

  private go(absent: string[]): void {
    this.went = true;
    const at = this.sync.hostNow() + GO_LEAD_MS; // 방장의 sync.offset 은 0
    this.lobby.room.send({ t: 'game/go', at, absent } satisfies SessionMsg);
    this.handleGo(at, absent);
  }

  // ---- 전원 ----

  private onMessage(from: Member, raw: unknown): void {
    const m = raw as SessionMsg | null;
    if (!m || typeof m !== 'object') return;
    const room = this.lobby.room;
    if (m.t === 'game/ready' && room.isHost) {
      this.markReady(from.id);
      return;
    }
    if (from.id !== room.hostId || room.isHost) return; // 나머지는 방장이 손님에게 보내는 것
    if (m.t === 'game/prepare') this.handlePrepare(m.parts);
    else if (m.t === 'game/ready-state') for (const fn of this.fns.readyState) fn({ ready: m.ready, need: m.need });
    else if (m.t === 'game/go') this.handleGo(m.at, m.absent);
  }

  private handlePrepare(parts: (string | null)[]): void {
    const i = parts.indexOf(this.lobby.room.self.id);
    for (const fn of this.fns.prepare) fn({ parts, myPart: i < 0 ? null : i });
  }

  private handleGo(hostAt: number, absentIds: string[]): void {
    const now = this.now();
    let localAt = this.sync.toLocal(hostAt);
    let synced = localAt !== null;
    if (localAt === null || Math.abs(localAt - (now + GO_LEAD_MS)) > SANITY_MS) {
      localAt = now + GO_LEAD_MS; // 시계를 못 쟀거나 값이 이상함: 이 기기만 도착 즉시 센다
      synced = false;
    }
    const imAbsent = absentIds.includes(this.lobby.room.self.id);
    for (const fn of this.fns.go) fn({ localAt, synced, absentIds, imAbsent });
  }
}
