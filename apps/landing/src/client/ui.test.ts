import { describe, expect, it } from 'vitest';
import {
  agendaPreview,
  briefFromFields,
  briefFromText,
  formatClock,
  endReasonLine,
  LOOKS,
  SCREENS,
  resumeLabel,
  scoreLine,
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

describe('endReasonLine', () => {
  it('has a line for each way a meeting ends', () => {
    expect(endReasonLine('cap', null)).toBe('30 minutes up. Time for a break.');
    expect(endReasonLine('idle', null)).toBe('10 minutes of silence, so I stopped listening.');
    expect(endReasonLine(null, null)).toBe("Here's how it went.");
  });
});

describe('resumeLabel', () => {
  it('says click on a laptop and tap on a touch device', () => {
    expect(resumeLabel(false)).toBe('Click to resume');
    expect(resumeLabel(true)).toBe('Tap to resume');
  });
});

describe('drifting stage', () => {
  it('has its own screen and a ripening look', () => {
    expect(SCREENS.drifting).toBe('drifting');
    expect(SCREENS.drifting).not.toBe(SCREENS.onTrack);
    expect(LOOKS[SCREENS.drifting]).toBe('ripening');
  });
});
