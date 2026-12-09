import type { Member, Room } from './room';

/**
 * 방장 시계와 내 시계의 차이를 재서, 방장이 "이 시각에 시작"이라고 한 걸 내 시계로 옮길 수 있게 한다.
 *
 * 시계는 performance.now()(ms). 기기마다 0점이 달라서 값 자체는 못 비교하고 차이(offset)만 잰다.
 *   손님: ping(t0) → 방장: pong(t0, th = 방장 시계) → 손님이 t3 에 받음
 *   왕복 rtt = t3 - t0,  offset(방장 - 나) ≈ th + rtt/2 - t3   (가는 길과 오는 길이 같다고 가정)
 * 왕복이 짧을수록 가정이 맞을 확률이 높아서, 여러 번 재서 rtt 가 가장 작은 표본을 쓴다.
 */
export interface SyncSample {
  rtt: number;
  /** 방장 시계 - 내 시계 (ms) */
  offset: number;
}

/** 표본 중 왕복이 가장 짧은 것 */
export function bestSample(samples: readonly SyncSample[]): SyncSample | null {
  let best: SyncSample | null = null;
  for (const s of samples) if (!best || s.rtt < best.rtt) best = s;
  return best;
}

type SyncMsg = { t: 'sync/ping'; n: number; t0: number } | { t: 'sync/pong'; n: number; t0: number; th: number };

const BURST = 8;
const BURST_GAP_MS = 80;
const IDLE_GAP_MS = 2000;
/** 최근 이만큼의 표본 중에서 고른다 (오래된 표본은 시계가 흘러 어긋날 수 있어서) */
const WINDOW = 16;

export class ClockSync {
  private samples: SyncSample[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;
  private sent = 0;
  private off: (() => void) | null = null;

  constructor(
    private readonly room: Room,
    /** 테스트용: 시계 바꿔치기 */
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** 측정을 시작한다. 방장은 응답만 하고 잴 필요가 없다 */
  start(): void {
    this.off = this.room.on('message', (from, msg) => this.onMessage(from, msg));
    if (!this.room.isHost) this.tick();
  }

  dispose(): void {
    this.off?.();
    this.off = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** 방장 시계 - 내 시계 (ms). 아직 못 쟀으면 null. 방장은 항상 0 */
  get offset(): number | null {
    if (this.room.isHost) return 0;
    return bestSample(this.samples)?.offset ?? null;
  }

  /** 가장 좋은 표본의 왕복 시간(ms) */
  get rtt(): number | null {
    if (this.room.isHost) return 0;
    return bestSample(this.samples)?.rtt ?? null;
  }

  get ready(): boolean {
    return this.offset !== null;
  }

  /** 방장 시계로 지금 몇 ms 인지 */
  hostNow(): number {
    return this.now() + (this.offset ?? 0);
  }

  /** 방장 시계의 시각 → 내 시계의 시각. 아직 못 쟀으면 null */
  toLocal(hostMs: number): number | null {
    const o = this.offset;
    return o === null ? null : hostMs - o;
  }

  private tick(): void {
    this.room.send({ t: 'sync/ping', n: ++this.seq, t0: this.now() } satisfies SyncMsg, {
      channel: 'fast',
      to: this.room.hostId,
    });
    this.sent++;
    this.timer = setTimeout(() => this.tick(), this.sent < BURST ? BURST_GAP_MS : IDLE_GAP_MS);
  }

  private onMessage(from: Member, raw: unknown): void {
    const m = raw as SyncMsg | null;
    if (!m || typeof m !== 'object') return;
    if (m.t === 'sync/ping' && this.room.isHost) {
      this.room.send({ t: 'sync/pong', n: m.n, t0: m.t0, th: this.now() } satisfies SyncMsg, {
        channel: 'fast',
        to: from.id,
      });
    } else if (m.t === 'sync/pong' && !this.room.isHost && from.id === this.room.hostId) {
      const t3 = this.now();
      const rtt = t3 - m.t0;
      if (rtt < 0) return;
      this.samples.push({ rtt, offset: m.th + rtt / 2 - t3 });
      if (this.samples.length > WINDOW) this.samples.shift();
    }
  }
}
