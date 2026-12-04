export const STT_SAMPLE_RATE = 16000;

export function toInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
}

/**
 * Streams float samples down to a lower rate as 16-bit PCM. Each output sample
 * is the mean of the input samples it covers, which doubles as a cheap low-pass
 * filter, and the fractional position carries across calls so 44.1 kHz works.
 */
export class Downsampler {
  readonly ratio: number;
  private sum = 0;
  private count = 0;
  private consumed = 0;
  private emitted = 0;

  constructor(
    readonly inRate: number,
    readonly outRate: number,
  ) {
    if (!(outRate > 0) || outRate > inRate) {
      throw new RangeError(`Can't downsample ${inRate} Hz to ${outRate} Hz`);
    }
    this.ratio = inRate / outRate;
  }

  process(input: Float32Array): Int16Array {
    const out = new Int16Array(Math.ceil(input.length / this.ratio) + 1);
    let written = 0;
    for (const sample of input) {
      this.sum += sample;
      this.count++;
      this.consumed++;
      if (this.consumed >= (this.emitted + 1) * this.ratio) {
        out[written++] = toInt16(this.sum / this.count);
        this.emitted++;
        this.sum = 0;
        this.count = 0;
      }
    }
    return out.subarray(0, written);
  }
}

export class PcmChunker {
  private chunk: Int16Array;
  private filled = 0;

  constructor(readonly chunkSamples: number) {
    this.chunk = new Int16Array(chunkSamples);
  }

  push(samples: Int16Array): Int16Array[] {
    const ready: Int16Array[] = [];
    let offset = 0;
    while (offset < samples.length) {
      const take = Math.min(this.chunkSamples - this.filled, samples.length - offset);
      this.chunk.set(samples.subarray(offset, offset + take), this.filled);
      this.filled += take;
      offset += take;
      if (this.filled === this.chunkSamples) {
        ready.push(this.chunk);
        this.chunk = new Int16Array(this.chunkSamples);
        this.filled = 0;
      }
    }
    return ready;
  }
}
