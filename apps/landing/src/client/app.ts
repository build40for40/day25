import {
  type Brief,
  type BriefResult,
  defaultConfig,
  type Effect,
  type Judgments,
  type MachineEvent,
  type MachineState,
  initialState,
  step,
  type Utterance,
  view,
} from '@day25/drift';
import { ApiFailure, requestBrief, requestCheck, startSession } from './api';
import { type Listening, ListeningError, primeAudio, startListening } from './audio';
import { chime, shouldChime } from './chime';
import { createFakeFeed, type DebugPanel, type FakeFeed, type FeedOptions, fakeBrief, fakeJudgments, line, mountDebug, type Tone } from './debug';
import {
  briefFromText,
  type LogEntry,
  type Model,
  mountUi,
  type Notice,
  type NoticeAction,
  transcriptFile,
  transcriptFilename,
} from './ui';

const TICK_MS = 250;
const BRIEF_TROUBLE_AFTER = 2;
const CHECK_TROUBLE_AFTER = 3;
const FAKE_LATENCY_MS = 500;

interface Meeting {
  controller: AbortController;
  startedAt: Date;
  listening: Listening | null;
  log: LogEntry[];
  briefFailures: number;
  checkFailures: number;
}

/** Real time, unless debug mode speeds it up or skips ahead. */
class Clock {
  private realBase = performance.now();
  private virtualBase = 0;
  private rate = 1;

  now(): number {
    return this.virtualBase + (performance.now() - this.realBase) * this.rate;
  }

  speed(): number {
    return this.rate;
  }

  setSpeed(rate: number): void {
    this.virtualBase = this.now();
    this.realBase = performance.now();
    this.rate = rate;
  }

  skip(ms: number): void {
    this.virtualBase += ms;
  }
}

function errorText(err: unknown): string {
  if (err instanceof ListeningError && err.kind === 'mic-denied') {
    return "Pineapple can't hear a thing. Allow the microphone in your browser settings, then try again.";
  }
  if (err instanceof ListeningError || err instanceof ApiFailure) return err.message;
  return 'Something went sideways. Give it another go.';
}

export function startApp(root: HTMLElement): void {
  const doc = root.ownerDocument;
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  const usingMic = !debug || params.get('debug') === 'mic';
  const clock = new Clock();
  const feed: FakeFeed | null = usingMic ? null : createFakeFeed(clock);

  let machine: MachineState = initialState();
  let meeting: Meeting | null = null;
  let interim = '';
  let busy: string | null = null;
  let notice: Notice | null = null;
  let pastePending = false;
  let endNote: string | null = null;
  let tick: ReturnType<typeof setInterval> | undefined;
  let fakeJudgesOn = !usingMic;
  let lastError: string | null = null;
  let autoplayTimer: ReturnType<typeof setTimeout> | undefined;

  const ui = mountUi(doc, {
    start: () => void start(),
    lockIn: () => dispatch({ type: 'click', button: 'lockIn', nowMs: clock.now() }),
    paste: (text) => void paste(text),
    edit: () => dispatch({ type: 'click', button: 'edit', nowMs: clock.now() }),
    updateBrief: (brief) => dispatch({ type: 'click', button: 'updateBrief', brief, nowMs: clock.now() }),
    go: () => dispatch({ type: 'click', button: 'go', nowMs: clock.now() }),
    stop: () => dispatch({ type: 'click', button: 'stop', nowMs: clock.now() }),
    notice: (action) => void onNotice(action),
    download,
    again,
  });

  const panel: DebugPanel | null = debug
    ? mountDebug(
        doc,
        {
          say: (tone) => feed?.say(line(tone)),
          setSpeed: (speed) => {
            clock.setSpeed(speed);
            render();
          },
          skip: (ms) => {
            clock.skip(ms);
            dispatch({ type: 'tick', nowMs: clock.now() });
          },
          autoplay,
          fakeJudges: (on) => {
            fakeJudgesOn = on;
            render();
          },
          fail: (kind) => feed?.fail(kind),
        },
        usingMic,
      )
    : null;

  function model(): Model {
    const now = clock.now();
    return {
      stage: machine.stage,
      view: view(machine, now, defaultConfig),
      brief: machine.brief,
      heard: machine.briefing.map((u) => u.text),
      interim,
      busy,
      lockPending: machine.lockRequested,
      pastePending,
      briefTrouble: (meeting?.briefFailures ?? 0) >= BRIEF_TROUBLE_AFTER,
      checkTrouble: (meeting?.checkFailures ?? 0) >= CHECK_TROUBLE_AFTER,
      notice,
      stats: machine.stats,
      endReason: machine.endReason,
      endNote,
    };
  }

  function render(): void {
    const m = model();
    ui.render(m);
    panel?.render({
      state: machine,
      view: m.view,
      speed: clock.speed(),
      fakeJudges: fakeJudgesOn,
      usingMic,
      lastError,
    });
  }

  function dispatch(event: MachineEvent): void {
    const m = meeting;
    const before = machine.stage;
    const result = step(machine, event, defaultConfig);
    machine = result.state;
    let flash = false;
    if (m) {
      for (const effect of result.effects) flash = runEffect(m, effect) || flash;
      if (before === 'confirming' && machine.stage === 'onTrack') {
        m.log.push({ atMs: machine.stageSinceMs - machine.startedAtMs, kind: 'locked', text: '' });
      }
      if (before !== 'ended' && machine.stage === 'ended') ended(m);
    }
    render();
    if (shouldChime(before, machine.stage)) chime();
    if (flash) ui.flashPineapple();
  }

  function runEffect(m: Meeting, effect: Effect): boolean {
    switch (effect.type) {
      case 'requestBrief':
        void judgeBrief(m, effect.transcript);
        return false;
      case 'requestCheck':
        void judgeDrift(m, effect.brief, effect.recent);
        return false;
      case 'markPineapple':
        m.log.push({
          atMs: effect.atMs - machine.startedAtMs,
          kind: 'roomPineapple',
          text: describeMark(effect.judgments, effect.verdict),
        });
        return false;
      case 'showPineapple':
        if (!effect.repeat && !effect.calledByRoom) {
          m.log.push({ atMs: effect.atMs - machine.startedAtMs, kind: 'pineapple', text: '' });
        }
        return true;
    }
  }

  function fake<T>(value: () => T): Promise<T> {
    return new Promise((resolve) => setTimeout(() => resolve(value()), FAKE_LATENCY_MS));
  }

  async function judgeBrief(m: Meeting, transcript: string): Promise<void> {
    let result: BriefResult;
    try {
      result = fakeJudgesOn
        ? await fake(() => fakeBrief(transcript))
        : await requestBrief({ transcript }, m.controller.signal);
    } catch (err) {
      if (meeting !== m || m.controller.signal.aborted) return;
      m.briefFailures += 1;
      lastError = `brief: ${errorText(err)}`;
      dispatch({ type: 'briefFailed', nowMs: clock.now() });
      return;
    }
    if (meeting !== m) return;
    m.briefFailures = 0;
    dispatch({ type: 'briefResult', result, nowMs: clock.now() });
  }

  async function judgeDrift(m: Meeting, brief: Brief, recent: Utterance[]): Promise<void> {
    let judgments: Judgments;
    try {
      judgments = fakeJudgesOn
        ? await fake(() => fakeJudgments(recent))
        : (await requestCheck({ brief, recent }, m.controller.signal)).judgments;
    } catch (err) {
      if (meeting !== m || m.controller.signal.aborted) return;
      m.checkFailures += 1;
      lastError = `check: ${errorText(err)}`;
      dispatch({ type: 'checkFailed', nowMs: clock.now() });
      return;
    }
    if (meeting !== m) return;
    m.checkFailures = 0;
    dispatch({ type: 'checkResult', judgments, nowMs: clock.now() });
  }

  function listeningOptions(m: Meeting, offsetMs: number): FeedOptions {
    return {
      offsetMs,
      onUtterance: (utterance) => {
        if (meeting !== m || machine.stage === 'idle') return;
        interim = '';
        const now = clock.now();
        m.log.push({ atMs: now - machine.startedAtMs, kind: 'said', text: utterance.text });
        dispatch({ type: 'utterance', utterance, nowMs: now });
      },
      onInterim: (text) => {
        if (meeting !== m) return;
        interim = text;
        render();
      },
      onError: (error) => listeningFailed(m, error),
    };
  }

  async function listen(m: Meeting, offsetMs: number): Promise<Listening> {
    const options = listeningOptions(m, offsetMs);
    if (feed) return feed.listen(options);
    return startListening({
      ...options,
      connect: async () => {
        const session = await startSession(m.controller.signal);
        return { token: session.token, wsUrl: session.websocketUrl };
      },
    });
  }

  async function start(): Promise<void> {
    if (busy || machine.stage !== 'idle') return;
    // Always unlock audio in the click, so the drift chime plays in ?debug too.
    primeAudio();
    notice = null;
    busy = 'Warming up the mic. Allow it if your browser asks.';
    const m: Meeting = {
      controller: new AbortController(),
      startedAt: new Date(),
      listening: null,
      log: [],
      briefFailures: 0,
      checkFailures: 0,
    };
    meeting = m;
    render();
    try {
      m.listening = await listen(m, 0);
    } catch (err) {
      if (meeting !== m) return;
      meeting = null;
      busy = null;
      notice = { text: errorText(err) };
      lastError = `start: ${errorText(err)}`;
      render();
      return;
    }
    if (meeting !== m) {
      void m.listening.stop();
      return;
    }
    busy = null;
    m.startedAt = new Date();
    dispatch({ type: 'click', button: 'start', nowMs: clock.now() });
    tick = setInterval(() => dispatch({ type: 'tick', nowMs: clock.now() }), TICK_MS);
  }

  function listeningFailed(m: Meeting, error: ListeningError): void {
    if (meeting !== m || machine.stage === 'ended' || machine.stage === 'idle') return;
    lastError = `listening: ${error.kind}`;
    interim = '';
    if (error.resumable) {
      notice = { text: 'The mic dropped out. Pineapple is deaf until you resume.', action: 'resume' };
    } else if (error.kind === 'session-expired' || error.kind === 'out-of-credit') {
      endNote =
        error.kind === 'out-of-credit'
          ? 'The transcription credit ran out, so Pineapple had to stop. Sorry about that.'
          : 'Thirty minutes, done. Pineapple clocks off at half an hour.';
      dispatch({ type: 'click', button: 'stop', nowMs: clock.now() });
      return;
    } else {
      notice = { text: 'Lost the line to the transcriber, so Pineapple stopped listening.', action: 'reconnect' };
    }
    render();
  }

  async function onNotice(action: NoticeAction): Promise<void> {
    const m = meeting;
    if (!m || busy) return;
    if (usingMic) primeAudio();
    if (action === 'resume') {
      try {
        await m.listening?.resume();
        if (meeting === m && m.listening?.state === 'listening') notice = null;
      } catch (err) {
        if (meeting !== m) return;
        if (err instanceof ListeningError && !err.resumable) return;
        notice = { text: errorText(err), action: 'resume' };
      }
      render();
      return;
    }

    busy = 'Reconnecting';
    notice = { text: 'Reconnecting to the transcriber.' };
    render();
    await m.listening?.stop();
    try {
      const listening = await listen(m, clock.now() - machine.startedAtMs);
      if (meeting !== m || machine.stage === 'ended') {
        void listening.stop();
      } else {
        m.listening = listening;
        notice = null;
      }
    } catch (err) {
      if (meeting === m) notice = { text: errorText(err), action: 'reconnect' };
    }
    busy = null;
    render();
  }

  async function paste(text: string): Promise<void> {
    const m = meeting;
    if (!m || pastePending) return;
    pastePending = true;
    render();
    let brief: Brief;
    try {
      const result = fakeJudgesOn ? briefFromText(text) : await requestBrief({ transcript: text }, m.controller.signal);
      brief = result.purpose && result.outcome ? result : briefFromText(text);
    } catch (err) {
      if (m.controller.signal.aborted) return;
      lastError = `paste: ${errorText(err)}`;
      brief = briefFromText(text);
    }
    if (meeting !== m) return;
    pastePending = false;
    dispatch({ type: 'click', button: 'pasteBrief', brief, nowMs: clock.now() });
  }

  function ended(m: Meeting): void {
    clearInterval(tick);
    autoplay(null);
    interim = '';
    busy = null;
    notice = null;
    pastePending = false;
    m.controller.abort();
    void m.listening?.stop();
    m.log.push({
      atMs: (machine.endedAtMs ?? clock.now()) - machine.startedAtMs,
      kind: 'ended',
      text: machine.endReason === 'cap' ? 'Time cap' : machine.endReason === 'idle' ? 'Stopped, it went quiet' : 'Meeting ended',
    });
  }

  function download(): void {
    const m = meeting;
    if (!m) return;
    const file = transcriptFile({
      startedAt: m.startedAt,
      lengthMs: view(machine, clock.now(), defaultConfig).elapsedMs,
      brief: machine.brief,
      stats: machine.stats,
      log: m.log,
    });
    const url = URL.createObjectURL(new Blob([file], { type: 'text/plain;charset=utf-8' }));
    const a = doc.createElement('a');
    a.href = url;
    a.download = transcriptFilename(m.startedAt);
    doc.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function again(): void {
    meeting = null;
    machine = initialState();
    endNote = null;
    notice = null;
    lastError = null;
    render();
  }

  function autoplay(tone: Tone | null): void {
    clearTimeout(autoplayTimer);
    if (!tone || !feed) return;
    const next = () => {
      feed.say(line(tone));
      autoplayTimer = setTimeout(next, 6000 / clock.speed());
    };
    next();
  }

  render();
}

function describeMark(judgments: Judgments | null, verdict: string | null): string {
  if (!judgments) return '(no check yet)';
  const p = (n: number | null) => (n === null ? 'n/a' : n.toFixed(2));
  return `(last check ${verdict ?? 'unsure'}: towardsOutcome ${p(judgments.towardsOutcome)}, onAgenda ${p(judgments.onAgenda)}, smallTalk ${p(judgments.smallTalk)}, steeringBack ${p(judgments.steeringBack)})`;
}
