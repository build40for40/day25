import type { Brief, EndReason, MeetingStats, Stage, View } from '@day25/drift';

export type NoticeAction = 'resume' | 'reconnect';

export interface Notice {
  text: string;
  action?: NoticeAction;
}

export interface Model {
  stage: Stage;
  view: View;
  brief: Brief | null;
  heard: string[];
  interim: string;
  busy: string | null;
  lockPending: boolean;
  pastePending: boolean;
  briefTrouble: boolean;
  checkTrouble: boolean;
  notice: Notice | null;
  stats: MeetingStats;
  endReason: EndReason | null;
  endNote: string | null;
}

export interface Handlers {
  start(): void;
  lockIn(): void;
  paste(text: string): void;
  edit(): void;
  go(): void;
  stop(): void;
  notice(action: NoticeAction): void;
  download(): void;
  again(): void;
}

export interface Ui {
  render(model: Model): void;
  flashPineapple(): void;
}

export type LogKind = 'said' | 'locked' | 'pineapple' | 'roomPineapple' | 'ended';

export interface LogEntry {
  atMs: number;
  kind: LogKind;
  text: string;
}

export interface TranscriptInput {
  startedAt: Date;
  lengthMs: number;
  brief: Brief | null;
  stats: MeetingStats;
  log: readonly LogEntry[];
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return `${seconds}s`;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds}s`;
}

export function scoreLine(pineapples: number): string {
  if (pineapples === 0) return 'Zero pineapples. Frame this meeting.';
  if (pineapples === 1) return 'One pineapple. Barely a wobble.';
  if (pineapples < 8) return `${pineapples} pineapples. Scenic route, but you got there.`;
  if (pineapples < 13) return `${pineapples} pineapples. That's a fruit salad.`;
  return `${pineapples} pineapples. That wasn't a meeting, it was a smoothie.`;
}

export function endReasonLine(reason: EndReason | null, note: string | null): string {
  if (note) return note;
  if (reason === 'cap') return 'Thirty minutes, done. Pineapple clocks off at half an hour.';
  if (reason === 'idle') return 'It went quiet for ten minutes, so Pineapple stopped listening.';
  return 'Meeting over. Off you pop.';
}

/** Splits a typed brief on "done when" so the playback reads right without the brief writer. */
export function briefFromText(text: string): Brief {
  const clean = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:we(?:'|’)re|we are) )?here to\s+/i, '')
    .slice(0, 600);
  const split = clean.split(/\b(?:we(?:'|’)re done when|we are done when|done when|outcome)\b[:,]?\s*/i);
  const purpose = (split[0] ?? '').replace(/[.,;:\s]+$/, '').trim();
  const outcome = split.slice(1).join(' ').replace(/[.\s]+$/, '').trim();
  return {
    purpose: upperFirst(purpose || outcome || clean),
    outcome: upperFirst(outcome || purpose || clean),
    context: '',
    agenda: [],
  };
}

const LONDON = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  dateStyle: 'full',
  timeStyle: 'short',
});

const LONDON_STAMP = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function transcriptFilename(startedAt: Date): string {
  const parts = Object.fromEntries(LONDON_STAMP.formatToParts(startedAt).map((p) => [p.type, p.value]));
  return `pineapple-${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}.txt`;
}

export function transcriptFile({ startedAt, lengthMs, brief, stats, log }: TranscriptInput): string {
  const lines = [
    'Pineapple meeting transcript',
    `Started: ${LONDON.format(startedAt)} (UK time)`,
    `Length: ${formatClock(lengthMs)}`,
    `Pineapples: ${stats.pineapples} (${stats.calledByRoom} called by the room)`,
  ];
  if (brief) {
    lines.push('', `Here to: ${brief.purpose}`, `Done when: ${brief.outcome}`);
    if (brief.context) lines.push(`Context: ${brief.context}`);
    if (brief.agenda.length) lines.push(`Agenda: ${brief.agenda.join('; ')}`);
  }
  lines.push('');
  for (const entry of log) {
    const at = `[${formatClock(entry.atMs)}]`;
    switch (entry.kind) {
      case 'said':
        lines.push(`${at} ${entry.text}`);
        break;
      case 'locked':
        lines.push(`${at} --- Brief locked in, listening for drift ---`);
        break;
      case 'pineapple':
        lines.push(`${at} *** PINEAPPLE (Pineapple called it) ***`);
        break;
      case 'roomPineapple':
        lines.push(`${at} *** PINEAPPLE (the room called it) *** ${entry.text}`.trimEnd());
        break;
      case 'ended':
        lines.push(`${at} --- ${entry.text} ---`);
        break;
    }
  }
  return `${lines.join('\n')}\n`;
}

type Screen = 'idle' | 'briefing' | 'confirming' | 'listening' | 'warning' | 'pineapple' | 'ended';
type Look = 'plain' | 'calm' | 'territory' | 'pineapple';

const SCREENS: Record<Stage, Screen> = {
  idle: 'idle',
  briefing: 'briefing',
  confirming: 'confirming',
  onTrack: 'listening',
  drifting: 'listening',
  warning: 'warning',
  pineapple: 'pineapple',
  ended: 'ended',
};

const LOOKS: Record<Screen, Look> = {
  idle: 'plain',
  briefing: 'plain',
  confirming: 'plain',
  listening: 'calm',
  warning: 'territory',
  pineapple: 'pineapple',
  ended: 'plain',
};

const NOTICE_LABELS: Record<NoticeAction, string> = {
  resume: 'Click to resume',
  reconnect: 'Reconnect',
};

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function show(el: HTMLElement, visible: boolean): void {
  if (el.hidden === visible) el.hidden = !visible;
}

function restartAnimation(el: Element, className: string): void {
  el.classList.remove(className);
  void (el as HTMLElement).getBoundingClientRect();
  el.classList.add(className);
}

export function mountUi(doc: Document, handlers: Handlers): Ui {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => doc.getElementById(id) as T;
  const screens = Object.fromEntries(
    (Object.values(SCREENS) as Screen[]).map((screen) => [screen, $(`screen-${screen}`)]),
  ) as Record<Screen, HTMLElement>;

  const el = {
    timer: $('timer'),
    stop: $<HTMLButtonElement>('stop'),
    notice: $('notice'),
    noticeText: $('notice-text'),
    noticeAction: $<HTMLButtonElement>('notice-action'),
    start: $<HTMLButtonElement>('start'),
    busy: $('busy'),
    nudge: $('nudge'),
    words: $('words'),
    briefTrouble: $('brief-trouble'),
    lock: $<HTMLButtonElement>('lock'),
    pasteForm: $<HTMLFormElement>('paste-form'),
    paste: $<HTMLTextAreaElement>('paste'),
    pasteGo: $<HTMLButtonElement>('paste-go'),
    purpose: $('purpose'),
    outcome: $('outcome'),
    agendaLabel: $('agenda-label'),
    agenda: $('agenda'),
    edit: $<HTMLButtonElement>('edit'),
    go: $<HTMLButtonElement>('go'),
    confirmLeft: $('confirm-left'),
    goalLine: $('goal-line'),
    checkTrouble: $('check-trouble'),
    countdown: $('countdown'),
    warningGoal: $('warning-goal'),
    pineapple: $('pineapple-lit'),
    pineappleGoal: $('pineapple-goal'),
    score: $('score'),
    endReason: $('end-reason'),
    statPineapples: $('stat-pineapples'),
    statRoom: $('stat-room'),
    statTerritory: $('stat-territory'),
    statLength: $('stat-length'),
    download: $<HTMLButtonElement>('download'),
    again: $<HTMLButtonElement>('again'),
    footer: $('footer'),
  };

  let noticeAction: NoticeAction | undefined;
  let currentScreen: Screen | null = null;
  let wordsKey = '';
  let timerHtml = '';

  el.start.addEventListener('click', () => handlers.start());
  el.stop.addEventListener('click', () => handlers.stop());
  el.lock.addEventListener('click', () => handlers.lockIn());
  el.edit.addEventListener('click', () => handlers.edit());
  el.go.addEventListener('click', () => handlers.go());
  el.download.addEventListener('click', () => handlers.download());
  el.again.addEventListener('click', () => handlers.again());
  el.noticeAction.addEventListener('click', () => {
    if (noticeAction) handlers.notice(noticeAction);
  });
  el.pasteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = el.paste.value.trim();
    if (text) handlers.paste(text);
  });

  function renderWords(model: Model): void {
    const recent = model.heard.slice(-12);
    const key = `${model.heard.length}|${model.interim}`;
    if (key === wordsKey) return;
    wordsKey = key;
    const lines = recent.map((text) => {
      const p = doc.createElement('p');
      p.textContent = text;
      return p;
    });
    if (model.interim) {
      const p = doc.createElement('p');
      p.className = 'interim';
      p.textContent = model.interim;
      lines.push(p);
    }
    if (lines.length === 0) {
      const p = doc.createElement('p');
      p.className = 'placeholder';
      p.textContent = "Listening. Say it out loud and I'll write it up.";
      lines.push(p);
    }
    el.words.replaceChildren(...lines);
    el.words.scrollTop = el.words.scrollHeight;
  }

  function render(model: Model): void {
    const screen = SCREENS[model.stage];
    if (screen !== currentScreen) {
      for (const [name, section] of Object.entries(screens)) show(section, name === screen);
      doc.body.dataset.look = LOOKS[screen];
      if (screen === 'briefing') el.paste.value = '';
      if (screen === 'ended') el.score.classList.toggle('party', model.stats.pineapples === 0);
      currentScreen = screen;
    }

    const inMeeting = screen !== 'idle' && screen !== 'ended';
    show(el.stop, inMeeting);
    show(el.timer, inMeeting);
    show(el.footer, !inMeeting);
    if (inMeeting) {
      const timer = `<b>${formatClock(model.view.elapsedMs)}</b> of ${formatClock(model.view.elapsedMs + model.view.meetingLeftMs)}`;
      if (timer !== timerHtml) el.timer.innerHTML = timerHtml = timer;
    }

    doc.body.toggleAttribute('data-deaf', model.notice?.action !== undefined);
    show(el.notice, model.notice !== null);
    noticeAction = model.notice?.action;
    if (model.notice) setText(el.noticeText, model.notice.text);
    show(el.noticeAction, noticeAction !== undefined);
    if (noticeAction) setText(el.noticeAction, NOTICE_LABELS[noticeAction]);

    const goal = model.brief ? `Here to ${lowerFirst(model.brief.purpose)}` : '';

    switch (screen) {
      case 'idle':
        el.start.disabled = model.busy !== null;
        setText(el.start, model.busy ? 'Hang on' : 'Start');
        show(el.busy, model.busy !== null);
        setText(el.busy, model.busy ?? '');
        break;
      case 'briefing':
        show(el.nudge, model.view.nudge);
        show(el.briefTrouble, model.briefTrouble);
        renderWords(model);
        el.lock.disabled = model.lockPending || model.pastePending;
        setText(el.lock, model.lockPending ? 'Writing it up' : 'Lock it in');
        el.pasteGo.disabled = model.pastePending;
        setText(el.pasteGo, model.pastePending ? 'Reading it' : 'Use this');
        break;
      case 'confirming': {
        const brief = model.brief;
        setText(el.purpose, brief?.purpose ?? '');
        setText(el.outcome, brief?.outcome ?? '');
        const agenda = brief?.agenda ?? [];
        show(el.agendaLabel, agenda.length > 0);
        show(el.agenda, agenda.length > 0);
        setText(el.agenda, agenda.join(' · '));
        const left = Math.ceil((model.view.confirmLeftMs ?? 0) / 1000);
        setText(el.go, `Go (${left})`);
        setText(el.confirmLeft, `Starting in ${left}s. Edit if I got it wrong.`);
        break;
      }
      case 'listening':
        setText(el.goalLine, goal);
        show(el.checkTrouble, model.checkTrouble);
        break;
      case 'warning':
        setText(el.countdown, formatCountdown(model.view.countdownMs ?? 0));
        setText(el.warningGoal, goal);
        break;
      case 'pineapple':
        setText(el.pineappleGoal, model.brief ? `Back to it: ${lowerFirst(model.brief.purpose)}` : '');
        break;
      case 'ended':
        setText(el.score, scoreLine(model.stats.pineapples));
        setText(el.endReason, endReasonLine(model.endReason, model.endNote));
        setText(el.statPineapples, String(model.stats.pineapples));
        setText(el.statRoom, String(model.stats.calledByRoom));
        setText(el.statTerritory, formatDuration(model.view.territoryMs));
        setText(el.statLength, formatDuration(model.view.elapsedMs));
        break;
    }
  }

  return {
    render,
    flashPineapple: () => restartAnimation(el.pineapple, 'flash'),
  };
}

function upperFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
