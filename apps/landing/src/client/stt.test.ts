import { describe, expect, it } from 'vitest';
import { buildSttUrl, parseSttMessage } from './stt';

const turn = (fields: Record<string, unknown>) =>
  JSON.stringify({ type: 'Turn', turn_order: 2, turn_is_formatted: false, end_of_turn: false, transcript: '', utterance: '', words: [], ...fields });

const word = (text: string, start: number, end: number) => ({ text, start, end, confidence: 0.9, word_is_final: true });

describe('parseSttMessage', () => {
  it('reads Begin', () => {
    expect(parseSttMessage(JSON.stringify({ type: 'Begin', id: 'abc', expires_at: 1796400000 }))).toEqual({
      type: 'begin',
      sessionId: 'abc',
      expiresAt: 1796400000,
    });
  });

  it('turns a partial turn into live words', () => {
    const message = turn({ transcript: 'So, the launch', words: [word('So,', 100, 200), word('the', 220, 300), word('launch', 320, 500)] });
    expect(parseSttMessage(message)).toEqual({ type: 'partial', turn: 2, text: 'So, the launch' });
  });

  it('joins the words when a partial turn has no transcript yet', () => {
    const message = turn({ words: [word('so', 100, 200), { ...word('the', 220, 300), word_is_final: false }] });
    expect(parseSttMessage(message)).toEqual({ type: 'partial', turn: 2, text: 'so the' });
  });

  it('turns an end of turn into an utterance timed by its words', () => {
    const message = turn({
      end_of_turn: true,
      turn_is_formatted: true,
      transcript: 'so the launch name',
      utterance: 'So, the launch name. ',
      words: [word('So,', 1200, 1400), word('the', 1420, 1500), word('launch', 1520, 1800), word('name.', 1820, 2100)],
    });
    expect(parseSttMessage(message)).toEqual({
      type: 'turn',
      turn: 2,
      utterance: { text: 'So, the launch name.', startMs: 1200, endMs: 2100 },
      speaker: null,
    });
  });

  it('reads the speaker label, and treats PENDING as unknown', () => {
    const said = (speaker_label: string) => turn({ end_of_turn: true, transcript: 'hi', speaker_label, words: [word('hi', 0, 300)] });
    expect(parseSttMessage(said('B'))).toMatchObject({ type: 'turn', speaker: 'B' });
    expect(parseSttMessage(said('PENDING'))).toMatchObject({ type: 'turn', speaker: null });
  });

  it('falls back to the transcript when an end of turn has no utterance', () => {
    const message = turn({ end_of_turn: true, transcript: 'pineapple', words: [word('pineapple', 50, 600)] });
    expect(parseSttMessage(message)).toMatchObject({ type: 'turn', utterance: { text: 'pineapple' } });
  });

  it('skips an empty end of turn', () => {
    expect(parseSttMessage(turn({ end_of_turn: true }))).toBeNull();
  });

  it('reads Error and Termination', () => {
    expect(parseSttMessage(JSON.stringify({ type: 'Error', error_code: 3008, error: 'Session Expired' }))).toEqual({
      type: 'error',
      code: 3008,
      message: 'Session Expired',
    });
    expect(parseSttMessage(JSON.stringify({ type: 'Termination', audio_duration_seconds: 3 }))).toEqual({ type: 'terminated' });
  });

  it('ignores junk and messages it does not use', () => {
    expect(parseSttMessage('not json')).toBeNull();
    expect(parseSttMessage(JSON.stringify({ type: 'SpeechStarted', timestamp: 5 }))).toBeNull();
  });
});

describe('buildSttUrl', () => {
  it('keeps the model from /session and sets the real sample rate and token', () => {
    const url = new URL(
      buildSttUrl('wss://streaming.assemblyai.com/v3/ws?speech_model=other-model&sample_rate=16000&token=old', {
        token: 'new',
        sampleRate: 8000,
      }),
    );
    expect(url.searchParams.get('speech_model')).toBe('other-model');
    expect(url.searchParams.get('sample_rate')).toBe('8000');
    expect(url.searchParams.get('encoding')).toBe('pcm_s16le');
    expect(url.searchParams.getAll('token')).toEqual(['new']);
    expect(JSON.parse(url.searchParams.get('keyterms_prompt')!)).toEqual(['pineapple']);
  });

  it('fills in the realtime model on a bare URL', () => {
    const url = new URL(buildSttUrl('wss://streaming.assemblyai.com/v3/ws', { token: 't', sampleRate: 16000 }));
    expect(url.searchParams.get('speech_model')).toBe('assemblyai-stt-3-7-realtime');
    expect(url.searchParams.get('speaker_labels')).toBe('true');
  });
});
