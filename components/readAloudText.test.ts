import { describe, expect, it } from 'vitest';
import { MAX_CHUNK_LENGTH, getSpeechChunks, getStallTimeout } from './readAloudText';

describe('getStallTimeout', () => {
  it('leaves a slow voice at least twice the time it needs at every speed', () => {
    for (const rate of [0.75, 1, 1.25, 1.5, 2]) {
      const slowSpeech = (MAX_CHUNK_LENGTH / (10 * rate)) * 1000;
      expect(getStallTimeout('a'.repeat(MAX_CHUNK_LENGTH), rate)).toBeGreaterThan(2 * slowSpeech);
    }
  });
});

describe('getSpeechChunks', () => {
  it('speaks the title first, then each paragraph separately', () => {
    expect(getSpeechChunks('Chapter One', 'Love is patient.\n\nLove is kind.')).toEqual([
      'Chapter One',
      'Love is patient.',
      'Love is kind.',
    ]);
  });

  it('does not repeat a title that is already the first line', () => {
    expect(getSpeechChunks('Introduction', 'INTRODUCTION\nWelcome.')).toEqual([
      'INTRODUCTION',
      'Welcome.',
    ]);
  });

  it('breaks long paragraphs at sentence ends without losing words', () => {
    const text = 'He said, “Come home.” She came at 3.30 that day. They ate together!';
    expect(getSpeechChunks(undefined, text, 30)).toEqual([
      'He said, “Come home.”',
      'She came at 3.30 that day.',
      'They ate together!',
    ]);
  });

  it('breaks a sentence that is longer than the limit between words', () => {
    const text = 'one two three four five six seven eight nine ten';
    const chunks = getSpeechChunks('', text, 12);
    expect(chunks.every(chunk => chunk.length <= 12)).toBe(true);
    expect(chunks.join(' ')).toBe(text);
  });

  it('prefers to break a long sentence at a comma', () => {
    expect(getSpeechChunks('', 'When they came home, they ate together.', 30)).toEqual([
      'When they came home,',
      'they ate together.',
    ]);
  });

  it('breaks up a single word that is longer than the limit', () => {
    expect(getSpeechChunks('', 'see abcdefghijklmno now', 10)).toEqual([
      'see',
      'abcdefghij',
      'klmno now',
    ]);
  });

  it('returns nothing for pages without words', () => {
    expect(getSpeechChunks('', ' \n • \n')).toEqual([]);
  });
});
