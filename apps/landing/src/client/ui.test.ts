import { describe, expect, it } from 'vitest';
import {
  agendaPreview,
  briefFromFields,
  briefFromText,
  formatClock,
  scoreLine,
  transcriptFile,
  transcriptFilename,
} from './ui';

describe('formatClock', () => {
  it('shows minutes and seconds', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(125_400)).toBe('02:05');
    expect(formatClock(30 * 60_000)).toBe('30:00');
  });
});

describe('scoreLine', () => {
  it('has a line for zero, one, a few and loads', () => {
    expect(scoreLine(0)).toMatch(/^Zero/);
    expect(scoreLine(1)).toMatch(/^One/);
    expect(scoreLine(8)).toMatch(/^8 pineapples/);
    expect(scoreLine(13)).toMatch(/smoothie/);
  });
});

describe('briefFromText', () => {
  it('splits a typed brief on "done when"', () => {
    expect(briefFromText("We're here to pick the campaign name. We're done when everyone signs off on one.")).toEqual({
      purpose: 'Pick the campaign name',
      outcome: 'Everyone signs off on one',
      context: '',
      agenda: [],
    });
  });

  it('uses the whole text for both when there is no split', () => {
    const brief = briefFromText('Agree the Q1 budget');
    expect(brief.purpose).toBe('Agree the Q1 budget');
    expect(brief.outcome).toBe('Agree the Q1 budget');
  });
});

describe('briefFromFields', () => {
  it('tidies the fields and turns agenda lines into items', () => {
    expect(
      briefFromFields({
        purpose: '  Pick the   name ',
        outcome: 'One name\n',
        context: '',
        agenda: '- Recap\n\n2. Vote \n• Next steps',
      }),
    ).toEqual({ purpose: 'Pick the name', outcome: 'One name', context: '', agenda: ['Recap', 'Vote', 'Next steps'] });
  });

  it('needs a purpose and an outcome', () => {
    expect(briefFromFields({ purpose: 'Pick the name', outcome: '  ', context: '', agenda: '' })).toBeNull();
  });
});

describe('agendaPreview', () => {
  it('shows a short agenda whole and folds a long one into "more"', () => {
    expect(agendaPreview(['a', 'b', 'c', 'd'])).toEqual({ items: ['a', 'b', 'c', 'd'], more: 0 });
    expect(agendaPreview(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual({ items: ['a', 'b', 'c'], more: 3 });
  });
});

describe('transcriptFile', () => {
  const startedAt = new Date('2026-12-04T14:03:00Z');

  it('writes the brief, the lines and the pineapple marks in order', () => {
    const file = transcriptFile({
      startedAt,
      lengthMs: 200_000,
      brief: { purpose: 'Pick the name', outcome: 'One name', context: '', agenda: ['Vote'] },
      stats: { pineapples: 2, calledByRoom: 1, territoryMs: 0, checks: 4, marks: [] },
      log: [
        { atMs: 5_000, kind: 'said', text: 'Right, the name.' },
        { atMs: 20_000, kind: 'locked', text: '' },
        { atMs: 150_000, kind: 'pineapple', text: '' },
        { atMs: 190_000, kind: 'roomPineapple', text: '(no check yet)' },
      ],
    });
    expect(file).toMatch(/Started: Friday,? 4 December 2026.*14:03 \(UK time\)/);
    expect(file).toContain('Pineapples: 2 (1 called by the room)');
    expect(file).toContain('Here to: Pick the name\nDone when: One name\nAgenda: Vote');
    expect(file).toContain('[00:05] Right, the name.\n[00:20] --- Brief locked in');
    expect(file).toContain('[02:30] *** PINEAPPLE (Pineapple called it) ***');
    expect(file).toContain('[03:10] *** PINEAPPLE (the room called it) *** (no check yet)');
  });

  it('names the file after the London start time', () => {
    expect(transcriptFilename(new Date('2026-07-01T09:05:00Z'))).toBe('pineapple-2026-07-01-1005.txt');
  });
});
