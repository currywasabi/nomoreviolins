/** 우상단 배속(곡 템포) 버튼. 누를 때마다 0.5 → 1 → 2 → 0.5 … 순서로 바뀐다. */
export const SPEEDS = [0.5, 1, 2] as const;

export class SpeedButton {
  private readonly el: HTMLButtonElement;
  private index = 1; // x1에서 시작

  constructor(parent: HTMLElement, onChange: (rate: number) => void) {
    this.el = document.createElement('button');
    this.el.className = 'speed-btn';
    this.el.addEventListener('click', (e) => {
      e.stopPropagation(); // 뒤의 시작/재개 오버레이로 클릭이 넘어가지 않게
      this.index = (this.index + 1) % SPEEDS.length;
      this.render();
      onChange(this.rate);
    });
    parent.appendChild(this.el);
    this.render();
  }

  get rate(): number {
    return SPEEDS[this.index];
  }

  private render(): void {
    this.el.textContent = `x${this.rate}`;
  }
}
