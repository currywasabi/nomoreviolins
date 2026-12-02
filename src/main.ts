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
import { FingerTremolo } from './input/fingerTremolo';
import { STRINGS, midiName, pitchOf, type Fingering } from './music/pitch';
import { buildChart, type Chart } from './music/chart';
import { Judge, type JudgeFrame } from './game/judge';
import { NoteView } from './render/noteView';
import { SONGS } from './songs';
import { bowTone, type BowTone } from './audio/bowTone';
import { ViolinStrings } from './audio/violinStrings';
import { SampleBank } from './audio/sampleBank';
import { InstrumentBank } from './audio/instrumentBank';
import { Mixer } from './audio/mixer';
import { Accompaniment } from './audio/accompaniment';
import { computeLayout } from './render/layout';
import { ViolinView } from './render/violinView';
import { PlayerView } from './render/playerView';
import { Dancers } from './render/dancers';
import { PAPER } from './render/style';

type State = 'title' | 'playing' | 'paused' | 'finished';

/** 곡 시작 전 준비 시간(초, 곡 시간) */
const LEAD_IN = 2.0;
/** 곡이 끝나고 결과 화면까지(초) */
const TAIL = 1.5;
/** 자동 연주 때 활 소리 */
const AUTO_TONE: BowTone = { gain: 0.9, forte: 0.55, quality: 'good' };
/** 자동 연주 트레몰로: 초당 활 바꾸기 횟수 */
const AUTO_TREMOLO_RATE = 11;
/** 자동 연주 왼손 트레몰로: 초당 운지 바꾸기 횟수 */
const AUTO_TRILL_RATE = 12;

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;

  const app = new Application();
  await app.init({ resizeTo: window, background: PAPER, antialias: true });
  root.appendChild(app.canvas);

  // 곡을 바꾸면 chart·tuning·judge·notes·accomp 를 새로 만든다(아래 setSong)
  let chart: Chart = buildChart(SONGS[0]);
  let tuning = chart.tuning;

  // 맨 뒤 춤추는 관객 → 탑뷰: 몸통·왼팔 → 바이올린 → 현·왼손·활·오른팔·머리
  const dancers = new Dancers();
  const violin = new ViolinView();
  const player = new PlayerView(tuning);
  app.stage.addChild(dancers.root, player.back, violin.g, player.front);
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
  const fingerTremolo = new FingerTremolo();
  let state: State = 'title';
  let autoplay = false;
  let usedAutoplay = false;
  let judge = new Judge(chart);
  /** 활 바꾸기 소리 표현: 마지막으로 반영한 활 바꾸기 횟수 */
  let seenBowChanges = 0;
  let autoStroke = 0;
  const keyOf = (f: Fingering) => scheme.keyLabel(f) ?? '○';
  const makeNotes = () => new NoteView(chart, (n) => (n.alt ? `${keyOf(n)}↔${keyOf(n.alt)}` : keyOf(n)));
  let notes = makeNotes();
  app.stage.addChild(notes.root);

  // 오디오는 첫 클릭(오디오 활성화) 뒤에 만든다
  let voice: ViolinStrings | null = null;
  let accomp: Accompaniment | null = null;
  let mixer: Mixer | null = null;

  const requestLock = () => {
    // Esc 직후엔 브라우저가 잠깐 재잠금을 거부할 수 있음 → 오버레이를 다시 누르면 됨
    Promise.resolve(app.canvas.requestPointerLock()).catch(() => {});
  };

  type Banks = { violin: SampleBank; cello: InstrumentBank; organ: InstrumentBank };
  let banks: Banks | null = null;
  const makeAccomp = (m: Mixer, b: Banks) =>
    new Accompaniment(m.ctx, chart, { bass: b.cello, organ: b.organ }, m.accompaniment, chart.accompanimentGain);
  const overlay = new Overlay(document.body, async () => {
    if (!banks) return; // 샘플을 다 불러오기 전엔 시작 안 함
    if (!voice) {
      await Tone.start(); // 사용자 제스처 안에서 오디오 활성화
      mixer = new Mixer();
      voice = new ViolinStrings(mixer.ctx, banks.violin, mixer.violin);
    }
    if (!accomp && mixer) accomp = makeAccomp(mixer, banks);
    requestLock();
  });
  const titleSub = () => `${chart.title} — ${chart.composer}`;
  const showTitle = () =>
    overlay.show(
      'No More Violins',
      banks ? `${titleSub()} · 클릭해서 시작` : '샘플 불러오는 중…',
      controlsGuide(scheme, tuning),
    );
  showTitle();
  const ctx = Tone.getContext().rawContext;
  const base = `${import.meta.env.BASE_URL}samples/`;
  Promise.all([
    SampleBank.load(ctx, `${base}violin/`),
    InstrumentBank.load(ctx, `${base}cello/`),
    InstrumentBank.load(ctx, `${base}organ/`),
  ])
    .then(([v, c, o]) => {
      banks = { violin: v, cello: c, organ: o };
      if (state === 'title') showTitle();
    })
    .catch((e) => {
      console.error(e);
      overlay.show('No More Violins', '샘플을 불러오지 못했습니다 (콘솔 확인)');
    });

  // 곡 템포 배속. 커서가 보이는 시작/일시정지 화면에서 누를 수 있다.
  new SpeedButton(document.body, (rate) => clock.setRate(rate));

  // 곡 선택. 커서가 보이는 시작/일시정지/결과 화면에서 누를 수 있고, 바꾸면 처음(시작 화면)으로.
  const setSong = (i: number) => {
    accomp?.stopAll();
    voice?.silence();
    chart = buildChart(SONGS[i]);
    tuning = chart.tuning;
    player.tuning = tuning;
    judge = new Judge(chart);
    app.stage.removeChild(notes.root);
    notes.root.destroy({ children: true });
    notes = makeNotes();
    app.stage.addChild(notes.root);
    accomp = mixer && banks ? makeAccomp(mixer, banks) : null;
    dancers.reset();
    state = 'title';
    showTitle();
  };
  const shortTitle = (t: string) => /\(([^)]+)\)/.exec(t)?.[1] ?? t;
  new SongButton(
    document.body,
    SONGS.map((s) => shortTitle(s.title)),
    setSong,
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
        fingerTremolo.reset();
        notes.clearRatings();
        dancers.reset();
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
      overlay.show('일시정지', '클릭해서 재개', controlsGuide(scheme, tuning, true));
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
      `점수 ${r.score.toLocaleString()} · 최대 콤보 ${r.maxCombo} · 정확도 ${(r.accuracy * 100).toFixed(1)}% · 완벽 ${r.perfect}/${r.total}` +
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

  app.ticker.add((ticker) => {
    const dt = ticker.deltaMS / 1000;
    const now = state === 'title' ? -LEAD_IN : clock.now;
    const { note, neighbors } = judge.candidates(now);
    // 개방현 노트(경계 근처의 다음 개방현 노트, 왼손 트레몰로의 개방현 쪽 포함)면 키 없이 켤 때 그 현의 개방음
    const open = [note, ...neighbors]
      .flatMap((n) => (n ? [n, ...(n.alt ? [n.alt] : [])] : []))
      .find((f) => f.finger === 0);
    if (open) scheme.setOpenString(open.string);

    let fingerings: Fingering[];
    let midis: number[];
    let tone: BowTone = bowTone(false, 0);
    let bowPosition = bow.position;
    let bowContact = bow.contact;
    let judged: JudgeFrame = { state: 'idle', note: null, matched: null, matchedMidi: null };
    let tremolo = false;
    let fingerTrem = false;
    let articulate = false;

    if (autoplay && state === 'playing') {
      usedAutoplay = true;
      // 모범 연주: 채보대로 짚고, 노트마다 활 방향을 바꿔 가며 켠다
      fingerings = note ? [{ string: note.string, finger: note.finger }] : scheme.resolve(keys);
      midis = note ? [note.midi] : fingerings.map((f) => pitchOf(tuning, f));
      if (note?.alt) {
        // 왼손 트레몰로: 두 운지를 빠르게 번갈아
        const flip = Math.floor((performance.now() / 1000) * AUTO_TRILL_RATE) % 2 === 1;
        if (flip) {
          fingerings = [{ string: note.alt.string, finger: note.alt.finger }];
          midis = [note.alt.midi];
        }
        fingerTrem = true;
      }
      if (note) {
        const i = chart.melody.indexOf(note);
        const t = (now - note.time) / note.duration;
        if (note.tremolo) {
          // 트레몰로: 활 가운데쯤에서 짧고 빠르게 왔다 갔다
          const phase = (performance.now() / 1000) * AUTO_TREMOLO_RATE;
          const stroke = Math.floor(phase);
          const tri = stroke % 2 === 0 ? phase - stroke : 1 - (phase - stroke);
          bowPosition = 0.4 + 0.2 * t + 0.05 * (tri - 0.5);
          if (stroke !== autoStroke) articulate = true;
          autoStroke = stroke;
          tremolo = true;
        } else {
          bowPosition = i % 2 === 0 ? 0.15 + 0.7 * t : 0.85 - 0.7 * t;
        }
        bowContact = true;
        tone = AUTO_TONE;
      } else {
        bowContact = false;
      }
      if (state === 'playing') judged = judge.update(now, fingerings, tone.gain > 0, tremolo, fingerTrem);
    } else {
      fingerings = scheme.resolve(keys);
      midis = fingerings.map((f) => pitchOf(tuning, f));
      if (state === 'playing') {
        bow.update(dt);
        tone = bowTone(bow.contact, bow.soundSpeedPx);
        bowPosition = bow.position;
        bowContact = bow.contact;
        tremolo = bow.tremolo;
        articulate = bow.changes !== seenBowChanges;
        seenBowChanges = bow.changes;
        fingerTremolo.update(fingerings);
        fingerTrem = fingerTremolo.active;
        judged = judge.update(now, fingerings, tone.gain > 0, tremolo, fingerTrem);
        // 맞는 키면 악보의 정확한 음(반음 옮겨 짚는 음, 왼손 트레몰로의 번갈아 짚는 음 포함)
        if (judged.matchedMidi !== null) midis = [judged.matchedMidi];
      }
    }

    if (state === 'playing') {
      guard(() => voice?.update(fingerings, midis, tone));
      if (articulate && tone.gain > 0) guard(() => voice?.articulate());
      for (const r of judge.takeRatings()) {
        notes.rate(r);
        if (r.broke) dancers.comboBroke();
      }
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
      }),
    );
    guard(() => notes.update(layout, now, judge, judged.state, note, state !== 'title'));
    guard(() =>
      dancers.update(layout, {
        beat: state === 'title' || now < 0 ? null : now / (60 / chart.bpm),
        time: performance.now() / 1000,
        dt: state === 'playing' ? dt : 0,
        combo: judge.combo,
        cringe: state === 'playing' && judged.state === 'wrong',
      }),
    );

    const next = chart.melody.find((n) => n.time > now);
    const label = (n: typeof note) =>
      n ? `${scheme.keyLabel(n) ?? '○'} (${STRINGS[n.string]}현 ${midiName(n.midi)})` : '-';
    const beat = now / (60 / chart.bpm);
    hud.set({
      fps: Math.round(ticker.FPS),
      state: autoplay ? `${state} · 자동 연주` : state,
      time: state === 'title' ? '-' : `${now.toFixed(2)}s (x${clock.rate})`,
      bar: beat < 0 ? '준비' : `${Math.floor(beat / chart.beatsPerBar) + 1}마디 ${Math.floor(beat % chart.beatsPerBar) + 1}박`,
      note: label(note),
      next: label(next ?? null),
      keys: keys.heldCodes().map((c) => c.replace('Key', '')).join(' ') || '-',
      finger: fingerings
        .map((f, i) => `${STRINGS[f.string]}${f.finger === 0 ? '○' : f.finger}→${midiName(midis[i])}`)
        .join('  '),
      bow: bowBar(bowPosition),
      vel: `${Math.round(bow.speedPx)} px/s ${bow.velocity > 0.05 ? '다운' : bow.velocity < -0.05 ? '업' : ''}`,
      contact: bowContact ? '켜는 중' : '들림',
      tone: `${tone.quality} 음량${tone.gain.toFixed(2)} 센음색${tone.forte.toFixed(2)}`,
      judge: `${judged.state}${tremolo ? ' · 활 트레몰로' : ''}${fingerTrem ? ' · 왼손 트레몰로' : ''} · 콤보 ${judge.combo}`,
      ...(error ? { error: error.slice(0, 80) } : {}),
    });
  });
}

function bowBar(p: number, width = 20): string {
  const i = Math.round(p * width);
  return '[' + '-'.repeat(i) + '|' + '-'.repeat(width - i) + ']';
}

boot();
