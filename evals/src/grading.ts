import { disputed, type SampledWindow } from './windows';

export type Grade = 'off' | 'on' | 'unsure';
export type Grades = Record<string, Grade>;

const CONTROLS_PER_SIDE = 15;

const order = (id: string) => [...id].reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) >>> 0, 7);

export function pickForGrading(windows: SampledWindow[]): SampledWindow[] {
  const agreed = windows.filter((w) => !disputed(w));
  const controls = [
    ...agreed.filter((w) => w.label === 'drift').slice(0, CONTROLS_PER_SIDE),
    ...agreed.filter((w) => w.label === 'onTopic').slice(0, CONTROLS_PER_SIDE),
  ];
  return [...windows.filter(disputed), ...controls].sort((a, b) => order(a.id) - order(b.id));
}

export interface Agreement {
  source: string;
  agreed: number;
  graded: number;
}

export interface Summary {
  graded: number;
  total: number;
  unsure: number;
  youSaidOff: number;
  agreement: Agreement[];
  disputedAgreement: Agreement[];
}

export function gradeSummary(windows: SampledWindow[], grades: Grades): Summary {
  const sure = windows.filter((w) => grades[w.id] === 'off' || grades[w.id] === 'on');
  const says = {
    labels: (w: SampledWindow) => w.label === 'drift',
    TypeSafe: (w: SampledWindow) => w.typesafe === 'off',
    Claude: (w: SampledWindow) => w.claude === 'off',
  };
  const agreementOn = (subset: SampledWindow[]) =>
    Object.entries(says).map(([source, off]) => ({
      source,
      agreed: subset.filter((w) => off(w) === (grades[w.id] === 'off')).length,
      graded: subset.length,
    }));
  return {
    graded: windows.filter((w) => grades[w.id]).length,
    total: windows.length,
    unsure: windows.filter((w) => grades[w.id] === 'unsure').length,
    youSaidOff: sure.filter((w) => grades[w.id] === 'off').length,
    agreement: agreementOn(sure),
    disputedAgreement: agreementOn(sure.filter(disputed)),
  };
}
