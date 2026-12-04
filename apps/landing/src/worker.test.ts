import { describe, expect, it } from 'vitest';
import type { Env } from './env';
import worker from './worker';

const env = {} as Env;
const ctx = {} as ExecutionContext;
const call = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(`https://example.com${path}`, init) as Parameters<typeof worker.fetch>[0], env, ctx);

describe('worker router', () => {
  it('answers 404 for an unknown API path', async () => {
    expect((await call('/day25/api/nope', { method: 'POST', body: '{}' })).status).toBe(404);
  });

  it('answers 405 for a GET on a route', async () => {
    expect((await call('/day25/api/check')).status).toBe(405);
  });

  it('turns an oversized body into a 413', async () => {
    expect((await call('/day25/api/session', { method: 'POST', body: 'x'.repeat(5000) })).status).toBe(413);
  });
});
