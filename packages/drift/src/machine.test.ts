import { describe, expect, it } from 'vitest';
import { defaultConfig, type DriftConfig } from './config';
import { initialState, step, view, type Button, type Effect, type MachineEvent, type MachineState } from './machine';
import type { Brief, BriefResult, Judgments } from './types';

const S = 1000;
const MIN = 60 * S;

const brief: Brief = {
  purpose: 'Pick the launch name',
  outcome: 'One name everyone signs off on',
  context: 'Sparkling water brand',
  agenda: ['Recap', 'Vote'],
};

const ON: Judgments = { towardsOutcome: 0.9, onAgenda: 0.9, smallTalk: 0.1, steeringBack: 0.1 };
const OFF: Judgments = { towardsOutcome: 0.1, onAgenda: 0.1, smallTalk: 0.9, steeringBack: 0.1 };
const UNSURE: Judgments = { towardsOutcome: 0.5, onAgenda: 0.5, smallTalk: 0.5, steeringBack: 0.5 };

function words(n: number, word = 'chat'): string {
  return Array.from({ length: n }, () => word).join(' ');
}

const say = (text: string, nowMs: number): MachineEvent => ({
  type: 'utterance',
  utterance: { text, startMs: nowMs - 1000, endMs: nowMs },
  nowMs,
});
const tick = (nowMs: number): MachineEvent => ({ type: 'tick', nowMs });
const click = (button: Button, nowMs: number): MachineEvent => ({ type: 'click', button, nowMs });
const paste = (nowMs: number): MachineEvent => ({ type: 'click', button: 'pasteBrief', brief, nowMs });
const checked = (judgments: Judgments, nowMs: number): MachineEvent => ({ type: 'checkResult', judgments, nowMs });
const briefed = (result: Partial<BriefResult>, nowMs: number): MachineEvent => ({
  type: 'briefResult',
  result: { ...brief, purposeStated: true, outcomeStated: true, ...result },
  nowMs,
});

class Meeting {
  state: MachineState = initialState();
  effects: Effect[] = [];

  constructor(readonly config: DriftConfig = defaultConfig) {}

  send(...events: MachineEvent[]): Effect[] {
    const fx: Effect[] = [];
    for (const event of events) {
      const result = step(this.state, event, this.config);
      this.state = result.state;
      fx.push(...result.effects);
    }
    this.effects.push(...fx);
    return fx;
  }

  get stage() {
    return this.state.stage;
  }
}

function lockedMeeting(config?: DriftConfig): Meeting {
  const m = new Meeting(config);
  m.send(click('start', 0), paste(1 * S), click('go', 2 * S));
  return m;
}

function drifting(at: number, config?: DriftConfig): Meeting {
  const m = lockedMeeting(config);
  m.send(say(words(25), at), checked(OFF, at));
  return m;
}

const types = (fx: Effect[]) => fx.map((e) => e.type);

describe('idle', () => {
  it('ignores everything until Start', () => {
    const m = new Meeting();
    m.send(say(words(30), 1 * S), tick(2 * S), paste(3 * S), click('stop', 4 * S));
    expect(m.stage).toBe('idle');
    expect(m.effects).toEqual([]);
  });

  it('starts briefing on Start', () => {
    const m = new Meeting();
    m.send(click('start', 5 * S));
    expect(m.stage).toBe('briefing');
    expect(m.state.startedAtMs).toBe(5 * S);
  });
});

describe('briefing', () => {
  it('asks for a brief once 15 new words arrive, with the whole transcript', () => {
    const m = new Meeting();
    m.send(click('start', 0));
    expect(m.send(say(words(14, 'hello'), 1 * S))).toEqual([]);
    expect(m.send(say('world', 2 * S))).toEqual([
      { type: 'requestBrief', transcript: `${words(14, 'hello')}\nworld` },
    ]);
  });

  it('keeps one brief request in flight', () => {
    const m = new Meeting();
    m.send(click('start', 0), say(words(15), 1 * S));
    expect(m.send(say(words(15), 10 * S), tick(11 * S))).toEqual([]);
    expect(types(m.send(briefed({ purposeStated: false }, 12 * S)))).toEqual(['requestBrief']);
  });

  it('waits 5 s between brief requests, then catches up on a tick', () => {
    const m = new Meeting();
    m.send(click('start', 0), say(words(15), 1 * S), { type: 'briefFailed', nowMs: 2 * S });
    expect(m.send(say(words(15), 3 * S))).toEqual([]);
    expect(types(m.send(tick(6 * S)))).toEqual(['requestBrief']);
  });

  it('moves to Confirming when purpose and outcome are stated', () => {
    const m = new Meeting();
    m.send(click('start', 0), say(words(15), 1 * S), briefed({}, 3 * S));
    expect(m.stage).toBe('confirming');
    expect(m.state.brief).toEqual(brief);
  });

  it('stays in Briefing when the outcome is missing', () => {
    const m = new Meeting();
    m.send(click('start', 0), say(words(15), 1 * S), briefed({ outcomeStated: false }, 3 * S));
    expect(m.stage).toBe('briefing');
  });

  it('moves to Confirming with a pasted brief', () => {
    const m = new Meeting();
    m.send(click('start', 0), paste(1 * S));
    expect(m.stage).toBe('confirming');
    expect(m.state.brief).toEqual(brief);
  });

  it('locks in on "pineapple, let\'s go" by asking for a brief and taking whatever comes back', () => {
    const m = new Meeting();
    m.send(click('start', 0), say('We need a name.', 1 * S));
    expect(types(m.send(say("Pineapple, let's go", 2 * S)))).toEqual(['requestBrief']);
    m.send(briefed({ outcomeStated: false }, 4 * S));
    expect(m.stage).toBe('confirming');
  });

  it('locks in straight away with the last brief when nothing new was said', () => {
    const m = new Meeting();
    m.send(click('start', 0), say(words(15), 1 * S), briefed({ purposeStated: false }, 2 * S));
    expect(m.send(click('lockIn', 3 * S))).toEqual([]);
    expect(m.stage).toBe('confirming');
  });

  it('waits for the brief in flight when Lock in is clicked', () => {
    const m = new Meeting();
    m.send(click('start', 0), say(words(15), 1 * S), click('lockIn', 2 * S));
    expect(m.stage).toBe('briefing');
    m.send(briefed({ purposeStated: false, outcomeStated: false }, 3 * S));
    expect(m.stage).toBe('confirming');
  });

  it('nudges on Lock in with nothing said', () => {
    const m = new Meeting();
    m.send(click('start', 0), click('lockIn', 1 * S));
    expect(m.stage).toBe('briefing');
    expect(m.state.nudge).toBe(true);
  });

  it('nudges after 5 minutes with no brief', () => {
    const m = new Meeting();
    m.send(click('start', 0), say('hi', 1 * S), tick(5 * MIN - 1));
    expect(m.state.nudge).toBe(false);
    m.send(tick(5 * MIN));
    expect(m.state.nudge).toBe(true);
  });
});

describe('confirming', () => {
  it('starts the meeting after 10 s', () => {
    const m = new Meeting();
    m.send(click('start', 0), paste(1 * S), tick(10 * S));
    expect(m.stage).toBe('confirming');
    expect(view(m.state, 10 * S).confirmLeftMs).toBe(1 * S);
    m.send(tick(11 * S));
    expect(m.stage).toBe('onTrack');
  });

  it('starts the meeting on Go', () => {
    const m = new Meeting();
    m.send(click('start', 0), paste(1 * S), click('go', 2 * S));
    expect(m.stage).toBe('onTrack');
  });

  it('goes back to Briefing on Edit', () => {
    const m = new Meeting();
    m.send(click('start', 0), paste(1 * S), click('edit', 2 * S), tick(20 * S));
    expect(m.stage).toBe('briefing');
    expect(m.state.brief).toBeNull();
  });
});

describe('check cadence', () => {
  it('asks for a check once 25 new words arrive, with the brief and the window', () => {
    const m = lockedMeeting();
    expect(m.send(say(words(24), 5 * S))).toEqual([]);
    const fx = m.send(say('more', 6 * S));
    expect(fx).toHaveLength(1);
    expect(fx[0]).toMatchObject({ type: 'requestCheck', brief });
    expect(fx[0]?.type === 'requestCheck' && fx[0].recent.map((u) => u.text)).toEqual([words(24), 'more']);
  });

  it('checks every 20 s while speech continues', () => {
    const m = lockedMeeting();
    m.send(say('a few words', 10 * S));
    expect(m.send(tick(21 * S))).toEqual([]);
    expect(types(m.send(tick(22 * S)))).toEqual(['requestCheck']);
  });

  it('does not check without new speech', () => {
    const m = lockedMeeting();
    expect(m.send(tick(30 * S), tick(60 * S))).toEqual([]);
  });

  it('keeps one check in flight', () => {
    const m = lockedMeeting();
    m.send(say(words(25), 5 * S));
    expect(m.send(say(words(25), 6 * S), tick(40 * S))).toEqual([]);
    expect(types(m.send(checked(ON, 41 * S)))).toEqual(['requestCheck']);
  });

  it('frees the slot when a check fails', () => {
    const m = lockedMeeting();
    m.send(say(words(25), 5 * S), say(words(25), 6 * S));
    expect(types(m.send({ type: 'checkFailed', nowMs: 7 * S }))).toEqual(['requestCheck']);
  });

  it('only sends the last 90 s', () => {
    const m = lockedMeeting();
    m.send(say('early', 5 * S), say(words(25), 100 * S));
    const request = m.effects.find((e) => e.type === 'requestCheck');
    expect(request?.type === 'requestCheck' && request.recent.map((u) => u.text)).toEqual([words(25)]);
  });

  it('stops checking at the check cap', () => {
    const m = lockedMeeting({ ...defaultConfig, maxChecks: 1 });
    m.send(say(words(25), 5 * S), checked(ON, 6 * S));
    expect(m.send(say(words(25), 7 * S))).toEqual([]);
    expect(view(m.state, 7 * S, m.config).checksLeft).toBe(0);
  });
});

describe('grace period', () => {
  it('moves to Drifting on an off-topic check', () => {
    expect(drifting(10 * S).stage).toBe('drifting');
  });

  it('clears Drifting with one on-topic check', () => {
    const m = drifting(10 * S);
    m.send(checked(ON, 20 * S));
    expect(m.stage).toBe('onTrack');
  });

  it('warns after 45 s of drift with a 90 s countdown', () => {
    const m = drifting(10 * S);
    m.send(tick(54 * S));
    expect(m.stage).toBe('drifting');
    m.send(tick(55 * S));
    expect(m.stage).toBe('warning');
    expect(view(m.state, 85 * S).countdownMs).toBe(60 * S);
  });

  it('lights the pineapple 90 s into the warning', () => {
    const m = drifting(10 * S);
    m.send(tick(55 * S));
    const fx = m.send(tick(145 * S));
    expect(m.stage).toBe('pineapple');
    expect(fx).toEqual([{ type: 'showPineapple', atMs: 145 * S, repeat: false, calledByRoom: false }]);
    expect(m.state.stats.pineapples).toBe(1);
  });

  it('shows the pineapple again every 60 s without counting it again', () => {
    const m = drifting(10 * S);
    m.send(tick(145 * S));
    const fx = m.send(tick(265 * S));
    expect(fx).toEqual([
      { type: 'showPineapple', atMs: 205 * S, repeat: true, calledByRoom: false },
      { type: 'showPineapple', atMs: 265 * S, repeat: true, calledByRoom: false },
    ]);
    expect(m.state.stats.pineapples).toBe(1);
  });

  it('runs every stage it passed on one late tick', () => {
    const m = drifting(10 * S);
    m.send(tick(150 * S));
    expect(m.stage).toBe('pineapple');
    expect(m.state.stageSinceMs).toBe(145 * S);
  });

  it('needs two on-topic checks in a row to clear Warning', () => {
    const m = drifting(10 * S);
    m.send(tick(60 * S), checked(ON, 61 * S), checked(OFF, 62 * S), checked(ON, 63 * S));
    expect(m.stage).toBe('warning');
    m.send(checked(ON, 64 * S));
    expect(m.stage).toBe('onTrack');
  });

  it('needs two on-topic checks in a row to clear the pineapple', () => {
    const m = drifting(10 * S);
    m.send(tick(150 * S), checked(ON, 151 * S));
    expect(m.stage).toBe('pineapple');
    m.send(checked(ON, 152 * S));
    expect(m.stage).toBe('onTrack');
  });

  it('holds the stage and pauses the timer on an unsure check', () => {
    const m = drifting(10 * S);
    m.send(checked(UNSURE, 30 * S), tick(200 * S));
    expect(m.stage).toBe('drifting');
    m.send(checked(OFF, 200 * S), tick(224 * S));
    expect(m.stage).toBe('drifting');
    m.send(tick(225 * S));
    expect(m.stage).toBe('warning');
  });

  it('lets an unsure check sit between two on-topic checks', () => {
    const m = drifting(10 * S);
    m.send(tick(60 * S), checked(ON, 61 * S), checked(UNSURE, 62 * S), checked(ON, 63 * S));
    expect(m.stage).toBe('onTrack');
  });

  it('starts the timers from scratch next time', () => {
    const m = drifting(10 * S);
    m.send(tick(40 * S), checked(ON, 41 * S), checked(OFF, 50 * S), tick(94 * S));
    expect(m.stage).toBe('drifting');
    m.send(tick(95 * S));
    expect(m.stage).toBe('warning');
  });

  it('takes the verdict from the event when given', () => {
    const m = lockedMeeting();
    m.send(say(words(25), 5 * S), { type: 'checkResult', judgments: ON, verdict: 'off', nowMs: 6 * S });
    expect(m.stage).toBe('drifting');
  });
});

describe('spoken pineapple', () => {
  it('lights the pineapple, counts it as called by the room and marks the moment', () => {
    const m = lockedMeeting();
    m.send(say(words(25), 5 * S), checked(ON, 6 * S));
    const fx = m.send(say('Okay, pineapple!', 10 * S));
    expect(m.stage).toBe('pineapple');
    expect(fx[0]).toEqual({
      type: 'markPineapple',
      atMs: 10 * S,
      recent: [expect.objectContaining({ text: words(25) }), expect.objectContaining({ text: 'Okay, pineapple!' })],
      judgments: ON,
      verdict: 'on',
    });
    expect(fx[1]).toEqual({ type: 'showPineapple', atMs: 10 * S, repeat: false, calledByRoom: true });
    expect(m.state.stats).toMatchObject({ pineapples: 1, calledByRoom: 1 });
    expect(m.state.stats.marks).toHaveLength(1);
  });

  it('ignores the word when room calls are turned off', () => {
    const m = lockedMeeting({ ...defaultConfig, roomCalls: false });
    const fx = m.send(say('Pineapple is the app we are building', 10 * S));
    expect(m.stage).toBe('onTrack');
    expect(fx.some((effect) => effect.type === 'markPineapple')).toBe(false);
    expect(m.state.stats.calledByRoom).toBe(0);
  });

  it('does nothing when the pineapple is already lit', () => {
    const m = drifting(10 * S);
    m.send(tick(150 * S));
    const fx = m.send(say('pineapple', 151 * S));
    expect(types(fx)).not.toContain('markPineapple');
    expect(m.state.stats).toMatchObject({ pineapples: 1, calledByRoom: 0 });
  });

  it('means nothing before the goal is locked', () => {
    const m = new Meeting();
    m.send(click('start', 0), say('pineapple', 1 * S));
    expect(m.stage).toBe('briefing');
    expect(m.state.stats.pineapples).toBe(0);
  });
});

describe('limits and stats', () => {
  it('ends at the 30 minute cap', () => {
    const m = lockedMeeting();
    for (let t = 1 * MIN; t < 30 * MIN; t += 1 * MIN) m.send(say('still talking', t));
    m.send(tick(31 * MIN));
    expect(m.stage).toBe('ended');
    expect(m.state).toMatchObject({ endReason: 'cap', endedAtMs: 30 * MIN });
  });

  it('ends after 10 minutes with no speech', () => {
    const m = lockedMeeting();
    m.send(say('hi', 1 * MIN), tick(11 * MIN - 1));
    expect(m.stage).toBe('onTrack');
    m.send(tick(11 * MIN));
    expect(m.state).toMatchObject({ stage: 'ended', endReason: 'idle' });
  });

  it('ends on Stop from any stage', () => {
    const m = new Meeting();
    m.send(click('start', 0), click('stop', 1 * S));
    expect(m.state).toMatchObject({ stage: 'ended', endReason: 'stop' });
  });

  it('lets the eval runner lift the caps', () => {
    const m = lockedMeeting({ ...defaultConfig, meetingCapMs: Infinity, idleStopMs: Infinity });
    m.send(tick(3 * 60 * MIN));
    expect(m.stage).toBe('onTrack');
  });

  it('ignores everything once ended', () => {
    const m = lockedMeeting();
    m.send(click('stop', 5 * S));
    expect(m.send(say('pineapple', 6 * S), checked(OFF, 7 * S))).toEqual([]);
    expect(m.stage).toBe('ended');
  });

  it('counts time in Warning and Pineapple', () => {
    const m = drifting(10 * S);
    m.send(tick(55 * S));
    expect(view(m.state, 100 * S).territoryMs).toBe(45 * S);
    m.send(tick(150 * S), checked(ON, 160 * S), checked(ON, 165 * S), click('stop', 200 * S));
    expect(m.state.stats).toMatchObject({ pineapples: 1, calledByRoom: 0, territoryMs: 110 * S });
    expect(view(m.state, 999 * S).territoryMs).toBe(110 * S);
  });

  it('counts territory up to the stop when stopped mid pineapple', () => {
    const m = drifting(10 * S);
    m.send(tick(150 * S), click('stop', 170 * S));
    expect(m.state.stats.territoryMs).toBe(115 * S);
  });
});
