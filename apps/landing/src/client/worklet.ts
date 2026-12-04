declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

const PROCESSOR_NAME = 'pcm16k';

class Pcm16kProcessor extends AudioWorkletProcessor {
  process(): boolean {
    void sampleRate;
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, Pcm16kProcessor);
