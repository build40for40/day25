import { defaultConfig, type DriftConfig } from './config';
import type { BriefResult, Judgments, Utterance, Verdict } from './types';

export type Stage =
  | 'idle'
  | 'briefing'
  | 'confirming'
  | 'onTrack'
  | 'drifting'
  | 'warning'
  | 'pineapple'
  | 'ended';

export type MachineEvent =
  | { type: 'utterance'; utterance: Utterance; nowMs: number }
  | { type: 'briefResult'; result: BriefResult; nowMs: number }
  | { type: 'checkResult'; judgments: Judgments; verdict: Verdict; nowMs: number }
  | { type: 'tick'; nowMs: number }
  | { type: 'click'; button: string; nowMs: number };

export type Effect =
  | { type: 'requestBrief'; transcript: string }
  | { type: 'requestCheck'; recent: Utterance[] }
  | { type: 'markPineapple' };

export interface MachineState {
  stage: Stage;
}

export interface Step {
  state: MachineState;
  effects: Effect[];
}

export function initialState(): MachineState {
  return { stage: 'idle' };
}

export function step(
  _state: MachineState,
  _event: MachineEvent,
  _config: DriftConfig = defaultConfig,
): Step {
  throw new Error('Not built yet');
}
