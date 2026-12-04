import { Downsampler, PcmChunker } from './pcm';

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor): void;
declare abstract class AudioWorkletProcessor {
  constructor(options?: AudioWorkletNodeOptions);
  readonly port: MessagePort;
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

export interface PcmProcessorOptions {
  outRate: number;
  chunkSamples: number;
}

class Pcm16kProcessor extends AudioWorkletProcessor {
  private readonly downsampler: Downsampler;
  private readonly chunker: PcmChunker;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const { outRate, chunkSamples } = options.processorOptions as PcmProcessorOptions;
    this.downsampler = new Downsampler(sampleRate, outRate);
    this.chunker = new PcmChunker(chunkSamples);
  }

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (channel) {
      for (const chunk of this.chunker.push(this.downsampler.process(channel))) {
        this.port.postMessage(chunk, [chunk.buffer]);
      }
    }
    return true;
  }
}

registerProcessor('pcm16k', Pcm16kProcessor);
