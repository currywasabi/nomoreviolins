/** 클릭으로 닫히는 전체 화면 안내(시작·일시정지·결과 겸용). */
export class Overlay {
  readonly el: HTMLDivElement;

  constructor(parent: HTMLElement, onClick: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'overlay';
    this.el.addEventListener('click', onClick);
    parent.appendChild(this.el);
  }

  /** body 를 주면 제목·부제 아래에 붙인다(조작법 안내 등) */
  show(title: string, sub: string, body?: Node): void {
    this.el.replaceChildren();
    const h = document.createElement('h1');
    h.textContent = title;
    const p = document.createElement('p');
    p.textContent = sub;
    this.el.append(h, p);
    if (body) this.el.append(body);
    this.el.hidden = false;
  }

  hide(): void {
    this.el.hidden = true;
  }
}
