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
 * 곡별 음 배정: pitches[현][손가락] = MIDI 번호.
 * 운지 방식(키 → 현/손가락)과 분리되어 있어서 곡마다 조성에 맞게 바꿀 수 있다.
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
    [76, 78, 80, 81], // E5 F#5 G#5 A5
  ],
};

export function pitchOf(tuning: Tuning, f: Fingering): number {
  return tuning.pitches[f.string][f.finger];
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function midiName(midi: number): string {
  return `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
