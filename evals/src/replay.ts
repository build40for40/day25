import {
  defaultConfig,
  initialState,
  recentWindow,
  step,
  type Brief,
  type DriftConfig,
  type Effect,
  type Judgments,
  type MachineEvent,
  type MachineState,
  type Stage,
  type Utterance,
  type Verdict,
  verdictFor,
} from '@day25/drift';

export type JudgeAnswer = Judgments & { verdict?: Verdict };
export type Judge = (brief: Brief, recent: Utterance[]) => Promise<JudgeAnswer>;

export interface Episode {
  kind: 'warning' | 'pineapple';
  atMs: number;
  calledByRoom: boolean;
  window: Utterance[];
  judgments: Judgments | null;
  verdict: Verdict | null;
}

export interface ReplayResult {
  episodes: Episode[];
  stages: { stage: Stage; atMs: number }[];
  checks: number;
  checkLog: { atMs: number; verdict: Verdict }[];
  failedChecks: number;
  verdicts: Record<Verdict, number>;
  pineapples: number;
  calledByRoom: number;
  territoryMs: number;
  durationMs: number;
}

export interface ReplayOptions {
  config?: Partial<DriftConfig>;
  judgeLatencyMs?: number;
  tickMs?: number;
}

export const replayConfig: DriftConfig = {
  ...defaultConfig,
  meetingCapMs: Number.POSITIVE_INFINITY,
  idleStopMs: Number.POSITIVE_INFINITY,
  maxChecks: Number.POSITIVE_INFINITY,
  roomCalls: false,
};

interface Pending {
  at: number;
  event: MachineEvent;
}

const DRIFT_STAGES: readonly Stage[] = ['drifting', 'warning', 'pineapple'];

export async function replay(
  utterances: Utterance[],
  brief: Brief,
  judge: Judge,
  options: ReplayOptions = {},
): Promise<ReplayResult> {
  const config = { ...replayConfig, ...options.config };
  const latency = options.judgeLatencyMs ?? 2000;
  const tickMs = options.tickMs ?? 5000;

  let state: MachineState = initialState();
  let now = 0;
  const inbox: { pending: Pending | null } = { pending: null };
  let failedChecks = 0;
  const verdicts: Record<Verdict, number> = { on: 0, off: 0, unsure: 0 };
  const episodes: Episode[] = [];
  const stages: { stage: Stage; atMs: number }[] = [];
  const checkLog: { atMs: number; verdict: Verdict }[] = [];
  const checkRequests: Promise<void>[] = [];

  const send = (event: MachineEvent) => {
    const before = state.stage;
    const result = step(state, event, config);
    state = result.state;
    if (state.stage !== before) stages.push({ stage: state.stage, atMs: state.stageSinceMs });
    for (const effect of result.effects) handle(effect, event.nowMs);
    if (state.stage !== before && (state.stage === 'warning' || state.stage === 'pineapple')) {
      const alreadyLogged = state.stage === 'pineapple' && episodes.at(-1)?.atMs === state.stageSinceMs;
      if (!alreadyLogged) record(state.stage, state.stageSinceMs, false);
    }
  };

  const record = (kind: 'warning' | 'pineapple', atMs: number, calledByRoom: boolean) => {
    episodes.push({
      kind,
      atMs,
      calledByRoom,
      window: recentWindow(state.transcript, atMs, config.windowMs, config.windowMaxWords),
      judgments: state.lastJudgments,
      verdict: state.lastVerdict,
    });
  };

  const handle = (effect: Effect, at: number) => {
    if (effect.type === 'showPineapple' && effect.calledByRoom) {
      const last = episodes.at(-1);
      if (last?.kind === 'pineapple' && last.atMs === effect.atMs) last.calledByRoom = true;
      else record('pineapple', effect.atMs, true);
    }
    if (effect.type !== 'requestCheck') return;
    const request = judge(effect.brief, effect.recent).then(
      ({ verdict: given, ...judgments }) => {
        const verdict = given ?? verdictFor(judgments, config);
        inbox.pending = { at: at + latency, event: { type: 'checkResult', judgments, verdict: given, nowMs: at + latency } };
        verdicts[verdict] += 1;
        checkLog.push({ atMs: at, verdict });
      },
      () => {
        failedChecks += 1;
        inbox.pending = { at: at + latency, event: { type: 'checkFailed', nowMs: at + latency } };
      },
    );
    checkRequests.push(request);
  };

  const settle = async () => {
    await Promise.all(checkRequests.splice(0));
  };

  const advanceTo = async (until: number) => {
    await settle();
    for (;;) {
      const due = inbox.pending && inbox.pending.at <= until ? inbox.pending : null;
      const driftActive = DRIFT_STAGES.includes(state.stage);
      const nextTick = driftActive ? now + tickMs : Number.POSITIVE_INFINITY;
      const target = Math.min(due?.at ?? Number.POSITIVE_INFINITY, nextTick, until);
      if (target < now) break;
      if (due && due.at === target) {
        inbox.pending = null;
        now = target;
        send(due.event);
        await settle();
        continue;
      }
      if (target === until) {
        now = until;
        break;
      }
      now = target;
      send({ type: 'tick', nowMs: now });
      await settle();
    }
  };

  send({ type: 'click', button: 'start', nowMs: 0 });
  send({ type: 'click', button: 'pasteBrief', brief, nowMs: 0 });
  await advanceTo(config.confirmMs);

  const offset = config.confirmMs;
  let lastEnd = offset;
  for (const utterance of utterances) {
    const arrival = offset + utterance.endMs;
    await advanceTo(arrival);
    send({
      type: 'utterance',
      utterance: { ...utterance, startMs: offset + utterance.startMs, endMs: arrival },
      nowMs: arrival,
    });
    lastEnd = arrival;
  }
  await advanceTo(lastEnd + latency);
  send({ type: 'click', button: 'stop', nowMs: lastEnd + latency });

  return {
    episodes,
    stages,
    checkLog,
    checks: state.stats.checks,
    failedChecks,
    verdicts,
    pineapples: state.stats.pineapples,
    calledByRoom: state.stats.calledByRoom,
    territoryMs: state.stats.territoryMs,
    durationMs: lastEnd - offset,
  };
}
