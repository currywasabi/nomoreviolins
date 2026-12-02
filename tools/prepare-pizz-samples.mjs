// VSCO 2 CE (CC0) 솔로 바이올린 피치카토 → 게임용 한 번 재생 샘플 (왼손 피치카토)
//
// 사용법: node tools/prepare-pizz-samples.mjs <원본 폴더> <출력 폴더>
//   원본: Strings/Solo Violin/Pizz/LLVln_Pizz_<음>_f_RR<1|2>.wav  (이름 = 실제 음, 측정으로 확인)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readWavMono, writeWav16, findOnset, detectPitch, peak, scale, fadeIn, fadeOut, noteToMidi, midiName } from './lib/wav.mjs';

const NOTES = ['G3', 'A3', 'C4', 'E4', 'G4', 'A4', 'C5', 'E5', 'G5', 'A5', 'E6'];
const LEN = 1.2;
const PEAK = 0.9;

const [, , inDir, outDir] = process.argv;
if (!inDir || !outDir) {
  console.error('usage: node tools/prepare-pizz-samples.mjs <inDir> <outDir>');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const manifest = { source: 'VSCO 2 Community Edition (CC0 1.0) — Solo Violin, Pizz', samples: [] };

for (const note of NOTES) {
  const midi = noteToMidi(note);
  for (const rr of [1, 2]) {
    const src = `LLVln_Pizz_${note}_f_RR${rr}.wav`;
    const { rate, data } = readWavMono(readFileSync(join(inDir, src)));
    const onset = findOnset(data, rate);
    const p = detectPitch(data, rate, onset + Math.round(0.05 * rate));
    if (((Math.round(p.midi) % 12) + 12) % 12 !== midi % 12) {
      console.warn(`  ! ${src}: 측정 ${midiName(Math.round(p.midi))} (${p.hz.toFixed(1)}Hz)`);
    }
    const out = data.slice(onset, onset + Math.round(LEN * rate));
    fadeIn(out, rate, 0.002);
    fadeOut(out, rate, 0.2);
    scale(out, PEAK / peak(out));
    const file = `vln_pizz_${note}_rr${rr}.wav`;
    writeFileSync(join(outDir, file), writeWav16(out, rate));
    manifest.samples.push({ file, midi, rr });
    console.log(`${file}  ← ${src}`);
  }
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
