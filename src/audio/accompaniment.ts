import type { AccompNote, Chart } from '../music/chart';
import type { InstrumentBank } from './instrumentBank';

/** 곡 시간으로 이만큼 앞까지 미리 예약한다(초, 배속 1 기준이 아니라 실제 오디오 시간) */
const LOOKAHEAD = 0.15;
const RELEASE = 0.06;

interface Event {
  time: number;
  duration: number;
  midi: number;
  track: string;
}

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * 반주 재생기. 게임 시계(곡 시간)를 따라가며 LOOKAHEAD 만큼 앞의 음을 오디오 시간으로 예약한다.
 * 배속을 바꾸면 그 뒤에 예약되는 음부터 빨라지거나 느려진다(재생 속도 = 음정은 그대로).
 */
export class Accompaniment {
  private readonly events: Event[];
  private cursor = 0;
  private readonly active = new Set<Voice>();

  constructor(
    private readonly ctx: AudioContext,
    chart: Chart,
    private readonly banks: Record<string, InstrumentBank>,
    private readonly destination: AudioNode,
    private readonly trackGain: Record<string, number> = {},
  ) {
    this.events = Object.entries(chart.accompaniment)
      .filter(([track]) => banks[track])
      .flatMap(([track, notes]) => notes.flatMap((n: AccompNote) => n.midis.map((midi) => ({ ...n, midi, track }))))
      .sort((a, b) => a.time - b.time);
  }

  /** 곡 시간 t 이후의 음부터 다시 예약 (시작·재개 때) */
  seek(t: number): void {
    this.cursor = this.events.findIndex((e) => e.time >= t - 1e-6);
    if (this.cursor < 0) this.cursor = this.events.length;
  }

  /** 매 프레임 호출 */
  update(songNow: number, rate: number): void {
    const audioNow = this.ctx.currentTime;
    while (this.cursor < this.events.length) {
      const e = this.events[this.cursor];
      const when = audioNow + (e.time - songNow) / rate;
      if (when > audioNow + LOOKAHEAD) break;
      this.cursor++;
      if (when < audioNow - 0.05) continue; // 너무 늦은 건 건너뜀
      this.play(e, Math.max(audioNow, when), e.duration / rate);
    }
  }

  /** 일시정지·끝: 울리는 음을 짧게 끊는다 */
  stopAll(): void {
    const t = this.ctx.currentTime;
    for (const v of this.active) this.release(v, t);
    this.active.clear();
  }

  private play(e: Event, when: number, dur: number): void {
    const s = this.banks[e.track].pick(e.midi);
    const src = this.ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = 2 ** ((e.midi - s.midi) / 12);
    const gain = this.ctx.createGain();
    const level = this.trackGain[e.track] ?? 1;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.008);
    src.connect(gain).connect(this.destination);

    const voice: Voice = { src, gain };
    if (s.loopStart !== undefined && s.loopEnd !== undefined) {
      // 지속음: 음 길이만큼 울리고 끊음
      src.loop = true;
      src.loopStart = s.loopStart;
      src.loopEnd = s.loopEnd;
      gain.gain.setValueAtTime(level, when + Math.max(0.01, dur - RELEASE));
      gain.gain.linearRampToValueAtTime(0, when + dur);
      src.start(when);
      src.stop(when + dur + 0.02);
    } else {
      // 피치카토: 자연스럽게 울리다 사라짐
      src.start(when);
    }
    this.active.add(voice);
    src.onended = () => this.active.delete(voice);
  }

  private release(v: Voice, t: number): void {
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
    v.gain.gain.linearRampToValueAtTime(0, t + RELEASE);
    try {
      v.src.stop(t + RELEASE + 0.01);
    } catch {
      // 아직 시작 전이거나 이미 멈춘 음
    }
  }
}
