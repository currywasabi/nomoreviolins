/** 우상단 디버그 표시. 줄 단위 텍스트만 다룬다. */
export class DebugHud {
  private readonly el: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    parent.appendChild(this.el);
  }

  set(lines: Record<string, string | number>): void {
    this.el.textContent = Object.entries(lines)
      .map(([k, v]) => `${k.padEnd(8)} ${v}`)
      .join('\n');
  }
}
