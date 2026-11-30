/**
 * 반주 악기 샘플 묶음 (manifest.json + WAV). tools/prepare-accomp-samples.mjs 가 만든다.
 * loopStart/loopEnd 가 있으면 지속음(반복), 없으면 한 번 재생(피치카토).
 * rr 이 여러 개면 번갈아 쓴다(같은 음 반복이 기계적으로 안 들리게).
 */
export interface InstrumentSample {
  midi: number;
  rr: number;
  buffer: AudioBuffer;
  loopStart?: number;
  loopEnd?: number;
}

interface ManifestEntry {
  file: string;
  midi: number;
  rr?: number;
  loopStart?: number;
  loopEnd?: number;
}

export class InstrumentBank {
  private rrCounter = 0;

  private constructor(private readonly samples: readonly InstrumentSample[]) {}

  static async load(ctx: BaseAudioContext, baseUrl: string): Promise<InstrumentBank> {
    const manifest: { samples: ManifestEntry[] } = await (await fetch(baseUrl + 'manifest.json')).json();
    const samples = await Promise.all(
      manifest.samples.map(async (e) => {
        const buffer = await ctx.decodeAudioData(await (await fetch(baseUrl + e.file)).arrayBuffer());
        return { midi: e.midi, rr: e.rr ?? 1, buffer, loopStart: e.loopStart, loopEnd: e.loopEnd };
      }),
    );
    return new InstrumentBank(samples);
  }

  /** 가장 가까운 음의 샘플(라운드로빈 순환). 거리가 같으면 낮은 샘플을 올려서. */
  pick(midi: number): InstrumentSample {
    let bestDist = Infinity;
    let bestMidi = 0;
    for (const s of this.samples) {
      const d = Math.abs(s.midi - midi);
      if (d < bestDist || (d === bestDist && s.midi < bestMidi)) {
        bestDist = d;
        bestMidi = s.midi;
      }
    }
    const group = this.samples.filter((s) => s.midi === bestMidi);
    if (group.length === 0) throw new Error('empty instrument bank');
    return group[this.rrCounter++ % group.length];
  }
}
