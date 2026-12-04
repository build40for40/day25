export interface Brief {
  purpose: string;
  outcome: string;
  context: string;
  agenda: string[];
}

export interface BriefResult extends Brief {
  purposeStated: boolean;
  outcomeStated: boolean;
}

export interface Utterance {
  text: string;
  startMs: number;
  endMs: number;
}

/** Each judgment is the probability, from 0 to 1, that the answer is yes. */
export interface Judgments {
  towardsOutcome: number;
  onAgenda: number | null;
  smallTalk: number;
  steeringBack: number;
}

export type Verdict = 'on' | 'off' | 'unsure';
