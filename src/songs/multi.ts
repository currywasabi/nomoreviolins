import type { SongDef } from '../music/chart';
import { CANON_PARTS } from './canon';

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

/** 파헬벨의 캐논: 1st → 2nd → 3rd 순서로 2마디씩 늦게 들어오는 돌림노래 (파트 수 = 정원 3) */
export const PACHELBEL_CANON: MultiSongDef = {
  id: 'pachelbel-canon',
  title: 'Canon in D (파헬벨의 캐논)',
  composer: 'J. Pachelbel',
  parts: [
    { label: '1st 바이올린 · 8초 뒤 입장', song: CANON_PARTS[0] },
    { label: '2nd 바이올린 · 16초 뒤 입장', song: CANON_PARTS[1] },
    { label: '3rd 바이올린 · 24초 뒤 입장', song: CANON_PARTS[2] },
  ],
};

/** 지금은 한 곡 고정 (곡 고르기 UI 없음) */
export const MULTI_SONG: MultiSongDef = PACHELBEL_CANON;
