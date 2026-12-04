import type { Utterance } from '@day25/drift';
import { STT_SAMPLE_RATE } from './pcm';
import { STT_URL, SttError, buildSttUrl, connectStt, type SttConnection } from './stt';
import workletUrl from './worklet.ts?worker&url';
import type { PcmProcessorOptions } from './worklet';

export type ListeningState = 'starting' | 'listening' | 'interrupted' | 'stopped';

/**
 * `resumable` errors clear with `resume()` from a click ("Click to resume").
 * The rest need a fresh token from /session and a new `startListening`.
 */
export type ListeningErrorKind =
  | 'unsupported'
  | 'mic-denied'
  | 'no-mic'
  | 'mic-lost'
  | 'audio-suspended'
  | 'session-expired'
  | 'out-of-credit'
  | 'connection';

const RESUMABLE: ReadonlySet<ListeningErrorKind> = new Set(['mic-lost', 'audio-suspended']);

export class ListeningError extends Error {
  readonly resumable: boolean;

  constructor(
    readonly kind: ListeningErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ListeningError';
    this.resumable = RESUMABLE.has(kind);
  }
}

export interface ListeningOptions {
  /**
   * Gets a transcription token, and optionally the WebSocket URL from /session.
   * Called only once the mic is granted, so no billed session opens while the browser is still asking.
   */
  connect(): Promise<{ token: string; wsUrl?: string }>;
  /** `speaker` is a label like "A", only for showing who spoke. Null when unknown. */
  onUtterance(utterance: Utterance, speaker: string | null): void;
  /** Live words for the turn in progress, and '' once that turn becomes an utterance. */
  onInterim?(text: string): void;
  onError?(error: ListeningError): void;
  onStateChange?(state: ListeningState): void;
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  /** Added to every utterance time, for a meeting that reconnects with a new session. */
  offsetMs?: number;
}

export interface Listening {
  readonly state: ListeningState;
  /** Call from a click. Gets a fresh mic and audio context after a resumable error. */
  resume(): Promise<void>;
  stop(): Promise<void>;
}

const CHUNK_MS = 100;
const MUTE_GRACE_MS = 3000;

let sharedContext: AudioContext | null = null;
const workletLoaded = new WeakMap<AudioContext, Promise<void>>();

function audioContext(): AudioContext {
  if (!sharedContext || sharedContext.state === 'closed') {
    sharedContext = new AudioContext({ latencyHint: 'interactive' });
  }
  return sharedContext;
}

/**
 * Call synchronously in the Start click, before any await, so Safari lets the
 * audio context run. `startListening` reuses the context it makes.
 */
export function primeAudio(): void {
  void audioContext().resume().catch(() => {});
}

/** The context `primeAudio` made, if any, so other sounds share its unlock. Never creates one. */
export function currentAudioContext(): AudioContext | null {
  return sharedContext && sharedContext.state !== 'closed' ? sharedContext : null;
}

function loadWorklet(context: AudioContext): Promise<void> {
  let loaded = workletLoaded.get(context);
  if (!loaded) {
    loaded = context.audioWorklet.addModule(workletUrl);
    loaded.catch(() => workletLoaded.delete(context));
    workletLoaded.set(context, loaded);
  }
  return loaded;
}

async function openMic(options: ListeningOptions): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new ListeningError('unsupported', "This browser can't share its microphone. Try Safari or Chrome over https.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: options.echoCancellation ?? false,
        noiseSuppression: options.noiseSuppression ?? false,
        autoGainControl: options.autoGainControl ?? true,
      },
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new ListeningError('mic-denied', 'Pineapple needs the microphone. Allow it in your browser settings.', { cause: err });
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new ListeningError('no-mic', "Couldn't find a microphone.", { cause: err });
    }
    throw new ListeningError('unsupported', "Couldn't start the microphone.", { cause: err });
  }
}

function sttFailure(error: SttError, started = true): ListeningError {
  if (error.code === 3008) return new ListeningError('session-expired', "Time's up: meetings stop at 30 minutes.", { cause: error });
  if (/insufficient funds|disabled|metronome/i.test(error.message)) {
    return new ListeningError('out-of-credit', "The transcription credit has run out, so Pineapple can't listen right now.", { cause: error });
  }
  const message = started ? 'Lost the connection to the transcriber.' : "Couldn't connect to the transcriber.";
  return new ListeningError('connection', message, { cause: error });
}

interface Gap {
  atAudioMs: number;
  gapMs: number;
}

interface MicGraph {
  stream: MediaStream;
  track: MediaStreamTrack;
  source: MediaStreamAudioSourceNode;
  node: AudioWorkletNode;
}

export async function startListening(options: ListeningOptions): Promise<Listening> {
  const startedAt = performance.now();
  let context = audioContext();
  void context.resume().catch(() => {});

  let state: ListeningState = 'starting';
  const setState = (next: ListeningState) => {
    if (next === state) return;
    state = next;
    options.onStateChange?.(next);
  };
  options.onStateChange?.(state);

  const outRate = Math.min(STT_SAMPLE_RATE, context.sampleRate);
  let stt: SttConnection | null = null;
  let mic: MicGraph | null = null;
  let wakeLock: WakeLockSentinel | null = null;
  let muteTimer: ReturnType<typeof setTimeout> | undefined;
  let leadMs: number | null = null;
  let sentAudioMs = 0;
  let interruptedAt: number | null = null;
  const gaps: Gap[] = [];

  const meetingMs = (audioMs: number) =>
    (options.offsetMs ?? 0) +
    (leadMs ?? 0) +
    audioMs +
    gaps.reduce((sum, gap) => (gap.atAudioMs <= audioMs ? sum + gap.gapMs : sum), 0);

  const fail = (error: ListeningError) => {
    if (state === 'stopped') return;
    if (error.resumable) {
      if (state === 'interrupted') return;
      interruptedAt = performance.now();
      stt?.forceEndpoint();
      setState('interrupted');
    } else {
      void teardown();
    }
    options.onError?.(error);
  };

  const sendPcm = (event: MessageEvent<Int16Array<ArrayBuffer>>) => {
    if (!stt || state !== 'listening') return;
    leadMs ??= performance.now() - startedAt;
    stt.send(event.data);
    sentAudioMs += (event.data.length / outRate) * 1000;
  };

  const onTrackEnded = () => fail(new ListeningError('mic-lost', 'The microphone stopped.'));
  const onTrackMute = () => {
    clearTimeout(muteTimer);
    muteTimer = setTimeout(() => {
      if (mic?.track.muted) fail(new ListeningError('mic-lost', 'The microphone went quiet.'));
    }, MUTE_GRACE_MS);
  };
  const onTrackUnmute = () => clearTimeout(muteTimer);

  const onContextState = () => {
    if (state === 'stopped' || state === 'starting') return;
    const current = context.state as AudioContextState | 'interrupted';
    if (current === 'running') {
      if (state === 'interrupted' && mic && mic.track.readyState === 'live' && !mic.track.muted) resumed();
      return;
    }
    if (current === 'closed') {
      fail(new ListeningError('audio-suspended', 'Audio stopped.'));
      return;
    }
    void context.resume().catch(() => {});
    fail(new ListeningError('audio-suspended', 'Audio paused, probably for a call or Siri.'));
  };

  async function buildGraph(): Promise<MicGraph> {
    const worklet = loadWorklet(context);
    const stream = await openMic(options);
    const track = stream.getAudioTracks()[0];
    try {
      if (!track) throw new ListeningError('no-mic', "Couldn't find a microphone.");
      await worklet;
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      throw err;
    }
    const source = context.createMediaStreamSource(stream);
    const processorOptions: PcmProcessorOptions = { outRate, chunkSamples: (outRate * CHUNK_MS) / 1000 };
    const node = new AudioWorkletNode(context, 'pcm16k', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions,
    });
    node.port.onmessage = sendPcm;
    source.connect(node);
    // Some browsers only pull a worklet that reaches the destination. It outputs silence.
    node.connect(context.destination);
    track.addEventListener('ended', onTrackEnded);
    track.addEventListener('mute', onTrackMute);
    track.addEventListener('unmute', onTrackUnmute);
    return { stream, track, source, node };
  }

  function dropGraph() {
    if (!mic) return;
    clearTimeout(muteTimer);
    mic.track.removeEventListener('ended', onTrackEnded);
    mic.track.removeEventListener('mute', onTrackMute);
    mic.track.removeEventListener('unmute', onTrackUnmute);
    mic.node.port.onmessage = null;
    mic.source.disconnect();
    mic.node.disconnect();
    mic.stream.getTracks().forEach((t) => t.stop());
    mic = null;
  }

  async function takeWakeLock() {
    if (wakeLock && !wakeLock.released) return;
    try {
      wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      wakeLock = null;
    }
  }

  const onVisibility = () => {
    if (document.visibilityState !== 'visible' || state === 'stopped') return;
    void takeWakeLock();
    if (state !== 'listening' || !mic) return;
    if (mic.track.readyState === 'ended') onTrackEnded();
    else if (context.state !== 'running') onContextState();
  };

  function resumed() {
    if (interruptedAt !== null) {
      gaps.push({ atAudioMs: sentAudioMs, gapMs: performance.now() - interruptedAt });
      interruptedAt = null;
    }
    setState('listening');
  }

  async function teardown() {
    if (state === 'stopped') return;
    setState('stopped');
    document.removeEventListener('visibilitychange', onVisibility);
    context.removeEventListener('statechange', onContextState);
    dropGraph();
    void wakeLock?.release().catch(() => {});
    wakeLock = null;
    if (context.state === 'running') void context.suspend().catch(() => {});
    await stt?.close();
  }

  let fromConnect = false;
  try {
    mic = await buildGraph();
    fromConnect = true;
    const { token, wsUrl } = await options.connect();
    fromConnect = false;
    const sttUrl = buildSttUrl(wsUrl ?? STT_URL, { token, sampleRate: outRate });
    stt = await connectStt(sttUrl, {
      onPartial: (text) => options.onInterim?.(text),
      onUtterance: (utterance, speaker) => {
        options.onUtterance(
          {
            text: utterance.text,
            startMs: Math.round(meetingMs(utterance.startMs)),
            endMs: Math.round(meetingMs(utterance.endMs)),
          },
          speaker,
        );
        options.onInterim?.('');
      },
      onClose: (error) => {
        if (error) fail(sttFailure(error));
      },
    }).catch((err: unknown) => {
      throw err instanceof SttError ? sttFailure(err, false) : err;
    });
  } catch (err) {
    dropGraph();
    state = 'stopped';
    options.onStateChange?.('stopped');
    throw err instanceof ListeningError || fromConnect
      ? err
      : new ListeningError('connection', "Couldn't start listening.", { cause: err });
  }

  context.addEventListener('statechange', onContextState);
  document.addEventListener('visibilitychange', onVisibility);
  void takeWakeLock();
  setState('listening');

  return {
    get state() {
      return state;
    },
    async resume() {
      if (state !== 'interrupted') return;
      if (!stt?.open) {
        const error = new ListeningError('connection', 'Lost the connection to the transcriber.');
        fail(error);
        throw error;
      }
      const previous = context;
      context = audioContext();
      void context.resume().catch(() => {});
      if (context !== previous) {
        previous.removeEventListener('statechange', onContextState);
        context.addEventListener('statechange', onContextState);
        if (context.sampleRate !== previous.sampleRate) {
          const error = new ListeningError('connection', 'The audio setup changed. Start again.');
          fail(error);
          throw error;
        }
      }
      dropGraph();
      try {
        mic = await buildGraph();
      } catch (err) {
        if (err instanceof ListeningError) options.onError?.(err);
        throw err;
      }
      if (state !== 'interrupted') {
        dropGraph();
        return;
      }
      void takeWakeLock();
      resumed();
    },
    stop: teardown,
  };
}
