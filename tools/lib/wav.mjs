// 샘플 가공 스크립트 공용 함수 (의존성 없음)

/** PCM WAV(16/24비트) → 모노 Float32Array */
export function readWavMono(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not wav');
  let p = 12;
  let fmt = null;
  let data = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    const body = p + 8;
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        rate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      data = buf.subarray(body, Math.min(body + size, buf.length));
    }
    p = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('bad wav');
  if (fmt.format !== 1) throw new Error('only PCM supported');
  const bytes = fmt.bits / 8;
  const frames = Math.floor(data.length / (bytes * fmt.channels));
  const out = new Float32Array(frames);
  const read =
    fmt.bits === 16
      ? (o) => data.readInt16LE(o) / 32768
      : fmt.bits === 24
        ? (o) => data.readIntLE(o, 3) / 8388608
        : null;
  if (!read) throw new Error(`unsupported bits ${fmt.bits}`);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.channels; c++) s += read((i * fmt.channels + c) * bytes);
    out[i] = s / fmt.channels;
  }
  return { rate: fmt.rate, data: out };
}

/** Float32 → 16비트 모노 WAV */
export function writeWav16(samples, rate) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

export function eqPower(w) {
  return [Math.cos((w * Math.PI) / 2), Math.sin((w * Math.PI) / 2)];
}

/** 10ms 창 RMS가 최대치의 5%를 처음 넘는 지점 - 5ms */
export function findOnset(data, rate) {
  const win = Math.round(0.01 * rate);
  const env = [];
  let max = 0;
  for (let i = 0; i + win <= data.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += data[j] * data[j];
    const r = Math.sqrt(s / win);
    env.push(r);
    max = Math.max(max, r);
  }
  const k = env.findIndex((r) => r > max * 0.05);
  return Math.max(0, k * win - Math.round(0.005 * rate));
}

/**
 * from 이후에서 길이 len 의 구간 중 음량이 가장 고른 곳(100ms RMS의 변동계수 최소).
 * 끝부분 릴리스(최대치의 40% 아래)는 후보에서 뺀다.
 */
export function findStableWindow(data, rate, from, len) {
  const win = Math.round(0.1 * rate);
  const env = [];
  for (let i = 0; i + win <= data.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += data[j] * data[j];
    env.push(Math.sqrt(s / win));
  }
  const max = Math.max(...env);
  let last = env.length - 1;
  while (last > 0 && env[last] < max * 0.4) last--;
  const n = Math.round(len / win);
  let best = -1;
  let bestCv = Infinity;
  for (let k = Math.ceil(from / win); k + n <= last; k++) {
    const seg = env.slice(k, k + n);
    const mean = seg.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(seg.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
    const cv = sd / mean;
    if (cv < bestCv) {
      bestCv = cv;
      best = k;
    }
  }
  if (best < 0) throw new Error('sample too short for loop');
  return best * win;
}

/**
 * [어택 attackLen][어택 끝 ⨉ 반복 직전 소리][음량이 가장 고른 반복 구간]
 * 반복 끝은 반복 시작 직전(원본) 소리와 크로스페이드 → 끝→시작으로 돌아갈 때 이어진다.
 * 반환: { out, loopStart, loopEnd } (샘플 단위, out 기준)
 */
export function buildLoopedSample(data, rate, { attack, loop, xfade }) {
  const onset = findOnset(data, rate);
  const attackLen = Math.round(attack * rate);
  const loopLen = Math.round(loop * rate);
  const xf = Math.round(xfade * rate);
  const ws = findStableWindow(data, rate, onset + attackLen, loopLen);

  const out = new Float32Array(attackLen + loopLen);
  out.set(data.subarray(onset, onset + attackLen), 0);
  for (let j = 0; j < xf; j++) {
    const [a, b] = eqPower(j / xf);
    const k = attackLen - xf + j;
    out[k] = out[k] * a + data[ws - xf + j] * b;
  }
  out.set(data.subarray(ws, ws + loopLen), attackLen);
  const ls = attackLen;
  const le = attackLen + loopLen;
  for (let j = 0; j < xf; j++) {
    const [a, b] = eqPower(j / xf);
    out[le - xf + j] = out[le - xf + j] * a + data[ws - xf + j] * b;
  }
  fadeIn(out, rate, 0.005);
  return { out, onset, loopWindow: ws, loopStart: ls, loopEnd: le };
}

/** 구간 [from, to) 의 RMS */
export function rms(data, from = 0, to = data.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += data[i] * data[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

export function peak(data) {
  let p = 0;
  for (const v of data) p = Math.max(p, Math.abs(v));
  return p;
}

export function scale(data, g) {
  for (let i = 0; i < data.length; i++) data[i] *= g;
}

export function fadeIn(data, rate, sec) {
  const n = Math.round(sec * rate);
  for (let i = 0; i < n && i < data.length; i++) data[i] *= i / n;
}

export function fadeOut(data, rate, sec) {
  const n = Math.min(data.length, Math.round(sec * rate));
  for (let i = 0; i < n; i++) data[data.length - 1 - i] *= i / n;
}

/**
 * 음높이 측정(정규화 자기상관). start 부터 약 0.1초 구간을 본다.
 * 옥타브 아래로 잘못 잡지 않도록, 최고값의 90% 이상인 첫 봉우리를 고른다.
 * 반환: { hz, midi(실수) }
 */
export function detectPitch(data, rate, start, { minHz = 35, maxHz = 1200 } = {}) {
  const n = 4096;
  const seg = data.subarray(start, start + n * 2);
  const minLag = Math.floor(rate / maxHz);
  const maxLag = Math.ceil(rate / minHz);
  const r = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < n; i++) {
      const x = seg[i];
      const y = seg[i + lag];
      xy += x * y;
      xx += x * x;
      yy += y * y;
    }
    r[lag] = xy / Math.sqrt(xx * yy || 1);
  }
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) best = Math.max(best, r[lag]);
  let lag = minLag;
  for (let l = minLag + 1; l < maxLag; l++) {
    if (r[l] >= best * 0.9 && r[l] >= r[l - 1] && r[l] >= r[l + 1]) {
      lag = l;
      break;
    }
  }
  // 포물선 보간
  const a = r[lag - 1];
  const b = r[lag];
  const c = r[lag + 1];
  const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
  const hz = rate / (lag + shift);
  return { hz, midi: 69 + 12 * Math.log2(hz / 440), corr: best };
}

export function noteToMidi(note) {
  const m = /^([A-G])(#?)(-?\d)$/.exec(note);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  return (Number(m[3]) + 1) * 12 + base + (m[2] ? 1 : 0);
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function midiName(m) {
  return `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}
