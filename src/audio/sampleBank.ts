/**
 * 바이올린 샘플 묶음 (VSCO 2 CE, CC0). tools/prepare-violin-samples.mjs 로 만든
 * public/samples/violin/manifest.json 과 WAV를 읽는다.
 */
export type Dynamic = 'p' | 'f';

export interface Sample {
  midi: number;
  dynamic: Dynamic;
  buffer: AudioBuffer;
  /** 초 */
  loopStart: number;
  loopEnd: number;
}

interface ManifestEntry {
  file: string;
  midi: number;
  dynamic: Dynamic;
  loopStart: number;
  loopEnd: number;
}

export class SampleBank {
  private constructor(private readonly samples: readonly Sample[]) {}

  static async load(ctx: BaseAudioContext, baseUrl: string): Promise<SampleBank> {
    const manifest: { samples: ManifestEntry[] } = await (await fetch(baseUrl + 'manifest.json')).json();
    const samples = await Promise.all(
      manifest.samples.map(async (e) => {
        const data = await (await fetch(baseUrl + e.file)).arrayBuffer();
        const buffer = await ctx.decodeAudioData(data);
        return { midi: e.midi, dynamic: e.dynamic, buffer, loopStart: e.loopStart, loopEnd: e.loopEnd };
      }),
    );
    return new SampleBank(samples);
  }

  /** 원하는 음에 가장 가까운 샘플. 거리가 같으면 낮은 샘플(올려서 재생). */
  nearest(midi: number, dynamic: Dynamic): Sample {
    let best: Sample | null = null;
    for (const s of this.samples) {
      if (s.dynamic !== dynamic) continue;
      if (
        !best ||
        Math.abs(s.midi - midi) < Math.abs(best.midi - midi) ||
        (Math.abs(s.midi - midi) === Math.abs(best.midi - midi) && s.midi < best.midi)
      ) {
        best = s;
      }
    }
    if (!best) throw new Error(`no ${dynamic} samples`);
    return best;
  }
}
