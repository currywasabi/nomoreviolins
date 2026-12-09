import type { SongDef } from '../music/chart';
import { AIR_ON_THE_G_STRING } from './airOnTheGString';
import { RECUERDOS_DE_LA_ALHAMBRA } from './recuerdosDeLaAlhambra';
import { CAPRICE_24 } from './caprice24';
import { CANON_SOLO } from './canon';

/** 곡 선택 버튼이 이 순서대로 돌아간다 (쉬운 곡부터) */
export const SONGS: readonly SongDef[] = [AIR_ON_THE_G_STRING, RECUERDOS_DE_LA_ALHAMBRA, CANON_SOLO, CAPRICE_24];
