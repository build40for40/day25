import type { Stage } from '@day25/drift';
import { currentAudioContext } from './audio';

/** Two rising notes, G5 then C6. */
const NOTES_HZ = [784, 1047] as const;
const NOTE_GAP_S = 0.14;
const NOTE_S = 0.26;
const ATTACK_S = 0.02;
const PEAK_GAIN = 0.08;
const FLOOR_GAIN = 0.0001;

/**
 * One chime per drift episode: only when the room goes from on track to drifting,
 * which is when the pineapple starts to ripen. Warning, repeats and room-called
 * pineapples stay silent.
 */
export function shouldChime(before: Stage, after: Stage): boolean {
  return before === 'onTrack' && after === 'drifting';
}

/** Schedules the two notes on `ctx`, straight to its destination. Never throws. */
export function playChime(ctx: AudioContext): void {
  try {
    const start = ctx.currentTime + 0.01;
    NOTES_HZ.forEach((hz, i) => {
      const at = start + i * NOTE_GAP_S;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, at);
      gain.gain.setValueAtTime(FLOOR_GAIN, at);
      gain.gain.linearRampToValueAtTime(PEAK_GAIN, at + ATTACK_S);
      gain.gain.exponentialRampToValueAtTime(FLOOR_GAIN, at + NOTE_S);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(at);
      osc.stop(at + NOTE_S + 0.02);
    });
  } catch {
    // A chime is a nicety. Never get in the meeting's way.
  }
}

/**
 * Plays the soft drift chime on the audio context the Start click unlocked.
 * With no context, or one that won't resume, it stays silent.
 */
export function chime(getContext: () => AudioContext | null = currentAudioContext): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    if (ctx.state === 'running') {
      playChime(ctx);
      return;
    }
    ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') playChime(ctx);
      })
      .catch(() => {});
  } catch {
    // Stay silent.
  }
}
