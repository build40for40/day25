import { describe, expect, it } from 'vitest';
import { Downsampler, PcmChunker, toInt16 } from './pcm';

const sine = (rate: number, hz: number, samples: number, from = 0) =>
  Float32Array.from({ length: samples }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * (from + i)) / rate));

function inBlocks(downsampler: Downsampler, input: Float32Array, block = 128): Int16Array {
  const parts: number[] = [];
  for (let i = 0; i < input.length; i += block) parts.push(...downsampler.process(input.subarray(i, i + block)));
  return Int16Array.from(parts);
}

describe('toInt16', () => {
  it('scales and clamps to the 16-bit range', () => {
    expect([-2, -1, 0, 0.5, 1, 2].map(toInt16)).toEqual([-32768, -32768, 0, 16384, 32767, 32767]);
  });
});

describe('Downsampler', () => {
  it('averages each group of three samples from 48 kHz to 16 kHz', () => {
    const out = new Downsampler(48000, 16000).process(Float32Array.from([0.3, 0.3, 0.3, -0.6, 0, 0]));
    expect(Array.from(out)).toEqual([toInt16(0.3), toInt16(-0.2)]);
  });

  it('keeps the 16 kHz rate across 128 sample blocks from 44.1 kHz and 48 kHz', () => {
    for (const rate of [44100, 48000]) {
      expect(inBlocks(new Downsampler(rate, 16000), sine(rate, 440, rate)).length).toBe(16000);
    }
  });

  it('gives the same output in blocks as in one go', () => {
    const input = sine(44100, 300, 4410);
    expect(inBlocks(new Downsampler(44100, 16000), input, 128)).toEqual(new Downsampler(44100, 16000).process(input));
  });

  it('passes 16 kHz straight through', () => {
    const input = sine(16000, 440, 256);
    expect(new Downsampler(16000, 16000).process(input)).toEqual(Int16Array.from(input, toInt16));
  });

  it('keeps a speech-band tone close to its original shape', () => {
    const out = inBlocks(new Downsampler(48000, 16000), sine(48000, 500, 48000));
    const expected = sine(16000, 500, out.length, 1 / 3);
    const worst = Math.max(...Array.from(out, (sample, i) => Math.abs(sample / 32768 - expected[i]!)));
    expect(worst).toBeLessThan(0.02);
  });

  it('refuses to upsample', () => {
    expect(() => new Downsampler(8000, 16000)).toThrow(RangeError);
  });
});

describe('PcmChunker', () => {
  it('emits fixed size chunks and holds the remainder', () => {
    const chunker = new PcmChunker(4);
    expect(chunker.push(Int16Array.from([1, 2, 3]))).toEqual([]);
    expect(chunker.push(Int16Array.from([4, 5, 6, 7, 8, 9]))).toEqual([Int16Array.from([1, 2, 3, 4]), Int16Array.from([5, 6, 7, 8])]);
    expect(chunker.push(Int16Array.from([10, 11, 12]))).toEqual([Int16Array.from([9, 10, 11, 12])]);
  });
});
