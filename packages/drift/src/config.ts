export interface DriftConfig {
  yesAbove: number;
  noBelow: number;
  /** An unsure check counts as back on track when towardsOutcome or onAgenda is above this and small talk isn't a yes. */
  recoverLeanAbove: number;
  windowMs: number;
  /** The shorter window checks judge once the room is in Drifting, Warning or Pineapple. */
  recoveryWindowMs: number;
  windowMaxWords: number;
  checkMinNewWords: number;
  checkEveryMs: number;
  maxChecks: number;
  briefMinNewWords: number;
  briefMinIntervalMs: number;
  briefNudgeAfterMs: number;
  /** Start with Claude's purpose and outcome, flags or not, once briefing speech has run this long. */
  briefFallbackMs: number;
  confirmMs: number;
  driftAfterOffChecks: number;
  freeDriftMs: number;
  warningMs: number;
  repeatMs: number;
  recoverChecks: number;
  meetingCapMs: number;
  idleStopMs: number;
  roomCalls: boolean;
  /** A spoken "pineapple" only calls drift in a sentence this short, made of nothing but the word and interjections. */
  roomCallMaxWords: number;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const defaultConfig: DriftConfig = {
  yesAbove: 0.7,
  noBelow: 0.3,
  recoverLeanAbove: 0.5,
  windowMs: 45 * SECOND,
  recoveryWindowMs: 30 * SECOND,
  windowMaxWords: 400,
  checkMinNewWords: 25,
  checkEveryMs: 20 * SECOND,
  maxChecks: 250,
  briefMinNewWords: 15,
  briefMinIntervalMs: 5 * SECOND,
  briefNudgeAfterMs: 5 * MINUTE,
  briefFallbackMs: 2 * MINUTE,
  confirmMs: 10 * SECOND,
  driftAfterOffChecks: 2,
  freeDriftMs: 45 * SECOND,
  warningMs: 60 * SECOND,
  repeatMs: 60 * SECOND,
  recoverChecks: 1,
  meetingCapMs: 30 * MINUTE,
  idleStopMs: 10 * MINUTE,
  roomCalls: true,
  roomCallMaxWords: 4,
};
