import type { SongDef } from '../music/chart';
import { D_MAJOR_FIRST_POSITION } from '../music/pitch';

/**
 * J.S. Bach — Air, Orchestral Suite No.3 BWV 1068 (G선상의 아리아), 1~6마디(A부분) 한 번.
 *
 * 참고 악보: Mutopia Project #1534 "Air ('on the G string')" (Mike Blackstock 조판,
 * Bach-Gesellschaft 기반, 퍼블릭 도메인). 원조 D장조.
 *   - 선율 = 플루트 성부(원곡 1바이올린)
 *   - bass = 기타 아래 성부를 실음 높이로(기보 -1옥타브) = 원곡 통주저음
 *   - organ = 기타 위 성부를 실음 높이로 = 가운데 성부
 * 데모 편곡 규칙(사용자 결정)
 *   - 꾸밈음 생략, 32분음표 두 개는 16분음표 하나(뒤 음)로 합침
 *   - 끝은 둘째 끝맺음(종지)
 *   - 조성 밖 음(C♮, D♯, G♯)은 손가락을 반음 옮겨 짚음, B5는 E현 3번을 늘려 짚음
 */
export const AIR_ON_THE_G_STRING: SongDef = {
  id: 'air',
  shortTitle: 'G선상의 아리아',
  title: 'Air (G선상의 아리아)',
  composer: 'J.S. Bach · BWV 1068',
  cheer: '바흐가 무덤에서 기립박수',
  bpm: 32.4, // 54의 60% (게임용으로 느리게)
  beatsPerBar: 4,
  tuning: D_MAJOR_FIRST_POSITION,
  melody: `
    F#5:4~ |
    F#5:0.5 B5@E3:0.25 G5:0.25 E5:0.25 D5:0.25 C#5:0.25 D5:0.25 C#5:1 A4:1 |
    A5:2.25 F#5:0.25 C5:0.25 B4:0.25 E5:0.25 D#5:0.25 A5:0.25 G5:0.25 |
    G5:2.25 E5:0.25 B4:0.25 A4:0.25 D5:0.25 C#5:0.25 G5:0.25 F#5:0.25 |
    F#5:1.5 G#5:0.25 A5:0.25 D5:0.5 E5:0.25 F#5:0.5 E5:0.25 E5:0.25 D5:0.25 |
    C#5:0.25 B4:0.25 C#5:0.25 D5:0.75 C#5:0.25 B4:0.25 A4:2 |
  `,
  accompaniment: {
    bass: `
      D3:0.5 D3:0.5 C#3:0.5 C#3:0.5 B2:0.5 B2:0.5 A2:0.5 A2:0.5 |
      G2:0.5 G2:0.5 G#2:0.5 G#2:0.5 A2:0.5 A2:0.5 G2:0.5 G2:0.5 |
      F#2:0.5 F#2:0.5 E2:0.5 E3:0.5 D#3:0.5 D#3:0.5 B2:0.5 B2:0.5 |
      E3:0.5 E3:0.5 D3:0.5 D3:0.5 C#3:0.5 C#3:0.5 A2:0.5 A2:0.5 |
      D3:0.5 D3:0.5 C#3:0.5 C#3:0.5 B2:0.5 B2:0.5 G#2:0.5 E2:0.5 |
      A2:0.5 D3:0.5 E3:0.5 E2:0.5 A2:2 |
    `,
    organ: `
      A3+D4:2 B3:2 |
      B3+D3:1 E3+B3:1 E3+A3:2~ |
      E3+A3:0.5 C4:0.25 B3:0.25 C4:0.5 A4:0.25 C4:0.25 B3:0.5 r:1.5 |
      B3:0.5 E4:0.25 D4:0.25 E4:0.25 F#4:0.25 G4:0.25 E4:0.25 E3+A3:0.5 r:1.5 |
      A3:2.5 G#3:0.25 A3:0.25 B3:0.5 G#3:0.5 |
      E3+A3:0.5 F#3+A3:0.5 A3:0.5 E3+G#3:0.5 E3+A3:2 |
    `,
  },
  accompanimentGain: { bass: 1, organ: 0.8 },
};
