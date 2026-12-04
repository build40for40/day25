import { defaultConfig, type DriftConfig } from './config';
import { backOnTrack, verdictFor } from './truth';
import type { Brief, BriefResult, Judgments, Utterance, Verdict } from './types';
import { callsPineapple, countWords, recentWindow, saysLetsGo, type Heard } from './words';

export type Stage =
  | 'idle'
  | 'briefing'
  | 'confirming'
  | 'onTrack'
  | 'drifting'
  | 'warning'
  | 'pineapple'
  | 'ended';

export type Button = 'start' | 'lockIn' | 'edit' | 'go' | 'stop';

export type MachineEvent =
  | { type: 'utterance'; utterance: Utterance; nowMs: number }
  | { type: 'briefResult'; result: BriefResult; nowMs: number }
  | { type: 'briefFailed'; nowMs: number }
  /** `verdict` overrides the truth table when given. */
  | { type: 'checkResult'; judgments: Judgments; verdict?: Verdict; nowMs: number }
  | { type: 'checkFailed'; nowMs: number }
  | { type: 'tick'; nowMs: number }
  | { type: 'click'; button: Button; nowMs: number }
  | BriefClick;

/** `pasteBrief` locks a brief from Briefing or Confirming. `updateBrief` swaps it mid meeting and clears the drift. */
export interface BriefClick {
  type: 'click';
  button: 'pasteBrief' | 'updateBrief';
  brief: Brief;
  nowMs: number;
}

export interface PineappleMark {
  atMs: number;
  recent: Utterance[];
  judgments: Judgments | null;
  verdict: Verdict | null;
}

export type Effect =
  | { type: 'requestBrief'; transcript: string }
  | { type: 'requestCheck'; brief: Brief; recent: Utterance[] }
  | ({ type: 'markPineapple' } & PineappleMark)
  | { type: 'showPineapple'; atMs: number; repeat: boolean; calledByRoom: boolean };

export type EndReason = 'stop' | 'cap' | 'idle';

export interface MeetingStats {
  pineapples: number;
  calledByRoom: number;
  /** Time spent in Warning plus Pineapple, up to the last stage change. `view` adds the current stretch. */
  territoryMs: number;
  checks: number;
  marks: PineappleMark[];
}

interface DriftClock {
  elapsedMs: number;
  runningSinceMs: number | null;
}

export interface MachineState {
  stage: Stage;
  startedAtMs: number;
  stageSinceMs: number;
  lastSpeechMs: number;
  briefing: Utterance[];
  briefWordsPending: number;
  briefInFlight: boolean;
  lastBriefRequestMs: number | null;
  briefSpeechSinceMs: number | null;
  lockRequested: boolean;
  draft: BriefResult | null;
  nudge: boolean;
  brief: Brief | null;
  confirmUntilMs: number;
  transcript: Heard[];
  checkWordsPending: number;
  checkInFlight: boolean;
  staleCheck: boolean;
  lastCheckRequestMs: number;
  lastJudgments: Judgments | null;
  lastVerdict: Verdict | null;
  onStreak: number;
  offStreak: number;
  clock: DriftClock;
  pineappleShownAtMs: number | null;
  stats: MeetingStats;
  endedAtMs: number | null;
  endReason: EndReason | null;
}

export interface Step {
  state: MachineState;
  effects: Effect[];
}

const GOAL_STAGES: readonly Stage[] = ['onTrack', 'drifting', 'warning', 'pineapple'];
const DRIFT_STAGES: readonly Stage[] = ['drifting', 'warning', 'pineapple'];
const TERRITORY: readonly Stage[] = ['warning', 'pineapple'];

export function initialState(): MachineState {
  return {
    stage: 'idle',
    startedAtMs: 0,
    stageSinceMs: 0,
    lastSpeechMs: 0,
    briefing: [],
    briefWordsPending: 0,
    briefInFlight: false,
    lastBriefRequestMs: null,
    briefSpeechSinceMs: null,
    lockRequested: false,
    draft: null,
    nudge: false,
    brief: null,
    confirmUntilMs: 0,
    transcript: [],
    checkWordsPending: 0,
    checkInFlight: false,
    staleCheck: false,
    lastCheckRequestMs: 0,
    lastJudgments: null,
    lastVerdict: null,
    onStreak: 0,
    offStreak: 0,
    clock: { elapsedMs: 0, runningSinceMs: null },
    pineappleShownAtMs: null,
    stats: { pineapples: 0, calledByRoom: 0, territoryMs: 0, checks: 0, marks: [] },
    endedAtMs: null,
    endReason: null,
  };
}

export function isGoalLocked(stage: Stage): boolean {
  return GOAL_STAGES.includes(stage);
}

export function step(state: MachineState, event: MachineEvent, config: DriftConfig = defaultConfig): Step {
  if (state.stage === 'ended') return { state, effects: [] };

  const s: MachineState = { ...state, clock: { ...state.clock }, stats: { ...state.stats } };
  const fx: Effect[] = [];
  const now = event.nowMs;

  if (s.stage === 'idle') {
    if (event.type === 'click' && event.button === 'start') {
      s.stage = 'briefing';
      s.startedAtMs = now;
      s.stageSinceMs = now;
      s.lastSpeechMs = now;
    }
    return { state: s, effects: fx };
  }

  const endAt = Math.min(s.startedAtMs + config.meetingCapMs, s.lastSpeechMs + config.idleStopMs);
  if (now >= endAt) {
    passTime(s, endAt, fx, config);
    end(s, endAt, endAt === s.startedAtMs + config.meetingCapMs ? 'cap' : 'idle');
    return { state: s, effects: fx };
  }
  passTime(s, now, fx, config);

  switch (event.type) {
    case 'click':
      click(s, event, fx, config);
      break;
    case 'utterance':
      hear(s, event.utterance, now, fx, config);
      break;
    case 'briefResult':
      s.briefInFlight = false;
      if (s.stage !== 'briefing') break;
      s.draft = event.result;
      if ((event.result.purposeStated && event.result.outcomeStated) || s.lockRequested || fallbackDue(s, now, config)) {
        confirm(s, event.result, now, config);
      } else {
        settleBriefing(s, now, fx, config);
      }
      break;
    case 'briefFailed':
      s.briefInFlight = false;
      if (s.stage === 'briefing') settleBriefing(s, now, fx, config);
      break;
    case 'checkResult': {
      const stale = s.staleCheck;
      s.checkInFlight = false;
      s.staleCheck = false;
      if (!isGoalLocked(s.stage)) break;
      if (!stale) judge(s, event.verdict ?? verdictFor(event.judgments, config), event.judgments, now, fx, config);
      settleChecks(s, now, fx, config);
      break;
    }
    case 'checkFailed':
      s.checkInFlight = false;
      s.staleCheck = false;
      if (isGoalLocked(s.stage)) settleChecks(s, now, fx, config);
      break;
    case 'tick':
      if (s.stage === 'briefing' && !s.briefInFlight && fallbackDue(s, now, config)) confirm(s, s.draft!, now, config);
      if (s.stage === 'briefing') settleBriefing(s, now, fx, config);
      if (isGoalLocked(s.stage)) settleChecks(s, now, fx, config);
      break;
  }

  return { state: s, effects: fx };
}

function click(
  s: MachineState,
  event: Extract<MachineEvent, { type: 'click' }>,
  fx: Effect[],
  config: DriftConfig,
): void {
  const now = event.nowMs;
  switch (event.button) {
    case 'stop':
      end(s, now, 'stop');
      return;
    case 'lockIn':
      if (s.stage === 'briefing') lockIn(s, now, fx, config);
      return;
    case 'pasteBrief':
      if (s.stage === 'briefing' || s.stage === 'confirming') confirm(s, event.brief, now, config);
      return;
    case 'updateBrief':
      if (isGoalLocked(s.stage)) updateBrief(s, event.brief, now, fx);
      return;
    case 'go':
      if (s.stage === 'confirming') lockGoal(s, now);
      return;
    case 'edit':
      if (s.stage === 'confirming') {
        s.stage = 'briefing';
        s.stageSinceMs = now;
        s.brief = null;
        s.nudge = false;
        s.briefSpeechSinceMs = null;
      }
      return;
    case 'start':
      return;
  }
}

function hear(s: MachineState, utterance: Utterance, now: number, fx: Effect[], config: DriftConfig): void {
  const words = countWords(utterance.text);
  if (words === 0) return;
  s.lastSpeechMs = now;

  if (s.stage === 'briefing' || s.stage === 'confirming') {
    s.briefSpeechSinceMs ??= now;
    s.briefing = [...s.briefing, utterance];
    s.briefWordsPending += words;
    if (s.stage === 'confirming') {
      if (saysLetsGo(utterance.text)) lockGoal(s, now);
    } else if (saysLetsGo(utterance.text)) {
      lockIn(s, now, fx, config);
    } else {
      settleBriefing(s, now, fx, config);
    }
    return;
  }

  s.transcript = [...s.transcript, { utterance, heardAtMs: now }];
  s.checkWordsPending += words;
  const called = config.roomCalls && callsPineapple(utterance.text, config.roomCallMaxWords);
  if (called && s.stage !== 'pineapple') roomCallsPineapple(s, now, fx, config);
  settleChecks(s, now, fx, config);
}

function lockIn(s: MachineState, now: number, fx: Effect[], config: DriftConfig): void {
  if (s.briefing.length === 0 && !s.draft) {
    s.nudge = true;
    return;
  }
  s.lockRequested = true;
  settleBriefing(s, now, fx, config);
}

function settleBriefing(s: MachineState, now: number, fx: Effect[], config: DriftConfig): void {
  if (s.briefInFlight) return;
  if (s.lockRequested && s.draft && s.briefWordsPending === 0) {
    confirm(s, s.draft, now, config);
    return;
  }
  const due = s.lockRequested ? s.briefWordsPending > 0 || !s.draft : s.briefWordsPending >= config.briefMinNewWords;
  const rested = s.lastBriefRequestMs === null || now - s.lastBriefRequestMs >= config.briefMinIntervalMs;
  if (!due || !rested || s.briefing.length === 0) return;

  s.briefInFlight = true;
  s.lastBriefRequestMs = now;
  s.briefWordsPending = 0;
  fx.push({ type: 'requestBrief', transcript: s.briefing.map((u) => u.text).join('\n') });
}

function fallbackDue(s: MachineState, now: number, config: DriftConfig): boolean {
  return (
    s.draft !== null &&
    s.draft.purpose.trim() !== '' &&
    s.draft.outcome.trim() !== '' &&
    s.briefSpeechSinceMs !== null &&
    now - s.briefSpeechSinceMs >= config.briefFallbackMs
  );
}

function copyBrief(brief: Brief): Brief {
  return { purpose: brief.purpose, outcome: brief.outcome, context: brief.context, agenda: [...brief.agenda] };
}

function confirm(s: MachineState, brief: Brief, now: number, config: DriftConfig): void {
  s.stage = 'confirming';
  s.stageSinceMs = now;
  s.brief = copyBrief(brief);
  s.confirmUntilMs = now + config.confirmMs;
  s.lockRequested = false;
  s.nudge = false;
}

function lockGoal(s: MachineState, at: number): void {
  s.stage = 'onTrack';
  s.stageSinceMs = at;
  s.briefing = [];
  s.briefWordsPending = 0;
  s.briefSpeechSinceMs = null;
  s.draft = null;
  s.lastCheckRequestMs = at;
  s.checkWordsPending = 0;
  s.lastJudgments = null;
  s.lastVerdict = null;
  s.onStreak = 0;
  s.offStreak = 0;
}

function updateBrief(s: MachineState, brief: Brief, now: number, fx: Effect[]): void {
  s.brief = copyBrief(brief);
  s.staleCheck = s.checkInFlight;
  s.lastVerdict = null;
  enterStage(s, 'onTrack', now, fx);
}

function settleChecks(s: MachineState, now: number, fx: Effect[], config: DriftConfig): void {
  if (s.checkInFlight || !s.brief || s.checkWordsPending === 0) return;
  if (s.stats.checks >= config.maxChecks) return;
  const due = s.checkWordsPending >= config.checkMinNewWords || now - s.lastCheckRequestMs >= config.checkEveryMs;
  if (!due) return;

  s.checkInFlight = true;
  s.lastCheckRequestMs = now;
  s.checkWordsPending = 0;
  s.stats.checks += 1;
  const windowMs = DRIFT_STAGES.includes(s.stage)
    ? config.recoveryWindowMs
    : Math.min(config.windowMs, now - s.stageSinceMs);
  fx.push({ type: 'requestCheck', brief: s.brief, recent: windowAt(s, now, config, windowMs) });
}

function judge(
  s: MachineState,
  verdict: Verdict,
  judgments: Judgments,
  now: number,
  fx: Effect[],
  config: DriftConfig,
): void {
  s.lastJudgments = judgments;
  s.lastVerdict = verdict;
  const recovering = backOnTrack(judgments, verdict, config);
  if (verdict === 'off') {
    s.onStreak = 0;
    s.offStreak += 1;
  } else if (recovering) {
    s.offStreak = 0;
    s.onStreak += 1;
  }

  if (s.stage === 'onTrack') {
    if (s.offStreak >= config.driftAfterOffChecks) enterStage(s, 'drifting', now, fx);
    return;
  }

  if (verdict === 'off') {
    if (s.clock.runningSinceMs === null) s.clock.runningSinceMs = now;
    return;
  }

  pauseClock(s, now);
  if (recovering && s.onStreak >= config.recoverChecks) enterStage(s, 'onTrack', now, fx);
}

function roomCallsPineapple(s: MachineState, now: number, fx: Effect[], config: DriftConfig): void {
  const mark: PineappleMark = {
    atMs: now,
    recent: windowAt(s, now, config, config.windowMs),
    judgments: s.lastJudgments,
    verdict: s.lastVerdict,
  };
  s.stats.marks = [...s.stats.marks, mark];
  s.stats.calledByRoom += 1;
  fx.push({ type: 'markPineapple', ...mark });
  enterStage(s, 'pineapple', now, fx, true);
}

function enterStage(s: MachineState, stage: Stage, at: number, fx: Effect[], calledByRoom = false): void {
  if (TERRITORY.includes(s.stage)) s.stats.territoryMs += at - s.stageSinceMs;
  s.stage = stage;
  s.stageSinceMs = at;
  s.onStreak = 0;
  s.offStreak = 0;
  s.clock = { elapsedMs: 0, runningSinceMs: s.lastVerdict === 'off' ? at : null };
  if (stage === 'pineapple') {
    s.stats.pineapples += 1;
    s.pineappleShownAtMs = at;
    fx.push({ type: 'showPineapple', atMs: at, repeat: false, calledByRoom });
  }
}

function pauseClock(s: MachineState, now: number): void {
  if (s.clock.runningSinceMs === null) return;
  s.clock = { elapsedMs: s.clock.elapsedMs + now - s.clock.runningSinceMs, runningSinceMs: null };
}

function clockElapsed(clock: DriftClock, now: number): number {
  return clock.elapsedMs + (clock.runningSinceMs === null ? 0 : now - clock.runningSinceMs);
}

function passTime(s: MachineState, until: number, fx: Effect[], config: DriftConfig): void {
  if (s.stage === 'briefing' && until - s.stageSinceMs >= config.briefNudgeAfterMs) s.nudge = true;
  if (s.stage === 'confirming' && until >= s.confirmUntilMs) lockGoal(s, s.confirmUntilMs);

  while (DRIFT_STAGES.includes(s.stage) && s.clock.runningSinceMs !== null) {
    const limit =
      s.stage === 'drifting' ? config.freeDriftMs : s.stage === 'warning' ? config.warningMs : config.repeatMs;
    if (clockElapsed(s.clock, until) < limit) return;
    const crossedAt = s.clock.runningSinceMs + limit - s.clock.elapsedMs;
    if (s.stage === 'drifting') {
      // A late tick starts the warning now, so the room always gets its full countdown before a pineapple.
      enterStage(s, 'warning', until, fx);
    } else if (s.stage === 'warning') {
      enterStage(s, 'pineapple', crossedAt, fx);
    } else {
      s.clock = { elapsedMs: 0, runningSinceMs: crossedAt };
      s.pineappleShownAtMs = crossedAt;
      fx.push({ type: 'showPineapple', atMs: crossedAt, repeat: true, calledByRoom: false });
    }
  }
}

function end(s: MachineState, at: number, reason: EndReason): void {
  if (TERRITORY.includes(s.stage)) s.stats.territoryMs += at - s.stageSinceMs;
  s.stage = 'ended';
  s.stageSinceMs = at;
  s.endedAtMs = at;
  s.endReason = reason;
  s.briefing = [];
  s.briefInFlight = false;
  s.checkInFlight = false;
  s.staleCheck = false;
  s.clock = { elapsedMs: 0, runningSinceMs: null };
}

function windowAt(s: MachineState, now: number, config: DriftConfig, windowMs: number): Utterance[] {
  return recentWindow(s.transcript, now, windowMs, config.windowMaxWords);
}

export interface View {
  stage: Stage;
  elapsedMs: number;
  meetingLeftMs: number;
  /** Time left before the pineapple lights, only in Warning. */
  countdownMs: number | null;
  confirmLeftMs: number | null;
  territoryMs: number;
  checksLeft: number;
  nudge: boolean;
}

export function view(state: MachineState, nowMs: number, config: DriftConfig = defaultConfig): View {
  const until = state.endedAtMs ?? nowMs;
  const elapsedMs = state.stage === 'idle' ? 0 : until - state.startedAtMs;
  const inTerritory = TERRITORY.includes(state.stage);
  return {
    stage: state.stage,
    elapsedMs,
    meetingLeftMs: Math.max(0, config.meetingCapMs - elapsedMs),
    countdownMs:
      state.stage === 'warning' ? Math.max(0, config.warningMs - clockElapsed(state.clock, nowMs)) : null,
    confirmLeftMs: state.stage === 'confirming' ? Math.max(0, state.confirmUntilMs - nowMs) : null,
    territoryMs: state.stats.territoryMs + (inTerritory ? until - state.stageSinceMs : 0),
    checksLeft: Math.max(0, config.maxChecks - state.stats.checks),
    nudge: state.nudge,
  };
}
