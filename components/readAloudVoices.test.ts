import { describe, expect, it } from 'vitest';
import { rankEnglishVoices } from './readAloudVoices';

const voice = (name: string, options: { lang?: string; default?: boolean; uri?: string } = {}) => ({
  name,
  lang: options.lang ?? 'en-US',
  default: options.default ?? false,
  voiceURI: options.uri ?? name,
});
const rankedNames = (voices: ReturnType<typeof voice>[]) =>
  rankEnglishVoices(voices).map(({ name }) => name);

describe('rankEnglishVoices', () => {
  it('puts natural voices before the Windows default, and an adult narrator first', () => {
    const david = 'Microsoft David - English (United States)';
    const ana = 'Microsoft Ana Online (Natural) - English (United States)';
    const ava = 'Microsoft AvaMultilingual Online (Natural) - English (United States)';
    expect(rankedNames([voice(david, { default: true }), voice(ana), voice(ava)])).toEqual([
      ava,
      ana,
      david,
    ]);
  });

  it('prefers Google voices to the Windows default in Chrome', () => {
    const david = 'Microsoft David - English (United States)';
    expect(rankedNames([voice(david, { default: true }), voice('Google US English')])).toEqual([
      'Google US English',
      david,
    ]);
  });

  it('recognises better Apple voices by address and puts novelty voices last', () => {
    expect(
      rankedNames([
        voice('Albert'),
        voice('Daniel', { default: true }),
        voice('Zoe', { uri: 'com.apple.voice.enhanced.en-US.Zoe' }),
        voice('Ava (Premium)'),
      ])
    ).toEqual(['Ava (Premium)', 'Zoe', 'Daniel', 'Albert']);
  });

  it('keeps the device default first among equals and leaves out other languages', () => {
    expect(
      rankedNames([
        voice('English Australia', { lang: 'en_AU' }),
        voice('English Nigeria', { lang: 'en_NG', default: true }),
        voice('Google français', { lang: 'fr-FR' }),
      ])
    ).toEqual(['English Nigeria', 'English Australia']);
  });
});
