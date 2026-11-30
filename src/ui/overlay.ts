/** 클릭으로 닫히는 전체 화면 안내(시작·일시정지 겸용). */
export class Overlay {
  readonly el: HTMLDivElement;

  constructor(parent: HTMLElement, onClick: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'overlay';
    this.el.addEventListener('click', onClick);
    parent.appendChild(this.el);
  }

  show(title: string, sub: string): void {
    this.el.replaceChildren();
    const h = document.createElement('h1');
    h.textContent = title;
    const p = document.createElement('p');
    p.textContent = sub;
    this.el.append(h, p);
    this.el.hidden = false;
  }

  hide(): void {
    this.el.hidden = true;
  }
}
