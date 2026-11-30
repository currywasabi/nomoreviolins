// VSCO 2 CE (CC0) 솔로 바이올린 지속음 → 게임용 샘플로 가공
//
// 사용법: node tools/prepare-violin-samples.mjs <원본 WAV 폴더> <출력 폴더>
//   원본: https://github.com/sgossner/VSCO-2-CE  Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_<음>_<p|f>.wav
//
// 하는 일 (파일마다)
//   1. 모노로 합침, 앞 무음 제거
//   2. [어택 ATTACK초] + [음량이 가장 고른 LOOP초 구간]만 남김
//   3. 반복 구간 끝을 반복 시작 직전 소리와 크로스페이드 → 끊김 없이 반복
//   4. 지속 구간 RMS를 TARGET_RMS로 맞춤
//   5. 16비트 모노 WAV + manifest.json(반복 지점, 원음 MIDI) 출력

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ATTACK = 0.6; // 초
const LOOP = 3.0; // 초
const XFADE = 0.12; // 초
const TARGET_RMS = 0.18;
const NOTES = ['G3', 'A3', 'C4', 'E4', 'G4', 'A4', 'C5', 'E5', 'G5', 'A5'];
const DYNAMICS = ['p', 'f'];

const [, , inDir, outDir] = process.argv;
if (!inDir || !outDir) {
  console.error('usage: node tools/prepare-violin-samples.mjs <inDir> <outDir>');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const manifest = { source: 'VSCO 2 Community Edition (CC0 1.0) — Solo Violin, Arco Vib', samples: [] };
const available = new Set(readdirSync(inDir));

for (const note of NOTES) {
  for (const dyn of DYNAMICS) {
    const name = `LLVln_ArcoVib_${note}_${dyn}.wav`;
    if (!available.has(name)) throw new Error(`missing ${name}`);
    const { rate, data } = readWavMono(readFileSync(join(inDir, name)));

    const onset = findOnset(data, rate);
    const attackLen = Math.round(ATTACK * rate);
    const loopLen = Math.round(LOOP * rate);
    const xf = Math.round(XFADE * rate);
    const ws = findStableWindow(data, rate, onset + attackLen, loopLen); // 원본 기준 반복 구간 시작

    // out = [어택][어택 끝 ⨉ 반복 직전 소리][반복 구간]
    const out = new Float32Array(attackLen + loopLen);
    out.set(data.subarray(onset, onset + attackLen), 0);
    for (let j = 0; j < xf; j++) {
      const [a, b] = eqPower(j / xf);
      const k = attackLen - xf + j;
      out[k] = out[k] * a + data[ws - xf + j] * b;
    }
    out.set(data.subarray(ws, ws + loopLen), attackLen);
    const ls = attackLen; // out 기준 반복 시작
    const le = attackLen + loopLen; // out 기준 반복 끝
    // 반복 끝 xf 구간을 반복 시작 직전(원본) 소리와 크로스페이드 → 끝→시작으로 돌아갈 때 이어짐
    for (let j = 0; j < xf; j++) {
      const [a, b] = eqPower(j / xf);
      out[le - xf + j] = out[le - xf + j] * a + data[ws - xf + j] * b;
    }

    // 지속 구간 RMS 기준 정규화
    let sum = 0;
    for (let i = ls; i < le; i++) sum += out[i] * out[i];
    const rms = Math.sqrt(sum / (le - ls));
    let gain = TARGET_RMS / rms;
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    gain = Math.min(gain, 0.98 / peak);
    for (let i = 0; i < out.length; i++) out[i] *= gain;

    // 시작 5ms 페이드인 (클릭 방지)
    const fi = Math.round(0.005 * rate);
    for (let i = 0; i < fi; i++) out[i] *= i / fi;

    const file = `vln_${note}_${dyn}.wav`;
    writeFileSync(join(outDir, file), writeWav16(out, rate));
    manifest.samples.push({
      file,
      midi: noteToMidi(note),
      dynamic: dyn,
      loopStart: ls / rate,
      loopEnd: le / rate,
    });
    console.log(
      `${file}  onset ${(onset / rate).toFixed(3)}s  loop@${(ws / rate).toFixed(2)}s  gain ${gain.toFixed(2)}`,
    );
  }
}

writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`done: ${manifest.samples.length} samples`);

// ---------- helpers ----------

function readWavMono(buf) {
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

function eqPower(w) {
  return [Math.cos((w * Math.PI) / 2), Math.sin((w * Math.PI) / 2)];
}

/**
 * from 이후에서 길이 len 의 구간 중 음량이 가장 고른 곳(100ms RMS의 변동계수 최소).
 * 끝부분 릴리스(최대치의 40% 아래)는 후보에서 뺀다.
 */
function findStableWindow(data, rate, from, len) {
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

/** 10ms 창 RMS가 최대치의 5%를 처음 넘는 지점 - 5ms */
function findOnset(data, rate) {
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

function writeWav16(samples, rate) {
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

function noteToMidi(note) {
  const m = /^([A-G])(#?)(-?\d)$/.exec(note);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  return (Number(m[3]) + 1) * 12 + base + (m[2] ? 1 : 0);
}
