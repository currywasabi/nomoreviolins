import { Application } from 'pixi.js';
import * as Tone from 'tone';
import { GameClock } from './game/clock';
import { DebugHud } from './debug/hud';
import { Overlay } from './ui/overlay';
import { controlsGuide } from './ui/controlsGuide';
import { SpeedButton } from './ui/speedButton';
import { SongButton } from './ui/songButton';
import { KeyboardState } from './input/keyboard';
import { GRID_QAZ, type FingeringScheme } from './input/fingering';
import { Bow } from './input/bow';
import { STRINGS, midiName, pitchOf, type Fingering } from './music/pitch';
import { buildChart, partsLabel, type ChartNote } from './music/chart';
import { Judge, type JudgeFrame } from './game/judge';
import { NoteView } from './render/noteView';
import { AIR_ON_THE_G_STRING } from './songs/airOnTheGString';
import { CAPRICE_24 } from './songs/caprice24';

const SONGS = [AIR_ON_THE_G_STRING, CAPRICE_24];
import { bowTone, type BowTone } from './audio/bowTone';
import { ViolinStrings } from './audio/violinStrings';
import { SampleBank } from './audio/sampleBank';
import { InstrumentBank } from './audio/instrumentBank';
import { Mixer } from './audio/mixer';
import { Accompaniment } from './audio/accompaniment';
import { PizzPlayer } from './audio/pizzPlayer';
import { computeLayout } from './render/layout';
import { ViolinView } from './render/violinView';
import { PlayerView } from './render/playerView';
import { PAPER } from './render/style';

type State = 'title' | 'playing' | 'paused' | 'finished';

/** 곡 시작 전 준비 시간(초, 곡 시간) */
const LEAD_IN = 2.0;
/** 곡이 끝나고 결과 화면까지(초) */
const TAIL = 1.5;
/** 자동 연주 때 활 소리 */
const AUTO_TONE: BowTone = { gain: 0.9, forte: 0.55, quality: 'good' };

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;

  const app = new Application();
  await app.init({ resizeTo: window, background: PAPER, antialias: true });
  root.appendChild(app.canvas);

  // 곡: 좌상단 버튼으로 바꾼다. 주소 ?song=caprice24 로 처음 곡을 고를 수도 있다
  const songId = new URLSearchParams(location.search).get('song');
  let songIndex = Math.max(0, SONGS.findIndex((s) => s.id === songId));
  let chart = buildChart(SONGS[songIndex]);
  let tuning = chart.tuning;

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
  keys.watch([...scheme.codes, 'Space']);
  const bow = new Bow(app.canvas);
  let state: State = 'title';
  let autoplay = false;
  let usedAutoplay = false;
  let judge = new Judge(chart);
  let notes = new NoteView(chart, (p) => scheme.keyLabel(p) ?? '○');
  app.stage.addChild(notes.root);

  // 오디오는 첫 클릭(오디오 활성화) 뒤에 만든다
  let voice: ViolinStrings | null = null;
  let accomp: Accompaniment | null = null;
  let pizz: PizzPlayer | null = null;
  let mixer: Mixer | null = null;

  const requestLock = () => {
    // Esc 직후엔 브라우저가 잠깐 재잠금을 거부할 수 있음 → 오버레이를 다시 누르면 됨
    Promise.resolve(app.canvas.requestPointerLock()).catch(() => {});
  };

  type Banks = { violin: SampleBank; pizz: InstrumentBank; cello: InstrumentBank; organ: InstrumentBank };
  let banks: Banks | null = null;
  const overlay = new Overlay(document.body, async () => {
    if (!banks) return; // 샘플을 다 불러오기 전엔 시작 안 함
    if (!voice) {
      await Tone.start(); // 사용자 제스처 안에서 오디오 활성화
      mixer = new Mixer();
      voice = new ViolinStrings(mixer.ctx, banks.violin, mixer.violin);
      pizz = new PizzPlayer(mixer.ctx, banks.pizz, mixer.violin);
      accomp = makeAccompaniment();
    }
    requestLock();
  });
  const titleSub = () => `${chart.title} — ${chart.composer}${chart.credit ? ` · 악보 ${chart.credit}` : ''}`;
  let guide = controlsGuide(scheme, tuning);
  overlay.show('No More Violins', '샘플 불러오는 중…', guide);
  const ctx = Tone.getContext().rawContext;
  const base = `${import.meta.env.BASE_URL}samples/`;
  Promise.all([
    SampleBank.load(ctx, `${base}violin/`),
    InstrumentBank.load(ctx, `${base}violin-pizz/`),
    InstrumentBank.load(ctx, `${base}cello/`),
    InstrumentBank.load(ctx, `${base}organ/`),
  ])
    .then(([v, p, c, o]) => {
      banks = { violin: v, pizz: p, cello: c, organ: o };
      overlay.show('No More Violins', `${titleSub()} · 클릭해서 시작`, guide);
    })
    .catch((e) => {
      console.error(e);
      overlay.show('No More Violins', '샘플을 불러오지 못했습니다 (콘솔 확인)');
    });

  // 곡 템포 배속. 커서가 보이는 시작/일시정지 화면에서 누를 수 있다.
  new SpeedButton(document.body, (rate) => clock.setRate(rate));

  function makeAccompaniment(): Accompaniment | null {
    if (!mixer || !banks) return null;
    return new Accompaniment(
      mixer.ctx,
      chart,
      { bass: banks.cello, organ: banks.organ },
      mixer.accompaniment,
      { bass: 1, organ: 0.8 },
    );
  }

  // 곡 전환: 채보·판정·노트·반주·음 배정·안내를 새 곡으로 바꾸고, 다음 클릭에 처음부터 시작
  const songButton = new SongButton(
    document.body,
    SONGS.map((s) => s.title),
    songIndex,
    (i) => {
      songIndex = i;
      chart = buildChart(SONGS[i]);
      tuning = chart.tuning;
      judge = new Judge(chart);
      app.stage.removeChild(notes.root);
      notes.root.destroy({ children: true });
      notes = new NoteView(chart, (p) => scheme.keyLabel(p) ?? '○');
      app.stage.addChild(notes.root);
      player.setTuning(tuning);
      accomp?.stopAll();
      accomp = makeAccompaniment();
      voice?.silence();
      scheme.reset();
      guide = controlsGuide(scheme, tuning);
      state = 'title';
      overlay.show('No More Violins', `${titleSub()} · 클릭해서 시작`, guide);
    },
  );

  // P: 자동 연주(모범 연주) 켜고 끄기
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' && !e.repeat) autoplay = !autoplay;
  });

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === app.canvas;
    if (locked) {
      if (state === 'paused') {
        clock.resume();
      } else {
        clock.start(-LEAD_IN); // 새로 시작(처음 또는 다시 하기)
        judge.reset();
        usedAutoplay = autoplay;
        scheme.reset();
      }
      accomp?.seek(clock.now);
      state = 'playing';
      overlay.hide();
    } else if (state === 'playing') {
      state = 'paused';
      clock.pause();
      keys.clear();
      bow.release();
      voice?.silence();
      accomp?.stopAll();
      overlay.show('일시정지', '클릭해서 재개 · 좌상단에서 곡 바꾸기', controlsGuide(scheme, tuning, true));
    }
  });

  const finish = () => {
    state = 'finished';
    voice?.silence();
    accomp?.stopAll();
    keys.clear();
    bow.release();
    document.exitPointerLock();
    const r = judge.result();
    overlay.show(
      `${r.grade} — ${r.comment}`,
      `정확도 ${(r.accuracy * 100).toFixed(1)}% · 완벽 ${r.perfect}/${r.total}` +
        (usedAutoplay ? ' · (자동 연주 사용)' : '') +
        ' · 클릭해서 다시 하기',
    );
  };

  let error: string | null = null; // 소리·그리기 오류 (HUD 표시)
  const guard = (fn: () => void) => {
    // Pixi 티커는 예외가 한 번 나면 루프가 멈춘다 → 한 부분의 오류가 게임 전체를 멈추지 않게 막음
    try {
      fn();
    } catch (e) {
      if (!error) console.error(e);
      error = String(e);
    }
  };

  let prevSpace = false;
  let prevNow = -Infinity;
  app.ticker.add((ticker) => {
    const dt = ticker.deltaMS / 1000;
    songButton.visible = state !== 'playing';
    const now = state === 'title' ? -LEAD_IN : clock.now;
    const { note } = judge.candidates(now);
    // 지금(또는 곧) 개방현을 요구하는 노트가 있으면, 키 없이 켜거나 튕길 때 그 현의 개방음
    const hint = judge.openStringHint(now);
    if (hint !== null) scheme.setOpenString(hint);

    const spaceDown = keys.isDown('Space');
    let pluck = spaceDown && !prevSpace;
    prevSpace = spaceDown;

    let fingerings: Fingering[];
    let tone: BowTone = bowTone(false, 0);
    let bowPosition = bow.position;
    let bowContact = bow.contact;
    let judged: JudgeFrame = { state: 'idle', note: null, matched: null, plucked: null };

    if (autoplay && state === 'playing') {
      usedAutoplay = true;
      // 모범 연주: 꾸밈음 > 활 노트 > 피치카토 순으로 지금 노트를 채보대로 짚는다
      const ev =
        chart.melody.find((n) => n.kind === 'grace' && now >= n.time && now < n.time + n.duration) ??
        note ??
        chart.melody.find((n) => n.kind === 'pizz' && now >= n.time && now < n.time + Math.max(n.duration, 0.15));
      fingerings = ev ? keysFor(ev) : scheme.resolve(keys);
      pluck = chart.melody.some((n) => n.kind === 'pizz' && prevNow < n.time && n.time <= now);
      if (ev && ev.kind !== 'pizz') {
        const bowNote = note ?? ev;
        const i = chart.melody.indexOf(bowNote);
        const t = Math.min(1, Math.max(0, (now - bowNote.time) / bowNote.duration));
        bowPosition = i % 2 === 0 ? 0.15 + 0.7 * t : 0.85 - 0.7 * t;
        bowContact = true;
        tone = AUTO_TONE;
      } else {
        bowContact = false;
      }
    } else {
      fingerings = scheme.resolve(keys);
      if (state === 'playing') {
        bow.update(dt);
        tone = bowTone(bow.contact, bow.speedPx);
        bowPosition = bow.position;
        bowContact = bow.contact;
      }
    }
    prevNow = now;

    let midis = fingerings.map((f) => pitchOf(tuning, f));
    let pluckedStrings: number[] = [];
    if (state === 'playing') {
      judged = judge.update({ now, fingerings, sounding: tone.gain > 0, pluck });
      // 맞는 키면 악보의 정확한 음(반음 옮겨 짚는 음, 더블스톱의 개방현 포함)
      const sound = judged.matched;
      const soundFingerings = sound ? sound.parts : fingerings;
      const soundMidis = sound ? sound.parts.map((p) => p.midi) : midis;
      guard(() => voice?.update(soundFingerings, soundMidis, tone));
      if (pluck) {
        const pp = judged.plucked;
        const pm = pp ? pp.parts.map((p) => p.midi) : midis;
        pluckedStrings = (pp ? pp.parts : fingerings).map((f) => f.string);
        guard(() => pizz?.pluck(pm));
      }
      fingerings = soundFingerings;
      midis = soundMidis;
      guard(() => accomp?.update(now, clock.rate));
      if (now > chart.length + TAIL) finish();
    }

    guard(() =>
      player.update(layout, {
        dt,
        time: performance.now() / 1000,
        fingerings,
        midis,
        soundGain: tone.gain,
        bowPosition,
        bowContact,
        plucked: pluckedStrings,
      }),
    );
    guard(() => notes.update(layout, now, judge, judged.state, note, state !== 'title'));

    const next = chart.melody.find((n) => n.time > now);
    const label = (n: ChartNote | null | undefined) =>
      n
        ? `${n.kind === 'bow' ? '' : n.kind === 'grace' ? '꾸밈 ' : '피치 '}${partsLabel(n.parts, (f) => scheme.keyLabel(f))} (${n.parts
            .map((p) => `${STRINGS[p.string]}현 ${midiName(p.midi)}`)
            .join(' + ')})`
        : '-';
    const beat = now / (60 / chart.bpm);
    hud.set({
      fps: Math.round(ticker.FPS),
      state: autoplay ? `${state} · 자동 연주` : state,
      time: state === 'title' ? '-' : `${now.toFixed(2)}s (x${clock.rate})`,
      bar: beat < 0 ? '준비' : `${Math.floor(beat / chart.beatsPerBar) + 1}마디 ${Math.floor(beat % chart.beatsPerBar) + 1}박`,
      note: label(note),
      next: label(next),
      keys: keys.heldCodes().map((c) => c.replace('Key', '')).join(' ') || '-',
      finger: fingerings
        .map((f, i) => `${STRINGS[f.string]}${f.finger === 0 ? '○' : f.finger}→${midiName(midis[i])}`)
        .join('  '),
      bow: bowBar(bowPosition),
      vel: `${Math.round(bow.speedPx)} px/s ${bow.velocity > 0.05 ? '다운' : bow.velocity < -0.05 ? '업' : ''}`,
      contact: bowContact ? '켜는 중' : '들림',
      tone: `${tone.quality} 음량${tone.gain.toFixed(2)} 센음색${tone.forte.toFixed(2)}`,
      judge: judged.state,
      ...(error ? { error: error.slice(0, 80) } : {}),
    });
  });
}

/** 이 노트를 내려면 실제로 누를 운지: 짚는 음들(없으면 개방현 하나). 더블스톱의 개방현은 자동이라 빠짐 */
function keysFor(n: ChartNote): Fingering[] {
  const fingered = n.parts.filter((p) => p.finger > 0).map(({ string, finger }) => ({ string, finger }));
  return fingered.length > 0 ? fingered : [{ string: n.parts[0].string, finger: 0 }];
}

function bowBar(p: number, width = 20): string {
  const i = Math.round(p * width);
  return '[' + '-'.repeat(i) + '|' + '-'.repeat(width - i) + ']';
}

boot();
