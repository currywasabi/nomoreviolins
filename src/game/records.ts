/**
 * 곡별 내 최고 기록. 이 브라우저(localStorage)에만 저장된다 — 다른 기기·브라우저와는 공유 안 됨.
 * 저장소를 못 쓰는 환경(비공개 창 등)이면 조용히 기록 없이 동작한다.
 */
export interface BestRecord {
  score: number;
  grade: string;
  maxCombo: number;
  accuracy: number;
}

const KEY = (songId: string) => `nomoreviolins.best.${songId}`;

export function loadBest(songId: string): BestRecord | null {
  try {
    const raw = localStorage.getItem(KEY(songId));
    return raw ? (JSON.parse(raw) as BestRecord) : null;
  } catch {
    return null;
  }
}

/** 최고 점수를 넘으면 저장하고 true */
export function saveIfBest(songId: string, r: BestRecord): boolean {
  const prev = loadBest(songId);
  if (prev && prev.score >= r.score) return false;
  try {
    localStorage.setItem(KEY(songId), JSON.stringify(r));
  } catch {
    return false;
  }
  return true;
}
