/**
 * 디버그 표시(우하단). 평소엔 숨김 — H 키로 켜고 끈다. 주소에 ?debug 가 있으면 처음부터 켜짐.
 */
export class DebugHud {
  private readonly el: HTMLDivElement;
  private visible: boolean;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    parent.appendChild(this.el);
    this.visible = new URLSearchParams(location.search).has('debug');
    this.el.hidden = !this.visible;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyH' && !e.repeat) {
        this.visible = !this.visible;
        this.el.hidden = !this.visible;
      }
    });
  }

  set(lines: Record<string, string | number>): void {
    if (!this.visible) return;
    this.el.textContent = Object.entries(lines)
      .map(([k, v]) => `${k.padEnd(8)} ${v}`)
      .join('\n');
  }
}
