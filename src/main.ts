import { Application } from 'pixi.js';
import * as Tone from 'tone';
import { GameClock } from './game/clock';
import { DebugHud } from './debug/hud';
import { Overlay } from './ui/overlay';
import { controlsGuide } from './ui/controlsGuide';
import { Settings, Countdown, SettingsPanel } from './ui/settings';
import { SongMenu } from './ui/songMenu';
import { LobbyModal } from './ui/lobbyModal';
import { MULTI_SONG } from './songs/multi';
import { difficultyStars, keyName } from './music/difficulty';
import { loadBest, saveIfBest } from './game/records';
import { KeyboardState } from './input/keyboard';
import { GRID_QAZ, type FingeringScheme } from './input/fingering';
import { Bow } from './input/bow';
import { FingerTremolo } from './input/fingerTremolo';
import { STRINGS, midiName, pitchOf, type Fingering } from './music/pitch';
import { buildChart, partsLabel, type ChartNote } from './music/chart';
import { Judge, type JudgeFrame } from './game/judge';
import { NoteView } from './render/noteView';
import { SONGS } from './songs';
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
import { Dancers } from './render/dancers';
import { PAPER } from './render/style';

/** menu = 메인 페이지(곡 선택, 미리듣기) / title = 고른 곡의 조작법 안내 */
/** resuming = 일시정지에서 돌아오며 3·2·1 세는 중 */
type State = 'menu' | 'title' | 'playing' | 'paused' | 'resuming' | 'finished';

/** 메인 페이지 미리듣기 음량(전체 음량 배율) */
const PREVIEW_VOLUME = 0.35;

/** 곡 시작 전 3·2·1 (실제 초. 곡 시간으로는 × 배속) */
const LEAD_IN = 3.0;
/** 재개 전 3·2·1 (실제 초) */
const RESUME_COUNT = 3.0;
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
  // 화면 배율(고해상도 화면)대로 그려서 글자·선을 선명하게. 너무 큰 배율은 2까지만(성능)
  await app.init({
    resizeTo: window,
    background: PAPER,
    antialias: true,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    autoDensity: true,
  });
  root.appendChild(app.canvas);

  // 곡: 메인 페이지에서 고른다. 주소 ?song=caprice24 로 처음 선택될 곡을 정할 수도 있다
  const charts = SONGS.map(buildChart);
  const songId = new URLSearchParams(location.search).get('song');
  let songIndex = Math.max(0, SONGS.findIndex((s) => s.id === songId));
  let chart = charts[songIndex];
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
  keys.watch([...scheme.codes, 'Space']);
  const bow = new Bow(app.canvas);
  const fingerTremolo = new FingerTremolo();
  /** 활 바꾸기 소리 표현: 마지막으로 반영한 활 바꾸기 횟수 */
  let seenBowChanges = 0;
  let autoStroke = 0;
  let state: State = 'menu';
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
  // 오디오 켜기: 브라우저는 사용자 입력 전엔 소리를 막는다 → 첫 클릭·키에서 한 번
  let audioStarting: Promise<void> | null = null;
  const ensureAudio = (): Promise<void> => {
    if (voice) return Promise.resolve();
    const b = banks;
    if (!b) return Promise.resolve();
    audioStarting ??= (async () => {
      await Tone.start();
      mixer = new Mixer();
      mixer.setUserVolume(settings.effectiveVolume);
      voice = new ViolinStrings(mixer.ctx, b.violin, mixer.violin);
      pizz = new PizzPlayer(mixer.ctx, b.pizz, mixer.violin);
      accomp = makeAccompaniment();
    })();
    return audioStarting;
  };

  const overlay = new Overlay(document.body, () => {
    if (!banks) return; // 샘플을 다 불러오기 전엔 시작 안 함
    requestLock(); // 클릭 안에서 바로 (브라우저가 사용자 입력 안에서만 허락)
    void ensureAudio();
  });

  // 배속·음량 (메인 페이지·일시정지·설정 창에서 같은 값)
  const settings = new Settings(
    (rate) => clock.setRate(rate),
    (v) => mixer?.setUserVolume(v),
  );
  const countdown = new Countdown(document.body);
  let resumeEnd = 0;
  const titleSub = () => `${chart.title} — ${chart.composer}${chart.credit ? ` · 악보 ${chart.credit}` : ''}`;

  /** 오버레이 아래 줄: [부품들…][♪ 곡 선택으로] */
  const withBack = (...items: Node[]): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = 'pause-row';
    wrap.append(...items);
    const b = document.createElement('button');
    b.className = 'overlay-btn';
    b.textContent = '♪ 곡 선택으로';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      goMenu();
    });
    wrap.append(b);
    return wrap;
  };

  // 우상단 설정 · 도움말: 음량 + 조작법(지금 곡의 키 배정). 키 맵핑이 생기면 여기에
  const settingsPanel = new SettingsPanel(document.body, () => {
    const section = (t: string) => {
      const h = document.createElement('p');
      h.className = 'settings-section';
      h.textContent = t;
      return h;
    };
    return [
      section('소리'),
      settings.volumeSlider(),
      section('노트'),
      settings.noteSpeedPicker(),
      section(`조작법 — ${SONGS[songIndex].shortTitle ?? chart.title}`),
      controlsGuide(scheme, tuning),
    ];
  });

  // 메인 페이지: 왼쪽 레코드판 + 오른쪽 곡 정보
  const menu = new SongMenu(
    document.body,
    SONGS.length,
    SONGS.map((s) => s.shortTitle ?? s.title),
    (i) => ({
      title: charts[i].title,
      composer: charts[i].composer,
      stars: difficultyStars(charts[i]),
      lengthSec: charts[i].length,
      bpm: charts[i].bpm,
      key: keyName(charts[i]),
      credit: charts[i].credit,
      best: loadBest(SONGS[i].id),
    }),
    (i) => startPreview(i),
    () => stopPreview(),
    (i) => pickSong(i),
    () => {
      ensureAudio().then(() => {
        menu.setStatus('휠 · 끌기 · ↑↓ 로 고르기 · 클릭 또는 Enter 로 시작');
        if (state === 'menu' && !previewing) startPreview(menu.selected);
      });
    },
    songIndex,
    settings.speedPicker(),
  );
  // 함께 연주: 메인 화면의 시작 버튼 옆 → 모달 대기방
  const lobbyModal = new LobbyModal(document.body, MULTI_SONG, {
    onOpen: () => stopPreview(),
    onClose: () => menu.refocus(),
    onStart: (lobby) => console.log('[multi] 시작 요청 (3단계에서 연결)', lobby.members()),
  });
  menu.addAction(lobbyModal.button);

  menu.show(songIndex);
  menu.setStatus('샘플 불러오는 중…');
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
      menu.setStatus('아무 곳이나 누르면 미리듣기가 나와요 · 휠 · 끌기 · ↑↓ 로 고르기');
      if (state === 'title') overlay.show('No More Violins', `${titleSub()} · 클릭해서 시작`, withBack(settings.speedPicker()));
    })
    .catch((e) => {
      console.error(e);
      menu.setStatus('샘플을 불러오지 못했습니다 (콘솔 확인)');
    });


  function makeAccompaniment(): Accompaniment | null {
    if (!mixer || !banks) return null;
    return new Accompaniment(
      mixer.ctx,
      chart,
      { bass: banks.cello, organ: banks.organ },
      mixer.accompaniment,
      chart.accompanimentGain,
    );
  }

  // 곡 바꾸기: 채보·판정·노트·반주·음 배정·안내를 새 곡으로
  function setSong(i: number): void {
    songIndex = i;
    chart = charts[i];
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
    dancers.reset();
  }

  // 메인 페이지 미리듣기: 선택된 곡을 자동 연주로 작게, 끝나면 처음부터
  let previewing = false;
  function startPreview(i: number): void {
    if (state !== 'menu' || !voice) return;
    if (i !== songIndex) setSong(i);
    clock.start(-0.4);
    judge.reset();
    scheme.reset();
    accomp?.seek(clock.now);
    mixer?.setVolume(PREVIEW_VOLUME, 0.6);
    previewing = true;
  }
  function stopPreview(fade = 0.2): void {
    if (!previewing) return;
    previewing = false;
    mixer?.setVolume(0, fade);
    voice?.silence();
    accomp?.stopAll();
  }

  /**
   * 메인 페이지에서 곡을 고름 → 바로 3·2·1 뒤 시작.
   * 커서 잠금이 막히면(Esc 직후 등) '클릭해서 시작' 화면으로 대신한다.
   */
  function pickSong(i: number): void {
    stopPreview(0.1);
    if (i !== songIndex) setSong(i);
    mixer?.setVolume(1, 0.3);
    menu.hide();
    state = 'title';
    if (!banks) {
      overlay.show('No More Violins', '샘플 불러오는 중…', withBack());
      return;
    }
    requestLock(); // 클릭·Enter 안에서 바로
    void ensureAudio();
  }
  document.addEventListener('pointerlockerror', () => {
    if (state === 'title' || state === 'finished')
      overlay.show('No More Violins', `${titleSub()} · 클릭해서 시작`, withBack(settings.speedPicker()));
    else if (state === 'paused')
      overlay.show('일시정지', '클릭해서 재개', withBack(settings.speedPicker(), settings.noteSpeedPicker(), settings.volumeSlider()));
  });

  /** 일시정지·결과·안내 화면 → 메인 페이지 */
  function goMenu(): void {
    state = 'menu'; // 먼저 바꿔야 포인터 잠금 해제가 '일시정지'로 안 잡힌다
    if (document.pointerLockElement) document.exitPointerLock();
    voice?.silence();
    accomp?.stopAll();
    keys.clear();
    bow.release();
    overlay.hide();
    mixer?.setVolume(0, 0.05);
    menu.show(songIndex); // 멈춰 있으면 잠시 뒤 미리듣기가 다시 시작된다
  }

  // 탭이 백그라운드로 가면 브라우저가 화면 루프를 멈춘다 → 마지막 음이 계속 울리지 않게 미리듣기를 끄고,
  // 다시 보이면 잠시 뒤 처음부터 다시 튼다
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopPreview(0.05);
      voice?.silence();
      accomp?.stopAll();
    } else if (state === 'menu') {
      menu.refocus();
    }
  });

  // P: 자동 연주(모범 연주) 켜고 끄기
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' && !e.repeat) autoplay = !autoplay;
  });

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === app.canvas;
    if (locked) {
      settingsPanel.close();
      if (state === 'paused') {
        // 재개: 3·2·1 동안 시계는 멈춰 있고, 끝나면 이어서
        state = 'resuming';
        resumeEnd = performance.now() / 1000 + RESUME_COUNT;
      } else if (state === 'title' || state === 'finished') {
        clock.start(-LEAD_IN * clock.rate); // 새로 시작: 3·2·1 하는 동안 노트가 흘러온다
        judge.reset();
        fingerTremolo.reset();
        notes.clearRatings();
        dancers.reset();
        usedAutoplay = autoplay;
        scheme.reset();
        accomp?.seek(clock.now);
        state = 'playing';
      }
      overlay.hide();
    } else if (state === 'playing' || state === 'resuming') {
      state = 'paused';
      clock.pause();
      keys.clear();
      bow.release();
      voice?.silence();
      accomp?.stopAll();
      countdown.set(0);
      overlay.show('일시정지', '클릭해서 재개', withBack(settings.speedPicker(), settings.noteSpeedPicker(), settings.volumeSlider()));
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
    // 최고 기록: 자동 연주를 쓴 판은 저장하지 않는다
    const best =
      !usedAutoplay &&
      saveIfBest(SONGS[songIndex].id, { score: r.score, grade: r.grade, maxCombo: r.maxCombo, accuracy: r.accuracy });
    overlay.show(
      `${r.grade} — ${r.comment}`,
      `${best ? '최고 기록! · ' : ''}점수 ${r.score.toLocaleString()} · 최대 콤보 ${r.maxCombo} · 정확도 ${(r.accuracy * 100).toFixed(1)}% · 완벽 ${r.perfect}/${r.total}` +
        (usedAutoplay ? ' · (자동 연주 사용)' : '') +
        ' · 클릭해서 다시 하기',
      withBack(),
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
    const inPreview = state === 'menu' && previewing;
    settingsPanel.buttonVisible = state !== 'playing' && state !== 'resuming';
    // 3·2·1: 시작(곡 시간 0 이전)과 재개
    if (state === 'resuming') {
      const left = resumeEnd - performance.now() / 1000;
      countdown.set(Math.ceil(left));
      if (left <= 0) {
        clock.resume();
        accomp?.seek(clock.now);
        state = 'playing';
      }
    } else if (state === 'playing' && clock.now < 0) {
      countdown.set(Math.min(3, Math.ceil(-clock.now / clock.rate)));
    } else {
      countdown.set(0);
    }
    const now = state === 'title' || (state === 'menu' && !previewing) ? -LEAD_IN : clock.now;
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
    let judged: JudgeFrame = { state: 'idle', note: null, matched: null, soundParts: null, plucked: null };
    let tremolo = false;
    let fingerTrem = false;
    let articulate = false;

    if ((autoplay && state === 'playing') || inPreview) {
      if (state === 'playing') usedAutoplay = true;
      // 모범 연주: 꾸밈음 > 활 노트 > 피치카토 순으로 지금 노트를 채보대로 짚는다
      const ev =
        chart.melody.find((n) => n.kind === 'grace' && now >= n.time && now < n.time + n.duration) ??
        note ??
        chart.melody.find((n) => n.kind === 'pizz' && now >= n.time && now < n.time + Math.max(n.duration, 0.15));
      fingerings = ev ? keysFor(ev) : scheme.resolve(keys);
      if (ev?.alt) {
        // 왼손 트레몰로: 두 운지를 빠르게 번갈아
        if (Math.floor((performance.now() / 1000) * AUTO_TRILL_RATE) % 2 === 1) {
          fingerings = [{ string: ev.alt.string, finger: ev.alt.finger }];
        }
        fingerTrem = true;
      }
      pluck = chart.melody.some((n) => n.kind === 'pizz' && prevNow < n.time && n.time <= now);
      if (ev && ev.kind !== 'pizz') {
        const bowNote = note ?? ev;
        const i = chart.melody.indexOf(bowNote);
        const t = Math.min(1, Math.max(0, (now - bowNote.time) / bowNote.duration));
        if (bowNote.tremolo) {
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
    } else {
      fingerings = scheme.resolve(keys);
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
      }
    }
    prevNow = now;

    let midis = fingerings.map((f) => pitchOf(tuning, f));
    let pluckedStrings: number[] = [];
    if (state === 'playing' || inPreview) {
      judged = judge.update({ now, fingerings, sounding: tone.gain > 0, pluck, tremolo, fingerTremolo: fingerTrem });
      // 맞는 키면 악보의 정확한 음(반음 옮겨 짚는 음, 더블스톱의 개방현, 왼손 트레몰로의 번갈아 짚는 음 포함)
      const sound = judged.soundParts;
      const soundFingerings = sound ?? fingerings;
      const soundMidis = sound ? sound.map((p) => p.midi) : midis;
      guard(() => voice?.update(soundFingerings, soundMidis, tone));
      if (articulate && tone.gain > 0) guard(() => voice?.articulate());
      for (const r of judge.takeRatings()) {
        if (inPreview) continue; // 미리듣기는 판정 표시 없음
        notes.rate(r);
        if (r.broke) dancers.comboBroke();
      }
      if (pluck) {
        const pp = judged.plucked;
        const pm = pp ? pp.parts.map((p) => p.midi) : midis;
        pluckedStrings = (pp ? pp.parts : fingerings).map((f) => f.string);
        guard(() => pizz?.pluck(pm));
      }
      fingerings = soundFingerings;
      midis = soundMidis;
      guard(() => accomp?.update(now, clock.rate));
      if (inPreview && now > chart.length + 1) {
        // 미리듣기: 끝나면 처음부터
        clock.start(-0.5);
        judge.reset();
        accomp?.seek(clock.now);
      } else if (state === 'playing' && now > chart.length + TAIL) finish();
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
    guard(() =>
      notes.update(layout, now, judge, judged.state, note, state !== 'title' && state !== 'menu', clock.rate, settings.noteSpeed),
    );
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
      judge: `${judged.state}${tremolo ? ' · 활 트레몰로' : ''}${fingerTrem ? ' · 왼손 트레몰로' : ''} · 콤보 ${judge.combo}`,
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

// 개발 서버에서만: 콘솔에서 멀티 연결을 손으로 확인하는 도구 (window.nmv)
if (import.meta.env.DEV) void import('./net/devConsole');

boot();
