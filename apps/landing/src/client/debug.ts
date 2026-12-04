import {
  answer,
  type BriefResult,
  type Judgments,
  type MachineState,
  type Utterance,
  type View,
} from '@day25/drift';
import { type Listening, ListeningError, type ListeningErrorKind, type ListeningOptions, type ListeningState } from './audio';

export type Tone = 'brief' | 'on' | 'off' | 'chat' | 'pineapple' | 'letsGo';

const LINES: Record<Tone, string[]> = {
  brief: [
    "Right, today we're here to pick the name for the spring campaign for the sparkling water client.",
    "We're done when we've got one name everyone signs off on, plus a runner up in case legal says no.",
  ],
  on: [
    'I still think Fizz Theory is the strongest name on the shortlist, it works on the can too.',
    'Legal cleared Bright Side this morning, so that one is still in the running for the campaign.',
    'Can we vote on the top two names now and see where everyone lands on it?',
    "The client said they want something playful, so I'd drop the more serious options from the list.",
    'So Fizz Theory first and Bright Side as the runner up, does everyone sign off on that?',
  ],
  off: [
    'Did anyone catch the match last night? That second half was absolutely mental.',
    'We really need to sort out the coffee machine on the third floor, it has been broken for weeks.',
    "Speaking of which, who's organising the Christmas party this year, are we doing the boat again?",
    'My train was cancelled twice this morning, I swear the whole line is held together with tape.',
    'Has anyone tried that new ramen place round the corner? The queue was out the door at lunch.',
  ],
  chat: [
    'Ha, yeah, my cat did exactly the same thing this morning, knocked the whole mug over.',
    "Anyway how was everyone's weekend, did you get away in the end or stay in London?",
    'Oh that sounds lovely, I have always wanted to go to Lisbon, how was the weather?',
  ],
  pineapple: ['Okay, pineapple. Can we get back to the names please?'],
  letsGo: ["Pineapple, let's go."],
};

const NEXT: Record<Tone, number> = { brief: 0, on: 0, off: 0, chat: 0, pineapple: 0, letsGo: 0 };

export function line(tone: Tone): string {
  const lines = LINES[tone];
  const text = lines[NEXT[tone] % lines.length]!;
  NEXT[tone] += 1;
  return text;
}

const toneOf = new Map<string, Tone>(
  (Object.entries(LINES) as [Tone, string[]][]).flatMap(([tone, lines]) => lines.map((text) => [text, tone] as const)),
);

export function fakeBrief(transcript: string): BriefResult {
  const [purposeLine, outcomeLine] = LINES.brief;
  const purposeStated = transcript.includes(purposeLine!);
  const outcomeStated = transcript.includes(outcomeLine!);
  return {
    purpose: purposeStated ? 'Pick the name for the spring campaign' : '',
    outcome: outcomeStated ? 'One name everyone signs off on, plus a runner up' : '',
    context: purposeStated ? 'The client is a sparkling water brand.' : '',
    agenda: purposeStated ? ['Recap the shortlist', 'Vote on the top two', 'Agree a runner up'] : [],
    purposeStated,
    outcomeStated,
  };
}

/** Judges the latest line it recognises, so the debug buttons steer the verdict. Unknown lines are unsure. */
export function fakeJudgments(recent: Utterance[]): Judgments {
  const tone = [...recent].reverse().map((u) => toneOf.get(u.text)).find((t) => t && t !== 'pineapple');
  switch (tone) {
    case 'on':
    case 'brief':
      return { towardsOutcome: 0.92, onAgenda: null, smallTalk: 0.05, steeringBack: 0.1 };
    case 'off':
      return { towardsOutcome: 0.08, onAgenda: null, smallTalk: 0.4, steeringBack: 0.05 };
    case 'chat':
      return { towardsOutcome: 0.2, onAgenda: null, smallTalk: 0.93, steeringBack: 0.05 };
    default:
      return { towardsOutcome: 0.5, onAgenda: null, smallTalk: 0.5, steeringBack: 0.5 };
  }
}

export type FeedOptions = Omit<ListeningOptions, 'connect'>;

export interface FakeFeed {
  listen(options: FeedOptions): Promise<Listening>;
  say(text: string): void;
  fail(kind: ListeningErrorKind): void;
}

const ERROR_TEXT: Record<ListeningErrorKind, string> = {
  unsupported: "This browser can't share its microphone.",
  'mic-denied': 'Pineapple needs the microphone. Allow it in your browser settings.',
  'no-mic': "Couldn't find a microphone.",
  'mic-lost': 'The microphone stopped.',
  'audio-suspended': 'Audio paused, probably for a call or Siri.',
  'session-expired': "Time's up: meetings stop at 30 minutes.",
  'out-of-credit': "The transcription credit has run out, so Pineapple can't listen right now.",
  connection: 'Lost the connection to the transcriber.',
};

const FAKE_SPEAKERS = ['A', 'B', 'A', 'C'];

/** Stands in for the mic and AssemblyAI: `say` types a line out as live words, then finalises it. */
export function createFakeFeed(clock: { now(): number; speed(): number }): FakeFeed {
  let options: FeedOptions | null = null;
  let state: ListeningState = 'stopped';
  let startAt = 0;
  let failNextStart: ListeningErrorKind | null = null;
  const queue: string[] = [];
  let speaking = false;
  let lines = 0;

  const setState = (next: ListeningState) => {
    state = next;
    options?.onStateChange?.(next);
  };

  function speakNext(): void {
    if (speaking || state !== 'listening' || !options) return;
    const text = queue.shift();
    if (!text) return;
    speaking = true;
    const words = text.split(/\s+/);
    const startMs = clock.now() - startAt;
    let shown = 0;
    const perWordMs = () => Math.max(8, 220 / clock.speed());
    const next = () => {
      if (state !== 'listening' || !options) {
        speaking = false;
        return;
      }
      shown += 1;
      if (shown < words.length) {
        options.onInterim?.(words.slice(0, shown).join(' '));
        setTimeout(next, perWordMs());
        return;
      }
      options.onUtterance({ text, startMs, endMs: clock.now() - startAt }, FAKE_SPEAKERS[lines++ % FAKE_SPEAKERS.length] ?? null);
      options.onInterim?.('');
      speaking = false;
      speakNext();
    };
    setTimeout(next, perWordMs());
  }

  return {
    async listen(next) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (failNextStart) {
        const kind = failNextStart;
        failNextStart = null;
        throw new ListeningError(kind, ERROR_TEXT[kind]);
      }
      options = next;
      startAt = clock.now() - (next.offsetMs ?? 0);
      setState('listening');
      return {
        get state() {
          return state;
        },
        async resume() {
          if (state === 'interrupted') {
            setState('listening');
            speakNext();
          }
        },
        async stop() {
          queue.length = 0;
          setState('stopped');
        },
      };
    },
    say(text) {
      queue.push(text);
      speakNext();
    },
    fail(kind) {
      if (state === 'stopped') {
        failNextStart = kind;
        return;
      }
      const error = new ListeningError(kind, ERROR_TEXT[kind]);
      setState(error.resumable ? 'interrupted' : 'stopped');
      options?.onError?.(error);
    },
  };
}

export interface DebugHooks {
  say(tone: Tone): void;
  setSpeed(speed: number): void;
  skip(ms: number): void;
  autoplay(tone: Tone | null): void;
  fakeJudges(on: boolean): void;
  fail(kind: ListeningErrorKind): void;
}

export interface DebugInfo {
  state: MachineState;
  view: View;
  speed: number;
  fakeJudges: boolean;
  usingMic: boolean;
  lastError: string | null;
}

export interface DebugPanel {
  render(info: DebugInfo): void;
}

const SPEEDS = [1, 5, 20, 60];
const TONES: [Tone, string][] = [
  ['brief', 'Say brief line'],
  ['letsGo', '"Pineapple, let\'s go"'],
  ['on', 'On topic'],
  ['off', 'Off topic'],
  ['chat', 'Small talk'],
  ['pineapple', 'Say "pineapple"'],
];
const FAILURES: ListeningErrorKind[] = ['mic-denied', 'mic-lost', 'audio-suspended', 'connection', 'out-of-credit', 'session-expired'];

function judgmentLine(name: string, value: number | null): string {
  if (value === null) return `${name.padEnd(15)} n/a`;
  return `${name.padEnd(15)} ${value.toFixed(2)} (${answer(value)})`;
}

export function mountDebug(doc: Document, hooks: DebugHooks, usingMic: boolean): DebugPanel {
  const panel = doc.createElement('details');
  panel.className = 'debug';
  panel.open = true;
  panel.innerHTML = `<summary>Debug${usingMic ? ' (real mic)' : ' (fake transcript)'}</summary>`;

  const row = (label: string) => {
    const div = doc.createElement('div');
    div.className = 'row';
    const span = doc.createElement('span');
    span.textContent = label;
    div.append(span);
    panel.append(div);
    return div;
  };
  const button = (parent: HTMLElement, label: string, onClick: () => void) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', onClick);
    parent.append(b);
    return b;
  };

  if (!usingMic) {
    const say = row('Say:');
    for (const [tone, label] of TONES) button(say, label, () => hooks.say(tone));
    const auto = row('Autoplay:');
    const select = doc.createElement('select');
    for (const [value, label] of [['', 'none'], ['on', 'on topic'], ['off', 'off topic'], ['chat', 'small talk']]) {
      const option = doc.createElement('option');
      option.value = value!;
      option.textContent = label!;
      select.append(option);
    }
    select.addEventListener('change', () => hooks.autoplay((select.value || null) as Tone | null));
    auto.append(select);
  }

  const speed = row('Clock:');
  const speedButtons = SPEEDS.map((s) => button(speed, `${s}x`, () => hooks.setSpeed(s)));
  button(speed, '+30s', () => hooks.skip(30_000));
  button(speed, '+5 min', () => hooks.skip(5 * 60_000));

  const judges = row('Judges:');
  const fake = button(judges, 'fake', () => hooks.fakeJudges(true));
  const real = button(judges, 'real /brief and /check', () => hooks.fakeJudges(false));

  const fail = row('Break:');
  for (const kind of FAILURES) button(fail, kind, () => hooks.fail(kind));

  const out = doc.createElement('pre');
  panel.append(out);
  doc.body.append(panel);

  return {
    render({ state, view, speed: current, fakeJudges: fakeOn, lastError }) {
      speedButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i] === current)));
      fake.setAttribute('aria-pressed', String(fakeOn));
      real.setAttribute('aria-pressed', String(!fakeOn));
      const j = state.lastJudgments;
      const text = [
        `stage           ${state.stage}`,
        `elapsed         ${(view.elapsedMs / 1000).toFixed(1)}s   left ${(view.meetingLeftMs / 1000).toFixed(0)}s`,
        `countdown       ${view.countdownMs === null ? '-' : `${(view.countdownMs / 1000).toFixed(1)}s`}`,
        `confirm left    ${view.confirmLeftMs === null ? '-' : `${(view.confirmLeftMs / 1000).toFixed(1)}s`}`,
        `drift clock     ${(state.clock.elapsedMs / 1000).toFixed(1)}s ${state.clock.runningSinceMs === null ? 'paused' : 'running'}`,
        `on streak       ${state.onStreak}`,
        `checks          ${state.stats.checks} used, ${view.checksLeft} left, in flight ${state.checkInFlight}`,
        `brief           in flight ${state.briefInFlight}, lock requested ${state.lockRequested}, nudge ${view.nudge}`,
        `pineapples      ${state.stats.pineapples} (room ${state.stats.calledByRoom}), territory ${(view.territoryMs / 1000).toFixed(0)}s`,
        `verdict         ${state.lastVerdict ?? '-'}`,
        j ? judgmentLine('towardsOutcome', j.towardsOutcome) : 'judgments       -',
        ...(j
          ? [
              judgmentLine('onAgenda', j.onAgenda),
              judgmentLine('smallTalk', j.smallTalk),
              judgmentLine('steeringBack', j.steeringBack),
            ]
          : []),
        `draft           ${state.draft ? `${state.draft.purposeStated ? 'P' : '-'}${state.draft.outcomeStated ? 'O' : '-'} ${state.draft.purpose}` : '-'}`,
        `last error      ${lastError ?? '-'}`,
      ].join('\n');
      if (out.textContent !== text) out.textContent = text;
    },
  };
}
