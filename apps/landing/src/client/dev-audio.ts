import { startMic } from './audio';

const start = document.querySelector<HTMLButtonElement>('#start')!;
const words = document.querySelector<HTMLElement>('#words')!;

start.addEventListener('click', async () => {
  try {
    await startMic(() => {});
  } catch (err) {
    words.textContent = err instanceof Error ? err.message : String(err);
  }
});
