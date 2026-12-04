import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../env';

const writeBrief = vi.hoisted(() => vi.fn());
vi.mock('@day25/judges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@day25/judges')>()),
  writeBrief,
}));

import { brief } from './brief';

const post = (body: unknown, env: Partial<Env> = { ANTHROPIC_API_KEY: 'k' }) =>
  brief(new Request('https://example.com/pineapple/api/brief', { method: 'POST', body: JSON.stringify(body) }), env as Env);

beforeEach(() => {
  writeBrief.mockReset();
});

describe('POST /brief', () => {
  it('returns the brief', async () => {
    const result = { purpose: 'p', outcome: 'o', context: '', agenda: [], purposeStated: true, outcomeStated: true };
    writeBrief.mockResolvedValue(result);
    const res = await post({ transcript: 'hi' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
  });

  it('rejects a missing transcript with 400 and a huge one with 413', async () => {
    await expect(post({})).rejects.toMatchObject({ status: 400 });
    await expect(post({ transcript: 'x'.repeat(100_001) })).rejects.toMatchObject({ status: 413 });
  });

  it('answers 503 without the key', async () => {
    expect((await post({ transcript: 'hi' }, {})).status).toBe(503);
    expect(writeBrief).not.toHaveBeenCalled();
  });

  it('answers 502 when the writer fails', async () => {
    writeBrief.mockImplementation(async () => {
      throw new Error('boom');
    });
    expect((await post({ transcript: 'hi' })).status).toBe(502);
  });
});
