/**
 * 좌상단 곡 전환 버튼. 누를 때마다 다음 곡으로 바뀐다.
 * 커서가 보이는 화면(시작·일시정지·결과)에서만 보인다 — 플레이 중엔 바이올린 스크롤을 가리므로 숨김.
 */
export class SongButton {
  readonly el: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    private readonly titles: readonly string[],
    private index: number,
    onChange: (index: number) => void,
  ) {
    this.el = document.createElement('button');
    this.el.className = 'song-btn';
    this.el.addEventListener('click', (e) => {
      e.stopPropagation(); // 뒤의 오버레이(시작/재개)로 클릭이 넘어가지 않게
      this.index = (this.index + 1) % this.titles.length;
      this.render();
      onChange(this.index);
    });
    parent.appendChild(this.el);
    this.render();
  }

  set visible(v: boolean) {
    this.el.hidden = !v;
  }

  private render(): void {
    this.el.textContent = `♪ ${this.titles[this.index]}  ▸`;
  }
}
