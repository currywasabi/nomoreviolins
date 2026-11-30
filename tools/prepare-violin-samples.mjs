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
import { readWavMono, writeWav16, buildLoopedSample, rms, peak, scale, noteToMidi } from './lib/wav.mjs';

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
    const { out, onset, loopWindow, loopStart, loopEnd } = buildLoopedSample(data, rate, {
      attack: ATTACK,
      loop: LOOP,
      xfade: XFADE,
    });

    // 지속 구간 RMS 기준 정규화 (최대 진폭 0.98 제한)
    const gain = Math.min(TARGET_RMS / rms(out, loopStart, loopEnd), 0.98 / peak(out));
    scale(out, gain);

    const file = `vln_${note}_${dyn}.wav`;
    writeFileSync(join(outDir, file), writeWav16(out, rate));
    manifest.samples.push({
      file,
      midi: noteToMidi(note),
      dynamic: dyn,
      loopStart: loopStart / rate,
      loopEnd: loopEnd / rate,
    });
    console.log(
      `${file}  onset ${(onset / rate).toFixed(3)}s  loop@${(loopWindow / rate).toFixed(2)}s  gain ${gain.toFixed(2)}`,
    );
  }
}

writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`done: ${manifest.samples.length} samples`);
