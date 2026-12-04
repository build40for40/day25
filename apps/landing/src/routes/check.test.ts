import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../env';
import { HttpError } from '../http';
import { check } from './check';

const env = { TYPESAFE_API_KEY: 'test-key' } as Env;
const body = {
  brief: { purpose: 'Pick the launch name', outcome: 'One name everyone signs off on', context: '', agenda: [] },
  recent: [{ text: 'I like Glug for the can.', startMs: 0, endMs: 2000 }],
};

const post = (payload: unknown) =>
  new Request('https://example.com/pineapple/api/check', {
    method: 'POST',
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });

const statusOf = (promise: Promise<Response>) =>
  promise.then(
    (response) => response.status,
    (err: unknown) => (err instanceof HttpError ? err.status : err),
  );

function answer(response: Response) {
  const fetch = vi.fn(async () => response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('POST /pineapple/api/check', () => {
  it('returns only the judgments', async () => {
    answer(
      Response.json({
        answers: {
          towardsOutcome: { type: 'noul', noul: 0.95 },
          smallTalk: { type: 'noul', noul: 0.02 },
          steeringBack: { type: 'noul', noul: 0.03 },
        },
      }),
    );

    const response = await check(post(body), env);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      judgments: { towardsOutcome: 0.95, onAgenda: null, smallTalk: 0.02, steeringBack: 0.03 },
    });
  });

  it('answers 503 when the TypeSafe key is missing', async () => {
    const fetch = answer(Response.json({}));
    expect(await statusOf(check(post(body), {} as Env))).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers 502 when TypeSafe fails', async () => {
    answer(new Response('{}', { status: 529 }));
    expect(await statusOf(check(post(body), env))).toBe(502);
  });

  it.each([
    ['a body that is not an object', []],
    ['a brief without an agenda', { ...body, brief: { purpose: 'x', outcome: 'y', context: '' } }],
    ['a blank brief', { ...body, brief: { ...body.brief, purpose: ' ', outcome: '' } }],
    ['an utterance without times', { ...body, recent: [{ text: 'hi' }] }],
    ['nothing said yet', { ...body, recent: [{ text: ' ', startMs: 0, endMs: 1 }] }],
  ])('answers 400 for %s', async (_, payload) => {
    const fetch = answer(Response.json({}));
    expect(await statusOf(check(post(payload), env))).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers 413 for a body over the cap', async () => {
    const recent = [{ text: 'word '.repeat(5000), startMs: 0, endMs: 1 }];
    expect(await statusOf(check(post({ ...body, recent }), env))).toBe(413);
  });
});
