import type { Finger, Fingering, StringIndex } from '../music/pitch';
import type { KeyboardState } from './keyboard';

/**
 * 운지 방식. 눌린 키 → 현마다의 (현, 손가락)을 정한다.
 * 키 배치를 바꾸려면 이 인터페이스의 구현만 새로 만들어 끼우면 된다.
 */
export interface FingeringScheme {
  readonly id: string;
  /** 이 방식이 쓰는 키(KeyboardEvent.code) */
  readonly codes: readonly string[];
  /**
   * 매 프레임 호출. 지금 울릴 현들의 운지를 현 번호 순으로 돌려준다(현마다 최대 1개).
   * 아무 키도 안 눌렸으면 개방현 1개(finger 0)를 돌려준다. 빈 배열은 없다.
   */
  resolve(keys: KeyboardState): Fingering[];
  /** 눌린 키 없이 활을 켤 때 쓸 현을 바깥(채보 판정)에서 정해 줄 때 사용 */
  setOpenString(s: StringIndex): void;
  /** 이 운지를 내려면 누를 키 표시(노트·HUD용). 개방현이면 null */
  keyLabel(f: Fingering): string | null;
  /** 조작법 안내용 키 배치: 키보드 줄 순서(위→아래)대로 [키 글자, 운지] */
  guideRows(): { label: string; fingering: Fingering }[][];
  reset(): void;
}

/**
 * 격자 방식: 열 = 현(G D A E), 줄 = 손가락.
 * - 같은 열에서 여러 키 → 가장 높은 손가락
 * - 여러 열 → 열마다 동시에 울림(더블스톱, 최대 4음)
 * - 키 없음 → 마지막으로 누른 열의 개방현
 */
export class GridScheme implements FingeringScheme {
  readonly id = 'grid';
  readonly codes: readonly string[];
  private lastString: StringIndex = 0;

  /** rows[손가락-1][현] = code */
  constructor(private readonly rows: readonly (readonly string[])[]) {
    this.codes = rows.flat();
  }

  resolve(keys: KeyboardState): Fingering[] {
    const out: Fingering[] = [];
    let latestOrder = 0;
    for (let s = 0; s < 4; s++) {
      let finger = 0;
      let colOrder = 0;
      this.rows.forEach((row, i) => {
        const o = keys.order(row[s]);
        if (o > 0) {
          finger = Math.max(finger, i + 1);
          colOrder = Math.max(colOrder, o);
        }
      });
      if (colOrder === 0) continue;
      out.push({ string: s as StringIndex, finger: finger as Finger });
      if (colOrder > latestOrder) {
        latestOrder = colOrder;
        this.lastString = s as StringIndex;
      }
    }
    return out.length > 0 ? out : [{ string: this.lastString, finger: 0 }];
  }

  setOpenString(s: StringIndex): void {
    this.lastString = s;
  }

  guideRows(): { label: string; fingering: Fingering }[][] {
    return this.rows.map((row, i) =>
      row.map((code, s) => ({
        label: code.replace('Key', ''),
        fingering: { string: s as StringIndex, finger: (i + 1) as Finger },
      })),
    );
  }

  keyLabel(f: Fingering): string | null {
    if (f.finger === 0) return null;
    return this.rows[f.finger - 1]?.[f.string]?.replace('Key', '') ?? null;
  }

  reset(): void {
    this.lastString = 0;
  }
}

/**
 * 확정안: Q줄=1번, A줄=2번, Z줄=3번 / 열 = G D A E
 * 화면에서 지판 위쪽(너트)이 낮은 음이라 키보드 위쪽 줄도 낮은 음
 */
export const GRID_QAZ = new GridScheme([
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV'],
]);
