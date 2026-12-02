/** 좌상단 곡 선택 버튼. 누를 때마다 다음 곡으로 바뀐다(시작·일시정지·결과 화면에서). */
export class SongButton {
  private readonly el: HTMLButtonElement;
  private index = 0;

  constructor(
    parent: HTMLElement,
    private readonly titles: readonly string[],
    onChange: (index: number) => void,
  ) {
    this.el = document.createElement('button');
    this.el.className = 'song-btn';
    this.el.addEventListener('click', (e) => {
      e.stopPropagation(); // 뒤의 시작/재개 오버레이로 클릭이 넘어가지 않게
      this.index = (this.index + 1) % this.titles.length;
      this.render();
      onChange(this.index);
    });
    parent.appendChild(this.el);
    this.render();
  }

  private render(): void {
    this.el.textContent = `♪ ${this.titles[this.index]} ▸`;
  }
}
