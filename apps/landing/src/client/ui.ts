import { defaultConfig } from '@day25/drift';
import type { Brief, EndReason, MeetingStats, Stage, View } from '@day25/drift';

export type NoticeAction = 'resume' | 'reconnect';

export interface Notice {
  text: string;
  action?: NoticeAction;
}

export interface SaidLine {
  text: string;
  speaker: string | null;
}

export interface Model {
  stage: Stage;
  view: View;
  brief: Brief | null;
  heard: string[];
  interim: string;
  /** The last few finished turns, oldest first, for the teleprompter. */
  said: SaidLine[];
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
  updateBrief(brief: Brief): void;
  go(): void;
  stop(): void;
  notice(action: NoticeAction): void;
  again(): void;
}

export interface Ui {
  render(model: Model): void;
  flashPineapple(): void;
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

/** How ripe the pineapple is in Warning: 0 as the countdown starts, 1 as it runs out. */
export function ripeness(countdownMs: number | null, warningMs: number = defaultConfig.warningMs): number {
  if (countdownMs === null || !(warningMs > 0)) return 0;
  const value = 1 - countdownMs / warningMs;
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

export const TELEPROMPTER_LINES = 3;

export interface TeleprompterLine {
  text: string;
  speaker: string | null;
  live: boolean;
}

/** The newest few lines to show under the waveform, with the turn in progress last. */
export function teleprompter(said: readonly SaidLine[], interim: string, max = TELEPROMPTER_LINES): TeleprompterLine[] {
  const lines: TeleprompterLine[] = said.map((line) => ({ ...line, live: false }));
  if (interim) lines.push({ text: interim, speaker: null, live: true });
  return lines.slice(-max);
}

/** A stable colour slot per speaker label: A is 0, B is 1, and so on, wrapping at `slots`. */
export function voiceSlot(speaker: string, slots = 5): number {
  const code = speaker.toUpperCase().charCodeAt(0) - 65;
  return Number.isFinite(code) && code >= 0 ? code % slots : 0;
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
  if (reason === 'cap') return '30 minutes up. Time for a break.';
  if (reason === 'idle') return '10 minutes of silence, so I stopped listening.';
  return "Here's how it went.";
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

export interface BriefFields {
  purpose: string;
  outcome: string;
  context: string;
  agenda: string;
}

/** Null until both purpose and outcome have something in them. */
export function briefFromFields(fields: BriefFields): Brief | null {
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  const purpose = tidy(fields.purpose);
  const outcome = tidy(fields.outcome);
  if (!purpose || !outcome) return null;
  return {
    purpose,
    outcome,
    context: tidy(fields.context),
    agenda: fields.agenda
      .split('\n')
      .map((item) => tidy(item.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '')))
      .filter(Boolean),
  };
}

export function fieldsFromBrief(brief: Brief): BriefFields {
  return { purpose: brief.purpose, outcome: brief.outcome, context: brief.context, agenda: brief.agenda.join('\n') };
}

export interface AgendaPreview {
  items: string[];
  more: number;
}

export function agendaPreview(agenda: readonly string[], max = 4): AgendaPreview {
  if (agenda.length <= max) return { items: [...agenda], more: 0 };
  return { items: agenda.slice(0, max - 1), more: agenda.length - (max - 1) };
}

export type Screen = 'idle' | 'briefing' | 'confirming' | 'listening' | 'drifting' | 'warning' | 'pineapple' | 'ended';
export type Look = 'plain' | 'calm' | 'ripening' | 'territory' | 'pineapple';

export const SCREENS: Record<Stage, Screen> = {
  idle: 'idle',
  briefing: 'briefing',
  confirming: 'confirming',
  onTrack: 'listening',
  drifting: 'drifting',
  warning: 'warning',
  pineapple: 'pineapple',
  ended: 'ended',
};

export const LOOKS: Record<Screen, Look> = {
  idle: 'plain',
  briefing: 'plain',
  confirming: 'plain',
  listening: 'calm',
  drifting: 'ripening',
  warning: 'territory',
  pineapple: 'pineapple',
  ended: 'plain',
};

export function resumeLabel(touch: boolean): string {
  return touch ? 'Tap to resume' : 'Click to resume';
}

function noticeLabels(doc: Document): Record<NoticeAction, string> {
  const touch = doc.defaultView?.matchMedia?.('(pointer: coarse)').matches ?? false;
  return { resume: resumeLabel(touch), reconnect: 'Reconnect' };
}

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
    checkTrouble: $('check-trouble'),
    checkTroubleDrifting: $('check-trouble-drifting'),
    countdown: $('countdown'),
    pineapple: $('pineapple-lit'),
    ripening: $('pineapple-ripening'),
    glance: $('glance'),
    glancePurpose: $('glance-purpose'),
    glanceOutcome: $('glance-outcome'),
    glanceAgenda: $('glance-agenda'),
    editBrief: $<HTMLButtonElement>('edit-brief'),
    editor: $<HTMLDialogElement>('brief-editor'),
    briefForm: $<HTMLFormElement>('brief-form'),
    editPurpose: $<HTMLTextAreaElement>('edit-purpose'),
    editOutcome: $<HTMLTextAreaElement>('edit-outcome'),
    editContext: $<HTMLTextAreaElement>('edit-context'),
    editAgenda: $<HTMLTextAreaElement>('edit-agenda'),
    editCancel: $<HTMLButtonElement>('edit-cancel'),
    score: $('score'),
    scoreNum: $('score-num'),
    endReason: $('end-reason'),
    statPineapples: $('stat-pineapples'),
    statRoom: $('stat-room'),
    statTerritory: $('stat-territory'),
    statLength: $('stat-length'),
    again: $<HTMLButtonElement>('again'),
    footer: $('footer'),
    saidListening: $('said-listening'),
    saidDrifting: $('said-drifting'),
  };

  const noticeLabelText = noticeLabels(doc);
  let noticeAction: NoticeAction | undefined;
  let currentScreen: Screen | null = null;
  let wordsKey = '';
  let saidKey = '';
  let timerHtml = '';
  let agendaKey = '';
  let latest: Model | null = null;

  el.start.addEventListener('click', () => handlers.start());
  el.stop.addEventListener('click', () => handlers.stop());
  el.lock.addEventListener('click', () => handlers.lockIn());
  el.edit.addEventListener('click', () => handlers.edit());
  el.go.addEventListener('click', () => handlers.go());
  el.again.addEventListener('click', () => handlers.again());
  el.noticeAction.addEventListener('click', () => {
    if (noticeAction) handlers.notice(noticeAction);
  });
  el.pasteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = el.paste.value.trim();
    if (text) handlers.paste(text);
  });
  el.editBrief.addEventListener('click', openEditor);
  el.editCancel.addEventListener('click', () => el.editor.close());
  el.briefForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const brief = briefFromFields({
      purpose: el.editPurpose.value,
      outcome: el.editOutcome.value,
      context: el.editContext.value,
      agenda: el.editAgenda.value,
    });
    if (!brief) return;
    el.editor.close();
    handlers.updateBrief(brief);
  });

  function openEditor(): void {
    const brief = latest?.brief;
    if (!brief || el.editor.open) return;
    const fields = fieldsFromBrief(brief);
    el.editPurpose.value = fields.purpose;
    el.editOutcome.value = fields.outcome;
    el.editContext.value = fields.context;
    el.editAgenda.value = fields.agenda;
    el.editor.showModal();
  }

  function renderGlance(screen: Screen, brief: Brief | null): void {
    const visible = brief !== null && (screen === 'listening' || screen === 'drifting' || screen === 'warning' || screen === 'pineapple');
    show(el.glance, visible);
    if (!visible) {
      if (el.editor.open) el.editor.close();
      return;
    }
    setText(el.glancePurpose, upperFirst(brief.purpose));
    setText(el.glanceOutcome, upperFirst(brief.outcome));
    el.glancePurpose.title = brief.purpose;
    el.glanceOutcome.title = brief.outcome;

    const key = brief.agenda.join('\n');
    show(el.glanceAgenda, brief.agenda.length > 0);
    if (key === agendaKey) return;
    agendaKey = key;
    const { items, more } = agendaPreview(brief.agenda);
    const lis = items.map((text) => {
      const li = doc.createElement('li');
      li.textContent = text;
      li.title = text;
      return li;
    });
    if (more > 0) {
      const li = doc.createElement('li');
      li.className = 'more';
      li.textContent = `+${more} more`;
      lis.push(li);
    }
    el.glanceAgenda.replaceChildren(...lis);
  }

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
      p.textContent = "I'm listening for your purpose and goal. I'll start as soon as I've got the gist.";
      lines.push(p);
    }
    el.words.replaceChildren(...lines);
    el.words.scrollTop = el.words.scrollHeight;
  }

  function renderSaid(target: HTMLElement, model: Model): void {
    const lines = teleprompter(model.said, model.interim);
    const key = lines.map((line) => `${line.speaker}:${line.text}`).join('\n');
    if (key === saidKey) return;
    saidKey = key;
    const ps = lines.map((line) => {
      const p = doc.createElement('p');
      if (line.live) p.className = 'live';
      if (line.speaker) {
        const who = doc.createElement('span');
        who.className = 'who';
        who.dataset.voice = String(voiceSlot(line.speaker));
        who.textContent = line.speaker;
        who.title = `Speaker ${line.speaker}`;
        p.append(who);
      }
      p.append(line.text);
      return p;
    });
    if (ps.length === 0) {
      const p = doc.createElement('p');
      p.className = 'placeholder';
      p.textContent = 'Words show up here as I hear them.';
      ps.push(p);
    }
    target.replaceChildren(...ps);
  }

  function render(model: Model): void {
    latest = model;
    const screen = SCREENS[model.stage];
    if (screen !== currentScreen) {
      for (const [name, section] of Object.entries(screens)) show(section, name === screen);
      doc.body.dataset.look = LOOKS[screen];
      doc.body.dataset.screen = screen;
      if (screen === 'briefing') el.paste.value = '';
      if (screen === 'ended') {
        el.scoreNum.classList.toggle('zero', model.stats.pineapples === 0);
        el.scoreNum.classList.toggle('party', model.stats.pineapples === 0);
      }
      currentScreen = screen;
      saidKey = '\u0000';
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
    if (noticeAction) setText(el.noticeAction, noticeLabelText[noticeAction]);

    renderGlance(screen, model.brief);

    switch (screen) {
      case 'idle':
        el.start.disabled = model.busy !== null;
        setText(el.start, model.busy ? 'Hang on' : 'Start meeting');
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
        setText(el.pasteGo, model.pastePending ? 'Reading it…' : 'Use this brief');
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
        setText(el.confirmLeft, `Starting in ${left}s. Edit if I got anything wrong.`);
        break;
      }
      case 'listening':
        show(el.checkTrouble, model.checkTrouble);
        renderSaid(el.saidListening, model);
        break;
      case 'drifting':
        show(el.checkTroubleDrifting, model.checkTrouble);
        renderSaid(el.saidDrifting, model);
        break;
      case 'warning':
        setText(el.countdown, formatCountdown(model.view.countdownMs ?? 0));
        el.ripening.style.setProperty('--ripeness', ripeness(model.view.countdownMs).toFixed(3));
        break;
      case 'ended':
        setText(el.score, scoreLine(model.stats.pineapples));
        setText(el.scoreNum, String(model.stats.pineapples));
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
