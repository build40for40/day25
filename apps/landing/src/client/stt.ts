import type { Utterance } from '@day25/drift';

export interface SttHandlers {
  onPartial(text: string): void;
  onUtterance(utterance: Utterance): void;
  onClose(reason: string): void;
}

export interface SttConnection {
  send(pcm: Int16Array): void;
  close(): void;
}

export async function connectStt(_token: string, _handlers: SttHandlers): Promise<SttConnection> {
  throw new Error('Not built yet');
}
