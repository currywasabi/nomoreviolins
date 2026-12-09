import type { BowTone } from '../audio/bowTone';
import type { PizzPlayer } from '../audio/pizzPlayer';
import type { SampleBank } from '../audio/sampleBank';
import { ViolinStrings } from '../audio/violinStrings';
import type { Chart } from '../music/chart';
import type { Fingering, StringIndex } from '../music/pitch';
import type { PlayFrame, PlayMsg } from '../net/playSync';
import type { Room } from '../net/room';
import { AutoPerformer } from './autoPerformer';

/**
 * 합주에서 "내가 아닌 파트들"의 소리를 낸다. 파트마다 현 4개(ViolinStrings)를 하나씩 두고, 소스를 갈아 끼운다.
 *   live : 그 파트를 맡은 사람의 연주 상태를 받아 다시 합성한다 (실수도 그대로)
 *   auto : 채보대로 실수 없이 자동 연주 (빈 파트 · 이탈한 사람 · 처음부터 준비 못 한 사람 · 신호가 끊긴 사람)
 * 사람 소리는 곡 시간 타임스탬프에 맞춰 DELAY 만큼 늦춰 재생한다: 네트워크가 들쭉날쭉해도 박자가 일정하다.
 */
export type PartMode = 'me' | 'live' | 'auto';

/** 현 4개짜리 소리 내는 쪽 (실제론 ViolinStrings, 테스트에선 가짜) */
export type Voice = Pick<ViolinStrings, 'update' | 'articulate' | 'silence'>;

/** 사람 소리를 늦춰 재생하는 시간(초) */
const DELAY = 0.15;
/** 연주 신호가 이만큼(ms) 안 오면 자동 연주로 넘어간다 */
const STALE_MS = 3000;
/** 자동 연주 소리 = 사람 팀원 소리의 이 비율 (사람이 더 들리게) */
const AUTO_FACTOR = 0.8;
/** 큐에 쌓이는 상태 수 상한 (이상한 입력 방어) */
const MAX_QUEUE = 256;

export interface EnsembleOptions {
  room: Room;
  /** 파트별 채보 */
  charts: readonly Chart[];
  /** 파트별로 맡은 사람의 id (빈 파트는 null) */
  owners: readonly (string | null)[];
  myPart: number;
  /** 준비 못 한 채 시작된 사람들: 신호가 오기 전까지 그 파트는 자동 연주 */
  absent: readonly string[];
  ctx: AudioContext;
  bank: SampleBank;
  /** 바이올린 출력 버스 */
  dest: AudioNode;
  pizz: Pick<PizzPlayer, 'pluck'>;
  /** 테스트용: 파트별 소리 내는 쪽을 직접 만든다 */
  makeVoice?: () => Voice;
  /** 팀원 소리 배율 (0..1) */
  teamVolume: () => number;
  /** 곡 시간 0 이 되는 내 시계의 시각(ms). 신호 끊김 판단의 기준점 */
  goAt: number;
  now?: () => number;
}

interface Slot {
  part: number;
  owner: string | null;
  strings: Voice;
  auto: AutoPerformer;
  mode: PartMode;
  queue: PlayFrame[];
  plucks: { at: number; midis: number[] }[];
  current: PlayFrame | null;
  lastSeq: number;
  lastSeen: number | null;
  articulations: number;
}

export class Ensemble {
  private readonly slots: Slot[] = [];
  private readonly left = new Set<string>();
  private readonly offs: (() => void)[] = [];
  private readonly now: () => number;

  constructor(private readonly o: EnsembleOptions) {
    this.now = o.now ?? (() => performance.now());
    o.charts.forEach((chart, part) => {
      if (part === o.myPart) return;
      this.slots.push({
        part,
        owner: o.owners[part] ?? null,
        strings: o.makeVoice ? o.makeVoice() : new ViolinStrings(o.ctx, o.bank, o.dest),
        auto: new AutoPerformer(chart),
        mode: 'auto',
        queue: [],
        plucks: [],
        current: null,
        lastSeq: -1,
        lastSeen: null,
        articulations: 0,
      });
    });
    this.offs.push(
      o.room.on('message', (from, msg) => this.onMessage(from.id, msg)),
      o.room.on('leave', (m) => this.left.add(m.id)),
    );
  }

  /** 파트별 지금 누가 소리를 내는지 (내 파트 포함은 아님) */
  modes(): { part: number; owner: string | null; mode: PartMode }[] {
    return this.slots.map((s) => ({ part: s.part, owner: s.owner, mode: s.mode }));
  }

  /** 매 프레임: songTime = 곡 시간(초) */
  update(songTime: number): void {
    const wall = this.now();
    const vol = Math.max(0, Math.min(1, this.o.teamVolume()));
    for (const s of this.slots) {
      const mode = this.decide(s, wall);
      if (mode !== s.mode) {
        s.mode = mode;
        s.strings.silence(); // 소스가 바뀌면 걸려 있던 음을 끊는다
        s.queue.length = 0;
        s.current = null;
      }
      if (mode === 'live') this.playLive(s, songTime, vol);
      else this.playAuto(s, songTime, wall / 1000, vol * AUTO_FACTOR);
    }
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    for (const s of this.slots) s.strings.silence();
  }

  // ---- 소스 고르기 ----

  private decide(s: Slot, wall: number): PartMode {
    if (s.owner === null || this.left.has(s.owner)) return 'auto';
    if (s.lastSeen === null && this.o.absent.includes(s.owner)) return 'auto'; // 아직 합류 전
    const ref = s.lastSeen ?? this.o.goAt;
    return wall - ref > STALE_MS ? 'auto' : 'live';
  }

  private playAuto(s: Slot, songTime: number, wallSec: number, vol: number): void {
    const f = s.auto.update(songTime, wallSec);
    if (f.parts.length > 0) {
      const tone: BowTone = { ...f.tone, gain: f.tone.gain * vol };
      s.strings.update(f.parts, f.parts.map((p) => p.midi), tone);
      if (f.articulate) s.strings.articulate();
    } else {
      s.strings.silence();
    }
    if (f.pluck) this.o.pizz.pluck(f.pluck, vol);
  }

  private playLive(s: Slot, songTime: number, vol: number): void {
    const due = songTime - DELAY;
    while (s.queue.length > 0 && s.queue[0].t <= due) {
      const fr = s.queue.shift()!;
      if (fr.a > s.articulations) {
        s.articulations = fr.a;
        s.strings.articulate();
      }
      s.current = fr;
    }
    while (s.plucks.length > 0 && s.plucks[0].at <= due) this.o.pizz.pluck(s.plucks.shift()!.midis, vol);

    const fr = s.current;
    if (!fr || fr.g <= 0) {
      s.strings.silence();
      return;
    }
    const fingerings: Fingering[] = [];
    const midis: number[] = [];
    fr.m.forEach((midi, string) => {
      if (midi > 0) {
        fingerings.push({ string: string as StringIndex, finger: 0 });
        midis.push(midi);
      }
    });
    if (fingerings.length === 0) {
      s.strings.silence();
      return;
    }
    s.strings.update(fingerings, midis, { gain: fr.g * vol, forte: fr.f, quality: 'good' });
  }

  // ---- 받기 ----

  private onMessage(fromId: string, raw: unknown): void {
    const m = raw as PlayMsg | null;
    if (!m || typeof m !== 'object' || (m.t !== 'play/s' && m.t !== 'play/p')) return;
    const s = this.slots.find((x) => x.owner === fromId);
    if (!s || typeof m.q !== 'number') return;
    if (m.t === 'play/s') {
      if (m.q <= s.lastSeq || !isFrame(m.fr)) return; // 순서가 뒤바뀌어 늦게 온 낡은 상태는 버린다
      s.lastSeq = m.q;
      s.lastSeen = this.now();
      s.queue.push(m.fr);
      if (s.queue.length > MAX_QUEUE) s.queue.shift();
    } else if (Array.isArray(m.midis) && m.midis.every((x) => typeof x === 'number') && typeof m.at === 'number') {
      s.lastSeen = this.now();
      s.plucks.push({ at: m.at, midis: m.midis });
      s.plucks.sort((a, b) => a.at - b.at);
    }
  }
}

function isFrame(f: unknown): f is PlayFrame {
  const x = f as PlayFrame | null;
  return (
    !!x &&
    typeof x.t === 'number' &&
    typeof x.g === 'number' &&
    typeof x.f === 'number' &&
    typeof x.a === 'number' &&
    Array.isArray(x.m) &&
    x.m.length === 4 &&
    x.m.every((v) => typeof v === 'number')
  );
}
