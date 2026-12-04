import { defaultConfig, type DriftConfig } from './config';
import type { Judgments, Verdict } from './types';

export type Answer = 'yes' | 'no' | 'unsure';

type Thresholds = Pick<DriftConfig, 'yesAbove' | 'noBelow'>;

export function answer(probability: number, config: Thresholds = defaultConfig): Answer {
  if (probability > config.yesAbove) return 'yes';
  if (probability < config.noBelow) return 'no';
  return 'unsure';
}

export function verdictFor(judgments: Judgments, config: Thresholds = defaultConfig): Verdict {
  const towards = answer(judgments.towardsOutcome, config);
  const agenda = judgments.onAgenda === null ? null : answer(judgments.onAgenda, config);
  const smallTalk = answer(judgments.smallTalk, config);
  const steering = answer(judgments.steeringBack, config);

  const awayFromGoal = towards === 'no' && (agenda === null || agenda === 'no');
  if ((smallTalk === 'yes' || awayFromGoal) && steering !== 'yes') return 'off';
  if ((towards === 'yes' || agenda === 'yes') && smallTalk === 'no') return 'on';
  return 'unsure';
}
