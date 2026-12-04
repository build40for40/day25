import { beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { messages: { create } };
  },
}));

import { BriefError, writeBrief } from './brief';
import { MissingKeyError } from './env';

const env = { ANTHROPIC_API_KEY: 'test-key' };
const reply = (payload: unknown, stop_reason = 'end_turn') => ({
  stop_reason,
  content: [{ type: 'text', text: JSON.stringify(payload) }],
});
const full = {
  purpose: 'Pick the launch name',
  outcome: 'One name everyone signs off on',
  context: 'Sparkling water client',
  agenda: ['Shortlist', 'Vote'],
  purposeStated: true,
  outcomeStated: true,
};

beforeEach(() => {
  create.mockReset();
});

describe('writeBrief', () => {
  it('sends the whole transcript with structured output and fallbacks on', async () => {
    create.mockResolvedValue(reply(full));
    expect(await writeBrief('hello there. we are here to pick a name', env)).toEqual(full);
    const args = create.mock.calls[0]![0];
    expect(args.model).toBe('claude-opus-5-5');
    expect(args.fallbacks).toBe('default');
    expect(args.output_config.format.type).toBe('json_schema');
    expect(args.messages[0].content).toContain('we are here to pick a name');
  });

  it('never reports a part as stated when it is empty', async () => {
    create.mockResolvedValue(reply({ ...full, outcome: '  ', agenda: ['', 'Vote'] }));
    const result = await writeBrief('x', env);
    expect(result.outcomeStated).toBe(false);
    expect(result.agenda).toEqual(['Vote']);
  });

  it('asks for a best guess and treats the flags as enough-to-guess', async () => {
    create.mockResolvedValue(reply(full));
    await writeBrief('x', env);
    const system = create.mock.calls[0]![0].system as string;
    expect(system).toContain('best guess');
    expect(system).toContain('12 words or fewer');
    expect(system).toContain('enough has been said to make a reasonable guess');
  });

  it('leaves the brief empty and not ready during small talk', async () => {
    const quiet = { purpose: '', outcome: '', context: '', agenda: [], purposeStated: false, outcomeStated: false };
    create.mockResolvedValue(reply(quiet));
    expect(await writeBrief('hi, can you hear me? how was your weekend?', env)).toEqual(quiet);
  });

  it('throws on a refusal and on malformed output', async () => {
    create.mockResolvedValueOnce({ stop_reason: 'refusal', content: [] });
    await expect(writeBrief('x', env)).rejects.toBeInstanceOf(BriefError);
    create.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'nope' }] });
    await expect(writeBrief('x', env)).rejects.toBeInstanceOf(BriefError);
  });

  it('needs the Anthropic key', async () => {
    await expect(writeBrief('x', {})).rejects.toBeInstanceOf(MissingKeyError);
  });
});
