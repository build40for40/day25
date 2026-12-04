export interface DriftConfig {
  yesAbove: number;
  noBelow: number;
  windowMs: number;
  windowMaxWords: number;
  checkMinNewWords: number;
  checkEveryMs: number;
  maxChecks: number;
  briefMinNewWords: number;
  briefMinIntervalMs: number;
  briefNudgeAfterMs: number;
  confirmMs: number;
  freeDriftMs: number;
  warningMs: number;
  repeatMs: number;
  recoverChecksFromDrifting: number;
  recoverChecksFromWarning: number;
  meetingCapMs: number;
  idleStopMs: number;
  roomCalls: boolean;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const defaultConfig: DriftConfig = {
  yesAbove: 0.7,
  noBelow: 0.3,
  windowMs: 90 * SECOND,
  windowMaxWords: 400,
  checkMinNewWords: 25,
  checkEveryMs: 20 * SECOND,
  maxChecks: 250,
  briefMinNewWords: 15,
  briefMinIntervalMs: 5 * SECOND,
  briefNudgeAfterMs: 5 * MINUTE,
  confirmMs: 10 * SECOND,
  freeDriftMs: 45 * SECOND,
  warningMs: 90 * SECOND,
  repeatMs: 60 * SECOND,
  recoverChecksFromDrifting: 1,
  recoverChecksFromWarning: 2,
  meetingCapMs: 30 * MINUTE,
  idleStopMs: 10 * MINUTE,
  roomCalls: true,
};
