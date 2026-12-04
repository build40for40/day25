import type { SessionResponse } from '../api-types';
import { startSession } from './api';
import { type Listening, ListeningError, primeAudio, startListening } from './audio';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const start = $<HTMLButtonElement>('#start');
const resume = $<HTMLButtonElement>('#resume');
const stop = $<HTMLButtonElement>('#stop');
const echo = $<HTMLInputElement>('#echo');
const noise = $<HTMLInputElement>('#noise');
const stateLine = $('#state');
const errorLine = $('#error');
const finals = $('#finals');
const interim = $('#interim');

let listening: Listening | null = null;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

function showError(err: unknown) {
  errorLine.textContent = err instanceof Error ? err.message : String(err);
  resume.hidden = !(err instanceof ListeningError && err.resumable);
}

// `#token=` lets you test with a token minted by hand before /session exists.
async function session(): Promise<{ token: string; wsUrl?: string }> {
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  if (token) return { token };
  const response = (await startSession()) as SessionResponse & { websocketUrl?: string };
  return { token: response.token, wsUrl: response.websocketUrl };
}

start.addEventListener('click', async () => {
  primeAudio();
  start.disabled = true;
  errorLine.textContent = '';
  finals.replaceChildren();
  try {
    listening = await startListening({
      ...(await session()),
      echoCancellation: echo.checked,
      noiseSuppression: noise.checked,
      onUtterance: ({ text, startMs, endMs }) => {
        const line = document.createElement('p');
        const time = document.createElement('small');
        time.textContent = `${seconds(startMs)} to ${seconds(endMs)}`;
        line.append(time, text);
        finals.append(line);
      },
      onInterim: (text) => (interim.textContent = text),
      onError: showError,
      onStateChange: (state) => {
        stateLine.textContent = state;
        if (state === 'listening') {
          errorLine.textContent = '';
          resume.hidden = true;
        }
        stop.hidden = state === 'stopped';
        start.disabled = state !== 'stopped';
      },
    });
  } catch (err) {
    showError(err);
    start.disabled = false;
  }
});

resume.addEventListener('click', () => {
  listening?.resume().catch(showError);
});

stop.addEventListener('click', () => {
  void listening?.stop();
  interim.textContent = '';
});
