import { describe, expect, it } from 'vitest';
import { gradeSummary, pickForGrading } from './grading';
import type { SampledWindow } from './windows';

const sampled = (id: string, label: SampledWindow['label'], claude: SampledWindow['claude'], typesafe: SampledWindow['typesafe']): SampledWindow => ({
  id,
  transcript: 'day99',
  atMs: 0,
  brief: { purpose: '', outcome: '', agenda: [] },
  lines: [],
  label,
  claude,
  typesafe,
});

describe('pickForGrading', () => {
  it('keeps every disputed window and only some agreed ones', () => {
    const agreed = Array.from({ length: 40 }, (_, i) => sampled(`agreed-${i}`, i % 2 ? 'drift' : 'onTopic', i % 2 ? 'off' : 'on', i % 2 ? 'off' : 'on'));
    const disputed = [sampled('a', 'drift', 'on', 'unsure'), sampled('b', 'onTopic', 'off', 'on')];
    const picked = pickForGrading([...agreed, ...disputed]).map((w) => w.id);
    expect(picked).toEqual(expect.arrayContaining(['a', 'b']));
    expect(picked).toHaveLength(32);
  });
});

describe('gradeSummary', () => {
  it('scores each source against your sure grades and leaves out can-not-tell', () => {
    const windows = [sampled('a', 'drift', 'off', 'unsure'), sampled('b', 'drift', 'on', 'on'), sampled('c', 'onTopic', 'on', 'on')];
    const summary = gradeSummary(windows, { a: 'off', b: 'on', c: 'unsure' });
    expect(summary).toMatchObject({ graded: 3, unsure: 1, youSaidOff: 1 });
    expect(summary.agreement).toEqual([
      { source: 'labels', agreed: 1, graded: 2 },
      { source: 'TypeSafe', agreed: 1, graded: 2 },
      { source: 'Claude', agreed: 2, graded: 2 },
    ]);
  });
});
