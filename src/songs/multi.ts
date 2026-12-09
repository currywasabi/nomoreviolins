import type { SongDef } from '../music/chart';
import { RECUERDOS_DE_LA_ALHAMBRA } from './recuerdosDeLaAlhambra';

/**
 * 함께 연주하는 곡. 파트마다 채보(SongDef)가 따로 있고, 파트 수가 곧 방 정원이다.
 * 파트들은 같은 박자·템포를 써야 한다(합주라서). 반주는 방 안에서 한 곳(방장)이 아니라 각자 자기 화면에서 낸다.
 */
export interface MultiPart {
  label: string;
  song: SongDef;
}

export interface MultiSongDef {
  id: string;
  title: string;
  composer: string;
  parts: readonly MultiPart[];
}

/** 임시: 알함브라 한 곡을 3명이 똑같은 채보로 (캐논 채보가 나오면 교체) */
export const ALHAMBRA_TRIO: MultiSongDef = {
  id: 'alhambra-trio',
  title: RECUERDOS_DE_LA_ALHAMBRA.title,
  composer: RECUERDOS_DE_LA_ALHAMBRA.composer,
  parts: [1, 2, 3].map((n) => ({ label: `바이올린 ${n}`, song: RECUERDOS_DE_LA_ALHAMBRA })),
};

/** 지금은 한 곡 고정 (곡 고르기 UI 없음) */
export const MULTI_SONG: MultiSongDef = ALHAMBRA_TRIO;
