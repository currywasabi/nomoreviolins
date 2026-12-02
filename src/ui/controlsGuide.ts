import type { FingeringScheme } from '../input/fingering';
import { STRINGS, midiName, pitchOf, type Tuning } from '../music/pitch';

/**
 * 조작법 안내(시작 화면용). 키 그림은 운지 방식에서 만들기 때문에 방식이 바뀌어도 그대로 따라간다.
 * 키는 실제 키보드처럼 줄마다 조금씩 엇갈리게 놓는다.
 */
export function controlsGuide(scheme: FingeringScheme, tuning: Tuning, compact = false): HTMLElement {
  const root = el('div', 'guide');

  if (!compact) {
    const kb = el('div', 'guide-keys');
    // 줄 맨 앞: 현 이름 머리줄
    const head = el('div', 'guide-row guide-head');
    head.append(el('span', 'guide-rowlabel', ''));
    for (const s of STRINGS) head.append(el('span', 'guide-string', `${s}현`));
    kb.append(head);

    const open = el('div', 'guide-row');
    open.append(el('span', 'guide-rowlabel', '안 누름'));
    STRINGS.forEach((_, s) => open.append(keycap('○', midiName(tuning.pitches[s][0]), true)));
    kb.append(open);

    scheme.guideRows().forEach((row, i) => {
      const r = el('div', 'guide-row');
      r.append(el('span', 'guide-rowlabel', `${i + 1}번 손가락`));
      row.forEach((k, j) => {
        const cap = keycap(k.label, midiName(pitchOf(tuning, k.fingering)));
        if (j === 0) cap.style.marginLeft = `${i * 16}px`; // 실제 키보드처럼 줄마다 엇갈림
        r.append(cap);
      });
      kb.append(r);
    });
    root.append(kb);
  }

  const tips = el('ul', 'guide-tips');
  for (const [b, t] of [
    ['마우스 버튼을 누른 채 좌우로', ' = 활 켜기. 키만 눌러서는 소리가 안 납니다'],
    ['노트 글자', ' = 누를 키 · ○ = 아무 키도 누르지 말고 켜기(개방현)'],
    ['노트 속 ~~~', ' = 트레몰로: 활을 짧고 빠르게 왔다 갔다'],
    ['○↔E 같은 두 글자', ' = 왼손 트레몰로: 두 운지를 빠르게 번갈아 짚기'],
    ['+ 표시 · 작은 동그라미', ' = 스페이스로 왼손 피치카토 · 꾸밈음은 제때 따닥 짚기'],
    ['아래 줄일수록 높은 음', ' · 같은 줄(현)에선 가장 아래 키가 이깁니다'],
    ['Esc', ' 일시정지 · 배속은 시작 버튼 옆이나 일시정지 화면에서 · P 자동 연주 · H 디버그 표시'],
  ]) {
    const li = el('li');
    li.append(el('b', undefined, b), document.createTextNode(t));
    tips.append(li);
  }
  root.append(tips);
  return root;
}

function keycap(label: string, note: string, ghost = false): HTMLElement {
  const k = el('span', ghost ? 'guide-key guide-key-open' : 'guide-key');
  k.append(el('span', 'guide-keylabel', label), el('span', 'guide-keynote', note));
  return k;
}

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
