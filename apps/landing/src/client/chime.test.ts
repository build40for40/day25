import type { Stage } from '@day25/drift';
import { describe, expect, it, vi } from 'vitest';
import { chime, shouldChime } from './chime';

const STAGES: Stage[] = ['idle', 'briefing', 'confirming', 'onTrack', 'drifting', 'warning', 'pineapple', 'ended'];

describe('shouldChime', () => {
  it('chimes when the room goes from on track to drifting', () => {
    expect(shouldChime('onTrack', 'drifting')).toBe(true);
  });

  it('stays quiet for every other change, and when nothing changes', () => {
    for (const before of STAGES) {
      for (const after of STAGES) {
        if (before === 'onTrack' && after === 'drifting') continue;
        expect(shouldChime(before, after), `${before} -> ${after}`).toBe(false);
      }
    }
  });

  it('chimes once per drift episode, and again for a new one', () => {
    const path: Stage[] = ['onTrack', 'drifting', 'drifting', 'warning', 'pineapple', 'pineapple', 'onTrack', 'drifting', 'onTrack'];
    const chimes = path.slice(1).filter((after, i) => shouldChime(path[i]!, after)).length;
    expect(chimes).toBe(2);
  });

  it('stays quiet when the room calls the pineapple while on track', () => {
    expect(shouldChime('onTrack', 'pineapple')).toBe(false);
  });
});

function fakeContext(state: AudioContextState, resume = () => Promise.resolve()) {
  const param = () => ({ setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const oscillators: { start: ReturnType<typeof vi.fn> }[] = [];
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    resume: vi.fn(resume),
    createOscillator: () => {
      const osc = { type: '', frequency: param(), connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      oscillators.push(osc);
      return osc;
    },
    createGain: () => ({ gain: param(), connect: vi.fn(), disconnect: vi.fn() }),
  };
  return { ctx: ctx as unknown as AudioContext, oscillators };
}

describe('chime', () => {
  it('plays two notes on a running context', () => {
    const { ctx, oscillators } = fakeContext('running');
    chime(() => ctx);
    expect(oscillators).toHaveLength(2);
    expect(oscillators.every((o) => o.start.mock.calls.length === 1)).toBe(true);
  });

  it('stays silent with no context', () => {
    expect(() => chime(() => null)).not.toThrow();
  });

  it('stays silent when a suspended context will not resume', async () => {
    const { ctx, oscillators } = fakeContext('suspended', () => Promise.reject(new Error('no gesture')));
    expect(() => chime(() => ctx)).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(oscillators).toHaveLength(0);
  });

  it('never throws when building the sound fails', () => {
    const ctx = {
      state: 'running',
      currentTime: 0,
      createOscillator: () => {
        throw new Error('boom');
      },
    } as unknown as AudioContext;
    expect(() => chime(() => ctx)).not.toThrow();
  });
});
