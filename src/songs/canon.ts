import type { SongDef } from '../music/chart';
import { D_MAJOR_FIRST_POSITION } from '../music/pitch';

/**
 * J. Pachelbel — Canon per 3 Violini e Basso (D장조 카논), 합주용 3파트 채보.
 *
 * 참고 악보: Mutopia Project #2047 "Canon per 3 Violini e Basso" (IMSLP 원본, Michael Fischer v. Mollard 조판,
 * CC BY 4.0). 이 악보는 공통 선율 50마디를 한 번만 적고 파트마다 들어오는 위치(1st 3마디, 2nd 5마디, 3rd 7마디)와
 * 끝맺음(5·3·1마디)만 따로 적어 두었다 → 아래도 같은 구조로 만든다: 모든 파트가 같은 변주들을 2마디씩 늦게 친다.
 *   - 4/4, ♩=60 (원곡은 약 50~60), 베이스(첼로) 8음 반복(D A B F# G D G A)이 2마디 먼저 나오고 1st → 2nd → 3rd 순으로 입장
 *   - 선율 = 공통 선율의 2마디짜리 변주(원곡 25개) 중 10개를 골라 위에서부터 난이도가 오르게 배열
 *     (모든 변주가 같은 8음 베이스 위에 올라가 있어 일부만 골라도 화성이 맞는다)
 *   - 끝맺음은 원곡 그대로: 1st 5마디, 2nd 3마디, 3rd 1마디 — 마지막 마디에서 A4·F#4·D4 + 첼로 D 로 D장조 화음에 모인다
 * 데모 편곡 규칙
 *   - 음역: 1포지션(G3~A5). 원곡에서 이를 넘는 음은 한 옥타브 내려 씀
 *       (고음 변주 13~14마디의 B5 A5 B5 C#6 → B4 A4 B4 C#5, 1st 끝맺음 4마디의 B5 A5 → B4 A4)
 *   - 마지막 화음은 4분음표 하나를 한 마디(온음표)로 늘림
 *   - 반주 = 첼로 베이스만(원곡 통주저음). 한 마디 4박, 2마디마다 같은 8음 반복
 */
const REST = 'r:4 |';

/** 원곡 공통 선율의 변주 (원곡 마디 번호는 주석). 한 줄 = 한 마디 */
const V = {
  /** 1~2: 주제 (4분음표) */
  theme: `
    F#5:1 E5:1 D5:1 C#5:1 |
    B4:1 A4:1 B4:1 C#5:1 |`,
  /** 3~4: 같은 주제를 내려가며 */
  descent: `
    D5:1 C#5:1 B4:1 A4:1 |
    G4:1 F#4:1 G4:1 E4:1 |`,
  /** 5~6: 8분음표 */
  eighths: `
    D4:0.5 F#4:0.5 A4:0.5 G4:0.5 F#4:0.5 D4:0.5 F#4:0.5 E4:0.5 |
    D4:0.5 B3:0.5 D4:0.5 A4:0.5 G4:0.5 B4:0.5 A4:0.5 G4:0.5 |`,
  /** 7~8: 8분음표 + 점8분·16분 */
  leaps: `
    F#4:0.5 D4:0.5 E4:0.5 C#5:0.5 D5:0.5 F#5:0.5 A5:0.5 A4:0.5 |
    B4:0.5 G4:0.5 A4:0.5 F#4:0.5 D4:0.5 D5:0.5 D5:0.75 C#5:0.25 |`,
  /** 11~12: 16분음표 음계 런 (이 곡의 가장 빠른 구간) */
  run: `
    D4:0.25 E4:0.25 F#4:0.25 G4:0.25 A4:0.25 E4:0.25 A4:0.25 G4:0.25 F#4:0.25 B4:0.25 A4:0.25 G4:0.25 A4:0.25 G4:0.25 F#4:0.25 E4:0.25 |
    D4:0.25 B3:0.25 B4:0.25 C#5:0.25 D5:0.25 C#5:0.25 B4:0.25 A4:0.25 G4:0.25 F#4:0.25 E4:0.25 B4:0.25 A4:0.25 B4:0.25 A4:0.25 G4:0.25 |`,
  /** 13~14: 엇박(쉼표) + 주제 */
  syncopated: `
    F#4:0.5 F#5:0.5 E5:1 r:0.5 D5:0.5 F#5:1 |
    B4:1 A4:1 B4:1 C#5:1 |`,
  /** 37~38: 서정적인 점음표 */
  lyrical: `
    A4:1.5 A4:0.5 D4:1.5 A4:0.5 |
    G4:1 A4:1 G4:0.5 D4:0.5 D4:0.75 C#4:0.25 |`,
  /** 39~40 */
  lyrical2: `
    D4:0.5 D5:0.5 C#5:1 B4:1 A4:1 |
    D4:0.75 E4:0.25 F#4:1 B4:1 E4:0.75 E4:0.25 |`,
  /** 45~46: 붙임줄 */
  tied: `
    D5:0.5 D5:1 C#5:1 B4:1 A4:0.5~ |
    A4:0.5 G4:1 F#4:0.5~ F#4:0.75 E4:0.25 E4:1 |`,
  /** 49~50: 마무리 변주 */
  closing: `
    A5:1 A4:0.75 G4:0.25 F#4:1 F#5:0.75 E5:0.25 |
    D5:1.5 D5:0.5 D5:1 C#5:1 |`,
} as const;

/** 쓰는 순서: 4분 → 8분 → 16분 런 → 엇박 → 서정 → 마무리 */
const ORDER = [V.theme, V.descent, V.eighths, V.leaps, V.run, V.syncopated, V.lyrical, V.lyrical2, V.tied, V.closing];

/** 끝맺음: 공통 선율의 마지막 음(C#5) 다음부터 */
const CODA_A = `
    D5:0.5 D4:0.5 C#4:0.5 C#5:0.5 B4:0.5 B3:0.5 A3:0.5 A4:0.5 |
    G4:0.5 G5:0.5 F#5:0.5 F#4:0.5 E4:0.5 B4:0.5 E4:0.5 E5:0.5 |`;
const CODA_1ST = `${CODA_A}
    F#5:0.5 F#4:0.5 E4:0.5 E5:0.5 D5:0.5 D4:0.5 C#4:0.5 C#5:0.5 |
    B4:0.5 B4:0.5 A4:0.5 A4:0.5 G4:0.75 E5:0.25 A4:0.5 A4:0.5 |
    A4:4 |`;
const CODA_2ND = `${CODA_A}
    F#4:4 |`;
const CODA_3RD = `
    D4:4 |`;

/** 첼로: 8음 베이스를 2마디마다 되풀이 (D A B F# G D G A) → 마지막 마디는 D */
const BASS_CYCLE = `
    D3:1 A2:1 B2:1 F#2:1 |
    G2:1 D2:1 G2:1 A2:1 |`;
const BASS = `${BASS_CYCLE.repeat(13)}
    D3:4 |`;

function part(n: 1 | 2 | 3, waitBars: number, coda: string): SongDef {
  return {
    id: `canon-${n}`,
    shortTitle: `캐논 ${n}st`,
    title: 'Canon in D (파헬벨의 캐논)',
    composer: 'J. Pachelbel',
    credit: 'Mutopia #2047 (IMSLP 원본, M. Fischer v. Mollard 조판, CC BY 4.0)',
    cheer: '파헬벨이 무덤에서 돌림노래 합창',
    bpm: 60,
    beatsPerBar: 4,
    tuning: D_MAJOR_FIRST_POSITION,
    melody: [...Array<string>(waitBars).fill(REST), ...ORDER, coda].join('\n'),
    accompaniment: { bass: BASS },
    accompanimentGain: { bass: 1 },
  };
}

/** 합주 3파트: 1st 는 베이스 2마디 뒤, 2nd 는 4마디 뒤, 3rd 는 6마디 뒤에 들어온다 */
export const CANON_PARTS: readonly SongDef[] = [part(1, 2, CODA_1ST), part(2, 4, CODA_2ND), part(3, 6, CODA_3RD)];

/**
 * 1인 플레이용: 1st 파트를 치고 첼로 베이스만 깔린다 (2nd·3rd 는 없음 — 둘이 들어오는 합주는 '함께 연주').
 * 채보는 합주 1st 와 똑같다.
 */
export const CANON_SOLO: SongDef = { ...CANON_PARTS[0], id: 'canon', shortTitle: '파헬벨의 캐논' };
