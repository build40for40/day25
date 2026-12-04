import workletUrl from './worklet.ts?worker&url';

export interface MicCapture {
  stop(): void;
}

export async function startMic(_onPcm: (pcm: Int16Array) => void): Promise<MicCapture> {
  throw new Error(`Not built yet, the worklet is at ${workletUrl}`);
}
