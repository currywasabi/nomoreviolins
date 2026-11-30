/**
 * 물리 키(KeyboardEvent.code) 기준으로 눌린 키와 누른 순서를 추적한다.
 * 한글 입력 상태에서도 위치로 인식된다.
 */
export class KeyboardState {
  /** code → 누른 순번(클수록 최근) */
  private readonly held = new Map<string, number>();
  private seq = 0;
  /** 게임이 쓰는 키. 이 키들은 브라우저 기본 동작을 막는다. */
  private watched = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (!this.watched.has(e.code)) return;
      e.preventDefault();
      if (e.repeat || this.held.has(e.code)) return;
      this.held.set(e.code, ++this.seq);
    });
    target.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
    });
    target.addEventListener('blur', () => this.clear());
  }

  watch(codes: Iterable<string>): void {
    this.watched = new Set(codes);
  }

  isDown(code: string): boolean {
    return this.held.has(code);
  }

  /** 눌린 순번. 안 눌렸으면 0. */
  order(code: string): number {
    return this.held.get(code) ?? 0;
  }

  heldCodes(): string[] {
    return [...this.held.keys()];
  }

  clear(): void {
    this.held.clear();
  }
}
