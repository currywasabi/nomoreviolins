import type { Chart } from './chart';

/**
 * 난이도 별(1~5). 채보에서 자동 계산.
 *   초당 노트 수(배속 1) + 들어 있는 주법 가짓수 × 0.8
 *   (더블스톱·꾸밈음·피치카토·활 트레몰로·왼손 트레몰로)
 * 지금 곡: 아리아 ★1, 알함브라 ★2, 캐논(1st) ★2, 카프리스 24번 ★5
 */
export function difficultyStars(chart: Chart): number {
  const nps = chart.melody.length / Math.max(1, chart.length);
  const techniques = [
    chart.melody.some((n) => n.parts.length > 1),
    chart.melody.some((n) => n.kind === 'grace'),
    chart.melody.some((n) => n.kind === 'pizz'),
    chart.melody.some((n) => n.tremolo),
    chart.melody.some((n) => n.alt),
  ].filter(Boolean).length;
  return Math.max(1, Math.min(5, Math.round(nps + techniques * 0.8)));
}

/** 음 배정 이름 → 조성 표시 */
export function keyName(chart: Chart): string {
  const n = chart.tuning.name;
  if (n.startsWith('D major')) return 'D장조';
  if (n.startsWith('A minor')) return '가단조';
  return n;
}
