import type {
  ApiError,
  BriefRequest,
  BriefResponse,
  CheckRequest,
  CheckResponse,
  SessionRequest,
  SessionResponse,
} from '../api-types';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}

async function post<Req, Res>(route: string, body: Req, signal?: AbortSignal): Promise<Res> {
  const response = await fetch(`${import.meta.env.BASE_URL}api/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as ApiError | null;
    throw new ApiFailure(response.status, failure?.error ?? response.statusText);
  }
  return (await response.json()) as Res;
}

export const startSession = (signal?: AbortSignal) =>
  post<SessionRequest, SessionResponse>('session', {}, signal);

export const requestBrief = (body: BriefRequest, signal?: AbortSignal) =>
  post<BriefRequest, BriefResponse>('brief', body, signal);

export const requestCheck = (body: CheckRequest, signal?: AbortSignal) =>
  post<CheckRequest, CheckResponse>('check', body, signal);
