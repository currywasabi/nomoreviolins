// VSCO 2 CE 반주 샘플 가공: 첼로 섹션 피치카토(한 번 튕김) + 오르간(지속음, 반복 구간)
//
// 사용법: node tools/prepare-accomp-samples.mjs <첼로 원본 폴더> <오르간 원본 폴더> <public/samples>
//   첼로: Strings/Cello Section/pizzT/pizzT_<이름>_v2_RR<1|2>.wav
//   오르간: Keys/Organ/Quiet/NT5_Man3Quiet_<번호>_rr1.wav
//
// 파일 이름 음 표기 (실제 음높이 측정으로 확인함)
//   첼로: 이름 + 1옥타브가 실제 음 (pizzT_E1 = E2)
//   오르간: 번호 - 86 = MIDI (131 = A2)
// 측정한 음이름이 이름 규칙과 다르면 경고를 찍는다.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  readWavMono,
  writeWav16,
  buildLoopedSample,
  findOnset,
  detectPitch,
  rms,
  peak,
  scale,
  fadeIn,
  fadeOut,
  noteToMidi,
  midiName,
} from './lib/wav.mjs';

const CELLO_NAMES = ['E1', 'G1', 'B1', 'D2', 'F2']; // 실제 E2 G2 B2 D3 F3 — 반주 베이스 E2~E3
const ORGAN_NUMBERS = [134, 137, 140, 143, 146, 149, 152, 155]; // C3 ~ A4 — 가운데 성부 D3~A4
const PIZZ_LEN = 1.6;
const PIZZ_PEAK = 0.9;
const ORGAN_RMS = 0.15;

const [, , celloDir, organDir, outRoot] = process.argv;
if (!celloDir || !organDir || !outRoot) {
  console.error('usage: node tools/prepare-accomp-samples.mjs <celloDir> <organDir> <public/samples>');
  process.exit(1);
}

// ── 첼로 피치카토
{
  const outDir = join(outRoot, 'cello');
  mkdirSync(outDir, { recursive: true });
  const manifest = { source: 'VSCO 2 Community Edition (CC0 1.0) — Cello Section, pizzT', samples: [] };
  for (const name of CELLO_NAMES) {
    const midi = noteToMidi(name) + 12;
    for (const rr of [1, 2]) {
      const src = `pizzT_${name}_v2_RR${rr}.wav`;
      const { rate, data } = readWavMono(readFileSync(join(celloDir, src)));
      const onset = findOnset(data, rate);
      checkPitch(src, data, rate, onset, midi);
      const out = data.slice(onset, onset + Math.round(PIZZ_LEN * rate));
      fadeIn(out, rate, 0.002);
      fadeOut(out, rate, 0.25);
      scale(out, PIZZ_PEAK / peak(out));
      const file = `cello_pizz_${midiName(midi).replace('#', 's')}_rr${rr}.wav`;
      writeFileSync(join(outDir, file), writeWav16(out, rate));
      manifest.samples.push({ file, midi, rr });
      console.log(`${file}  ← ${src}`);
    }
  }
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

// ── 오르간
{
  const outDir = join(outRoot, 'organ');
  mkdirSync(outDir, { recursive: true });
  const manifest = {
    source: 'VSCO 2 Community Edition (CC0 1.0) — Organ (Quiet, Manual 3), sampled by Simon Dalzell of Ivy Audio',
    samples: [],
  };
  for (const n of ORGAN_NUMBERS) {
    const midi = n - 86;
    const src = `NT5_Man3Quiet_${n}_rr1.wav`;
    const { rate, data } = readWavMono(readFileSync(join(organDir, src)));
    const onset = findOnset(data, rate);
    checkPitch(src, data, rate, onset, midi);
    const { out, loopStart, loopEnd } = buildLoopedSample(data, rate, { attack: 0.4, loop: 2.0, xfade: 0.1 });
    scale(out, Math.min(ORGAN_RMS / rms(out, loopStart, loopEnd), 0.98 / peak(out)));
    const file = `organ_${midiName(midi).replace('#', 's')}.wav`;
    writeFileSync(join(outDir, file), writeWav16(out, rate));
    manifest.samples.push({ file, midi, loopStart: loopStart / rate, loopEnd: loopEnd / rate });
    console.log(`${file}  ← ${src}`);
  }
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

function checkPitch(src, data, rate, onset, midi) {
  const p = detectPitch(data, rate, onset + Math.round(0.15 * rate));
  const pc = ((Math.round(p.midi) % 12) + 12) % 12;
  if (pc !== midi % 12) {
    console.warn(`  ! ${src}: 측정 ${midiName(Math.round(p.midi))} (${p.hz.toFixed(1)}Hz), 이름 규칙 ${midiName(midi)}`);
  }
}
