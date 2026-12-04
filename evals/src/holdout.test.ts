import { describe, expect, it } from 'vitest';
import { pickHeldOut } from './holdout';

const names = Array.from({ length: 25 }, (_, i) => `day-${i + 1}`);

describe('pickHeldOut', () => {
  it('holds out about 30 percent, the same ones whatever the input order', () => {
    const held = pickHeldOut(names);
    expect(held.size).toBe(8);
    expect(pickHeldOut([...names].reverse())).toEqual(held);
  });

  it('holds out at least one when there are two or more, and none for a single transcript', () => {
    expect(pickHeldOut(['a', 'b', 'c']).size).toBe(1);
    expect(pickHeldOut(['a']).size).toBe(0);
  });
});
