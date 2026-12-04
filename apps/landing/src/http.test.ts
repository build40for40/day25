import { describe, expect, it } from 'vitest';
import { HttpError, readJson } from './http';

const post = (body: BodyInit, headers: HeadersInit = {}) =>
  new Request('https://example.com/pineapple/api/check', { method: 'POST', body, headers });

const statusOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (err: unknown) => (err instanceof HttpError ? err.status : err),
  );

describe('readJson', () => {
  it('parses a body under the cap', async () => {
    expect(await readJson(post('{"transcript":"hi"}'), 100)).toEqual({ transcript: 'hi' });
  });

  it('answers 413 when the body is over the cap', async () => {
    expect(await statusOf(readJson(post('x'.repeat(101)), 100))).toBe(413);
  });

  it('answers 413 when a streamed body without a length runs over the cap', async () => {
    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < 5; i++) controller.enqueue(new TextEncoder().encode('x'.repeat(30)));
        controller.close();
      },
    });
    const request = new Request('https://example.com/', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    expect(await statusOf(readJson(request, 100))).toBe(413);
  });

  it('answers 400 for invalid JSON', async () => {
    expect(await statusOf(readJson(post('{nope'), 100))).toBe(400);
  });
});
