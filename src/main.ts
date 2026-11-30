import { Application, Graphics } from 'pixi.js';
import * as Tone from 'tone';
import { GameClock } from './game/clock';
import { DebugHud } from './debug/hud';
import { Overlay } from './ui/overlay';
import { SpeedButton } from './ui/speedButton';
import { KeyboardState } from './input/keyboard';
import { GRID_QAZ, type FingeringScheme } from './input/fingering';
import { Bow } from './input/bow';
import { D_MAJOR_FIRST_POSITION, STRINGS, midiName, pitchOf } from './music/pitch';
import { bowTone } from './audio/bowTone';
import { ViolinStrings } from './audio/violinStrings';
import { SampleBank } from './audio/sampleBank';

type State = 'title' | 'playing' | 'paused';

const PAPER = 0xffffff;
const INK = 0x111111;

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;

  const app = new Application();
  await app.init({ resizeTo: window, background: PAPER, antialias: true });
  root.appendChild(app.canvas);

  // 자리표시: 화면 좌측 바이올린 영역 (3단계에서 교체)
  const placeholder = new Graphics();
  app.stage.addChild(placeholder);
  const drawPlaceholder = () => {
    const w = Math.min(260, app.screen.width * 0.3);
    placeholder
      .clear()
      .roundRect(40, 40, w, app.screen.height - 80, 18)
      .stroke({ color: INK, width: 3 });
  };
  drawPlaceholder();
  app.renderer.on('resize', drawPlaceholder);

  const clock = new GameClock();
  const hud = new DebugHud(document.body);
  const keys = new KeyboardState();
  const scheme: FingeringScheme = GRID_QAZ;
  keys.watch(scheme.codes);
  const tuning = D_MAJOR_FIRST_POSITION;
  const bow = new Bow(app.canvas);
  let voice: ViolinStrings | null = null; // 오디오 활성화 뒤에 만든다
  let state: State = 'title';

  const requestLock = () => {
    // Esc 직후엔 브라우저가 잠깐 재잠금을 거부할 수 있음 → 오버레이를 다시 누르면 됨
    Promise.resolve(app.canvas.requestPointerLock()).catch(() => {});
  };

  let bank: SampleBank | null = null;
  const overlay = new Overlay(document.body, async () => {
    if (!bank) return; // 샘플을 다 불러오기 전엔 시작 안 함
    if (state === 'title') {
      await Tone.start(); // 사용자 제스처 안에서 오디오 활성화
      voice ??= new ViolinStrings(bank);
    }
    requestLock();
  });
  overlay.show('No More Violins', '바이올린 샘플 불러오는 중…');
  SampleBank.load(Tone.getContext().rawContext, `${import.meta.env.BASE_URL}samples/violin/`)
    .then((b) => {
      bank = b;
      overlay.show('No More Violins', '클릭해서 시작');
    })
    .catch((e) => {
      console.error(e);
      overlay.show('No More Violins', '샘플을 불러오지 못했습니다 (콘솔 확인)');
    });

  // 곡 템포 배속. 커서가 보이는 시작/일시정지 화면에서 누를 수 있다.
  new SpeedButton(document.body, (rate) => clock.setRate(rate));

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === app.canvas;
    if (locked) {
      if (state === 'paused') clock.resume();
      else clock.start();
      state = 'playing';
      overlay.hide();
    } else if (state === 'playing') {
      state = 'paused';
      clock.pause();
      keys.clear();
      bow.release();
      voice?.silence();
      overlay.show('일시정지', '클릭해서 재개');
    }
  });

  let audioError: string | null = null;
  app.ticker.add((ticker) => {
    const dt = ticker.deltaMS / 1000;
    const fingerings = scheme.resolve(keys);
    const midis = fingerings.map((f) => pitchOf(tuning, f));
    let tone = bowTone(false, 0);

    if (state === 'playing') {
      bow.update(dt);
      tone = bowTone(bow.contact, bow.speed);
      // Pixi 티커는 예외가 한 번 나면 루프가 멈춘다 → 소리 쪽 오류가 게임 전체를 멈추지 않게 막음
      try {
        voice?.update(fingerings, midis, tone);
      } catch (e) {
        if (!audioError) console.error(e);
        audioError = String(e);
      }
    }

    hud.set({
      fps: Math.round(ticker.FPS),
      state,
      time: state === 'title' ? '-' : `${clock.now.toFixed(3)} (x${clock.rate})`,
      audio: Tone.getContext().state,
      keys: keys.heldCodes().map((c) => c.replace('Key', '')).join(' ') || '-',
      finger: fingerings
        .map((f, i) => `${STRINGS[f.string]}${f.finger === 0 ? '○' : f.finger}→${midiName(midis[i])}`)
        .join('  '),
      bow: bowBar(bow.position),
      vel: `${bow.velocity >= 0 ? '+' : ''}${bow.velocity.toFixed(2)} /s ${bow.velocity > 0.05 ? '다운' : bow.velocity < -0.05 ? '업' : ''}`,
      contact: bow.contact ? '켜는 중' : '들림',
      tone: `${tone.quality} 음량${tone.gain.toFixed(2)} 긁힘${tone.scratch.toFixed(2)}`,
      end: bow.atEnd ?? '-',
      ...(audioError ? { error: audioError.slice(0, 80) } : {}),
    });
  });
}

function bowBar(p: number, width = 20): string {
  const i = Math.round(p * width);
  return '[' + '-'.repeat(i) + '|' + '-'.repeat(width - i) + ']';
}

boot();
