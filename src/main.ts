import { Application, Graphics } from 'pixi.js';
import * as Tone from 'tone';
import { GameClock } from './game/clock';
import { DebugHud } from './debug/hud';
import { Overlay } from './ui/overlay';

type State = 'title' | 'playing' | 'paused';

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;

  const app = new Application();
  await app.init({ resizeTo: window, background: '#1b1712', antialias: true });
  root.appendChild(app.canvas);

  // 0단계 자리표시: 화면 좌측에 바이올린이 놓일 영역만 표시
  const placeholder = new Graphics();
  app.stage.addChild(placeholder);
  const drawPlaceholder = () => {
    const w = Math.min(260, app.screen.width * 0.3);
    placeholder
      .clear()
      .rect(40, 40, w, app.screen.height - 80)
      .stroke({ color: 0x8a6a45, width: 2, alpha: 0.6 });
  };
  drawPlaceholder();
  app.renderer.on('resize', drawPlaceholder);

  const clock = new GameClock();
  const hud = new DebugHud(document.body);
  let state: State = 'title';

  const requestLock = () => {
    // Esc 직후엔 브라우저가 잠깐 재잠금을 거부할 수 있음 → 오버레이를 다시 누르면 됨
    Promise.resolve(app.canvas.requestPointerLock()).catch(() => {});
  };

  const overlay = new Overlay(document.body, async () => {
    if (state === 'title') await Tone.start(); // 사용자 제스처 안에서 오디오 활성화
    requestLock();
  });
  overlay.show('No More Violins', '클릭해서 시작');

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === app.canvas;
    if (locked) {
      if (state === 'paused') clock.resume();
      state = 'playing';
      overlay.hide();
    } else if (state === 'playing') {
      state = 'paused';
      clock.pause();
      overlay.show('일시정지', '클릭해서 재개');
    }
  });

  app.ticker.add((ticker) => {
    hud.set({
      fps: Math.round(ticker.FPS),
      state,
      time: state === 'title' ? '-' : clock.now.toFixed(3),
      audio: Tone.getContext().state,
      lock: document.pointerLockElement === app.canvas ? 'on' : 'off',
    });
  });
}

boot();
