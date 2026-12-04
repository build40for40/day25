import type { Brief, BriefResult, Judgments, Utterance } from '@day25/drift';

export type SessionRequest = Record<string, never>;

export interface SessionResponse {
  token: string;
  maxSessionSeconds: number;
  websocketUrl: string;
}

export interface BriefRequest {
  transcript: string;
}

export type BriefResponse = BriefResult;

export interface CheckRequest {
  brief: Brief;
  recent: Utterance[];
}

export interface CheckResponse {
  judgments: Judgments;
}

export interface ApiError {
  error: string;
}
