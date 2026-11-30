import { Application } from 'pixi.js';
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

import { computeLayout } from './render/layout';
import { ViolinView } from './render/violinView';
import { PlayerView } from './render/playerView';
import { PAPER } from './render/style';

type State = 'title' | 'playing' | 'paused';

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;

  const app = new Application();
  await app.init({ resizeTo: window, background: PAPER, antialias: true });
  root.appendChild(app.canvas);

  const tuning = D_MAJOR_FIRST_POSITION;

  // 탑뷰: 몸통·왼팔 → 바이올린 → 현·왼손·활·오른팔·머리
  const violin = new ViolinView();
  const player = new PlayerView(tuning);
  app.stage.addChild(player.back, violin.g, player.front);
  let layout = computeLayout(app.screen.width, app.screen.height);
  violin.draw(layout);
  app.renderer.on('resize', () => {
    layout = computeLayout(app.screen.width, app.screen.height);
    violin.draw(layout);
  });

  const clock = new GameClock();
  const hud = new DebugHud(document.body);
  const keys = new KeyboardState();
  const scheme: FingeringScheme = GRID_QAZ;
  keys.watch(scheme.codes);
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

  let audioError: string | null = null; // 소리·그리기 오류 (HUD 표시)
  app.ticker.add((ticker) => {
    const dt = ticker.deltaMS / 1000;
    const fingerings = scheme.resolve(keys);
    const midis = fingerings.map((f) => pitchOf(tuning, f));
    let tone = bowTone(false, 0);

    if (state === 'playing') {
      bow.update(dt);
      tone = bowTone(bow.contact, bow.speedPx);
      // Pixi 티커는 예외가 한 번 나면 루프가 멈춘다 → 소리 쪽 오류가 게임 전체를 멈추지 않게 막음
      try {
        voice?.update(fingerings, midis, tone);
      } catch (e) {
        if (!audioError) console.error(e);
        audioError = String(e);
      }
    }

    try {
      player.update(layout, {
        dt,
        time: performance.now() / 1000,
        fingerings,
        soundGain: tone.gain,
        bowPosition: bow.position,
        bowContact: bow.contact,
      });
    } catch (e) {
      if (!audioError) console.error(e);
      audioError = String(e);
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
      vel: `${Math.round(bow.speedPx)} px/s ${bow.velocity > 0.05 ? '다운' : bow.velocity < -0.05 ? '업' : ''}`,
      contact: bow.contact ? '켜는 중' : '들림',
      tone: `${tone.quality} 음량${tone.gain.toFixed(2)} 센음색${tone.forte.toFixed(2)}`,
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
