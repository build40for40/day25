import type { Brief, Utterance } from '@day25/drift';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissingKeyError } from './env';
import { TypeSafeError, judgeDrift } from './typesafe';

const brief: Brief = {
  purpose: 'Pick the launch name',
  outcome: 'One name everyone signs off on',
  context: 'A made-up soda brand',
  agenda: ['Recap the shortlist', 'Vote'],
};
const recent: Utterance[] = [
  { text: 'So the shortlist is Fizzbang and Glug.', startMs: 0, endMs: 3000 },
  { text: '  ', startMs: 3000, endMs: 4000 },
  { text: 'I like Glug.', startMs: 4000, endMs: 6000 },
];
const env = { TYPESAFE_API_KEY: 'test-key' };

const nouls = (values: Record<string, unknown>) => ({
  model: 'jev-1.14.0',
  answers: Object.fromEntries(Object.entries(values).map(([name, noul]) => [name, { type: 'noul', noul }])),
  usage: { input_tokens: 800, output_tokens: 8 },
});

function mockFetch(response: Response | Error) {
  const fetch = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const sentBody = (fetch: ReturnType<typeof mockFetch>) => JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);

afterEach(() => vi.unstubAllGlobals());

describe('judgeDrift', () => {
  it('asks the four questions in one request and returns the judgments', async () => {
    const fetch = mockFetch(Response.json(nouls({ towardsOutcome: 0.9, onAgenda: 0.8, smallTalk: 0.1, steeringBack: 0.05 })));

    expect(await judgeDrift(brief, recent, env)).toEqual({
      towardsOutcome: 0.9,
      onAgenda: 0.8,
      smallTalk: 0.1,
      steeringBack: 0.05,
    });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.typesafe.ai/v1/systemone');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-key');
    const body = sentBody(fetch);
    expect(body.model).toBe('jev-1.14.0');
    expect(body.state).toEqual({
      brief: { purpose: 'Pick the launch name', outcome: 'One name everyone signs off on', context: 'A made-up soda brand', agenda: ['Recap the shortlist', 'Vote'] },
      recent: 'So the shortlist is Fizzbang and Glug.\nI like Glug.',
    });
    expect(Object.keys(body.questions).sort()).toEqual(['onAgenda', 'smallTalk', 'steeringBack', 'towardsOutcome']);
    for (const question of Object.values(body.questions) as { type: string; criteria: object }[]) {
      expect(question.type).toBe('noul');
      expect(Object.keys(question.criteria).sort()).toEqual(['false', 'true']);
    }
  });

  it('skips onAgenda and leaves empty fields out of the state when there is no agenda', async () => {
    const fetch = mockFetch(Response.json(nouls({ towardsOutcome: 0.2, smallTalk: 0.9, steeringBack: 0.1 })));

    const judgments = await judgeDrift({ ...brief, context: ' ', agenda: [''] }, recent, env);

    expect(judgments.onAgenda).toBeNull();
    const body = sentBody(fetch);
    expect(body.questions.onAgenda).toBeUndefined();
    expect(body.state.brief).toEqual({ purpose: 'Pick the launch name', outcome: 'One name everyone signs off on' });
  });

  it('throws MissingKeyError without calling TypeSafe when the key is missing', async () => {
    const fetch = mockFetch(Response.json({}));
    await expect(judgeDrift(brief, recent, {})).rejects.toBeInstanceOf(MissingKeyError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('throws on an error status instead of answering', async () => {
    mockFetch(new Response('{"detail":"slow down"}', { status: 429 }));
    await expect(judgeDrift(brief, recent, env)).rejects.toMatchObject({ name: 'TypeSafeError', status: 429 });
  });

  it('throws when the network call fails', async () => {
    mockFetch(new TypeError('fetch failed'));
    await expect(judgeDrift(brief, recent, env)).rejects.toBeInstanceOf(TypeSafeError);
  });

  it.each([
    ['a missing answer', nouls({ towardsOutcome: 0.9, onAgenda: 0.8, smallTalk: 0.1 })],
    ['a probability out of range', nouls({ towardsOutcome: 1.5, onAgenda: 0.8, smallTalk: 0.1, steeringBack: 0.1 })],
    ['a probability that is not a number', nouls({ towardsOutcome: '0.9', onAgenda: 0.8, smallTalk: 0.1, steeringBack: 0.1 })],
    ['no answers at all', { model: 'jev-1.14.0' }],
  ])('throws on %s', async (_, payload) => {
    mockFetch(Response.json(payload));
    await expect(judgeDrift(brief, recent, env)).rejects.toBeInstanceOf(TypeSafeError);
  });

  it('throws when the body is not JSON', async () => {
    mockFetch(new Response('<html>oops</html>', { status: 200 }));
    await expect(judgeDrift(brief, recent, env)).rejects.toBeInstanceOf(TypeSafeError);
  });
});
