/** 현 번호. 화면 좌→우 순서와 같다. */
export const STRINGS = ['G', 'D', 'A', 'E'] as const;
export type StringIndex = 0 | 1 | 2 | 3;

/** 0 = 개방현, 1~3 = 손가락 번호. 운지 방식이 바뀌면 범위를 늘린다. */
export type Finger = 0 | 1 | 2 | 3;

export interface Fingering {
  string: StringIndex;
  finger: Finger;
}

/**
 * 곡별 기본 음 배정: pitches[현][손가락] = MIDI 번호.
 * 운지 방식(키 → 현/손가락)과 분리되어 있어서 곡마다 조성에 맞게 바꿀 수 있다.
 * 조성 밖 음은 채보에서 노트마다 정확한 음을 따로 지정한다(같은 손가락을 반음 옮겨 짚음).
 */
export interface Tuning {
  name: string;
  pitches: readonly (readonly number[])[];
}

/** D장조 1포지션. G선상의 아리아 데모 기본값. */
export const D_MAJOR_FIRST_POSITION: Tuning = {
  name: 'D major · 1st position',
  pitches: [
    [55, 57, 59, 61], // G3 A3 B3 C#4
    [62, 64, 66, 67], // D4 E4 F#4 G4
    [69, 71, 73, 74], // A4 B4 C#5 D5
    [76, 78, 79, 81], // E5 F#5 G5 A5
  ],
};

/** 가단조(A natural minor) 1포지션: 2번 손가락을 낮게(C·F·C·G). 알함브라 궁전의 추억 기본값. */
export const A_MINOR_FIRST_POSITION: Tuning = {
  name: 'A minor · 1st position',
  pitches: [
    [55, 57, 59, 60], // G3 A3 B3 C4
    [62, 64, 65, 67], // D4 E4 F4 G4
    [69, 71, 72, 74], // A4 B4 C5 D5
    [76, 77, 79, 81], // E5 F5 G5 A5
  ],
};

export function pitchOf(tuning: Tuning, f: Fingering): number {
  return tuning.pitches[f.string][f.finger];
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function midiName(midi: number): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** "F#5", "Bb3", "C4" → MIDI 번호 */
export function noteToMidi(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note name: ${name}`);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1] as 'C'];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + base + acc;
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
