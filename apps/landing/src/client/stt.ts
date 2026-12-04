import type { Utterance } from '@day25/drift';

export const STT_URL = 'wss://streaming.assemblyai.com/v3/ws';
export const SPEECH_MODEL = 'assemblyai-stt-3-7-realtime';
export const KEYTERMS = ['pineapple'];

export function buildSttUrl(base: string, { token, sampleRate }: { token: string; sampleRate: number }): string {
  const url = new URL(base);
  const params = url.searchParams;
  if (!params.has('speech_model')) params.set('speech_model', SPEECH_MODEL);
  if (!params.has('keyterms_prompt')) params.set('keyterms_prompt', JSON.stringify(KEYTERMS));
  if (!params.has('speaker_labels')) params.set('speaker_labels', 'true');
  params.set('encoding', 'pcm_s16le');
  params.set('sample_rate', String(sampleRate));
  params.set('token', token);
  return url.toString();
}

export type SttEvent =
  | { type: 'begin'; sessionId: string; expiresAt: number }
  | { type: 'partial'; turn: number; text: string }
  | { type: 'turn'; turn: number; utterance: Utterance; speaker: string | null }
  | { type: 'error'; code: number; message: string }
  | { type: 'terminated' };

interface RawWord {
  text: string;
  start: number;
  end: number;
}

interface RawMessage {
  type?: string;
  id?: string;
  expires_at?: number;
  turn_order?: number;
  end_of_turn?: boolean;
  transcript?: string;
  utterance?: string;
  speaker_label?: string;
  words?: RawWord[];
  error_code?: number;
  error?: string;
}

export function parseSttMessage(data: string): SttEvent | null {
  let message: RawMessage;
  try {
    message = JSON.parse(data) as RawMessage;
  } catch {
    return null;
  }

  switch (message.type) {
    case 'Begin':
      return { type: 'begin', sessionId: message.id ?? '', expiresAt: message.expires_at ?? 0 };
    case 'Turn': {
      const turn = message.turn_order ?? 0;
      const words = Array.isArray(message.words) ? message.words : [];
      if (message.end_of_turn) {
        const text = (message.utterance || message.transcript || '').trim();
        if (!text) return null;
        const startMs = words[0]?.start ?? 0;
        const endMs = words.at(-1)?.end ?? startMs;
        const label = message.speaker_label;
        const speaker = label && label !== 'PENDING' ? label : null;
        return { type: 'turn', turn, utterance: { text, startMs, endMs }, speaker };
      }
      const text = message.transcript || words.map((word) => word.text).join(' ');
      return { type: 'partial', turn, text: text.trim() };
    }
    case 'Error':
      return { type: 'error', code: message.error_code ?? 0, message: message.error ?? 'Unknown error' };
    case 'Termination':
      return { type: 'terminated' };
    default:
      return null;
  }
}

export class SttError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'SttError';
  }
}

export interface SttHandlers {
  onPartial(text: string): void;
  /** `speaker` is AssemblyAI's label ("A", "B"), or null when it couldn't tell. */
  onUtterance(utterance: Utterance, speaker: string | null): void;
  /** Called once when the socket closes. `error` is null only after `close()`. */
  onClose(error: SttError | null): void;
}

export interface SttConnection {
  send(pcm: Int16Array<ArrayBuffer>): void;
  forceEndpoint(): void;
  readonly open: boolean;
  close(): Promise<void>;
}

const TERMINATE_TIMEOUT_MS = 3000;

/** Resolves once AssemblyAI sends Begin, and rejects with an SttError if the socket fails first. */
export function connectStt(url: string, handlers: SttHandlers): Promise<SttConnection> {
  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';

  let begun = false;
  let closing = false;
  let closed = false;
  let lastError: SttError | null = null;
  let lastTurn = -1;
  let resolveClosed!: () => void;
  const closedPromise = new Promise<void>((resolve) => (resolveClosed = resolve));

  const connection: SttConnection = {
    send(pcm) {
      if (begun && socket.readyState === WebSocket.OPEN) socket.send(pcm);
    },
    forceEndpoint() {
      if (begun && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ForceEndpoint' }));
    },
    get open() {
      return begun && !closed && socket.readyState === WebSocket.OPEN;
    },
    async close() {
      if (closed) return;
      closing = true;
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'Terminate' }));
        const timeout = setTimeout(() => socket.close(1000), TERMINATE_TIMEOUT_MS);
        await closedPromise;
        clearTimeout(timeout);
      } else {
        socket.close(1000);
        await closedPromise;
      }
    },
  };

  return new Promise((resolve, reject) => {
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      const parsed = parseSttMessage(event.data);
      if (!parsed) return;
      switch (parsed.type) {
        case 'begin':
          begun = true;
          resolve(connection);
          break;
        case 'partial':
          if (parsed.turn > lastTurn) handlers.onPartial(parsed.text);
          break;
        case 'turn':
          if (parsed.turn <= lastTurn) break;
          lastTurn = parsed.turn;
          handlers.onUtterance(parsed.utterance, parsed.speaker);
          break;
        case 'error':
          lastError = new SttError(parsed.code, parsed.message);
          break;
        case 'terminated':
          break;
      }
    });

    socket.addEventListener('close', (event) => {
      closed = true;
      resolveClosed();
      const error =
        closing && !lastError
          ? null
          : (lastError ?? new SttError(event.code, event.reason || 'The speech to text connection closed.'));
      if (!begun) {
        reject(error ?? new SttError(event.code, 'Closed before it started.'));
        return;
      }
      handlers.onClose(error);
    });
  });
}
