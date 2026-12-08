type Voice = Pick<SpeechSynthesisVoice, 'default' | 'lang' | 'name' | 'voiceURI'>;

// Apple's novelty and oldest voices, which browsers list next to the normal ones.
const POOR_VOICES =
  /^(albert|bad news|bahh|bells|boing|bubbles|cellos|eddy|flo|fred|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b|espeak|eloquence|speech\.synthesis\.voice/i;

// Adult narrator voices to start with when several are equally good.
const PREFERRED_NAMES = /^(microsoft )?(ava|andrew|emma|brian|samantha)/i;

function getQuality({ name, voiceURI }: Voice): number {
  const label = `${name} ${voiceURI}`;
  if (POOR_VOICES.test(name) || POOR_VOICES.test(voiceURI)) return -1;
  // "Natural" is Microsoft's neural range in Edge; "Premium" is Apple's best download.
  if (/\bnatural\b|\bpremium\b/i.test(label)) return 3;
  if (/\benhanced\b/i.test(label)) return 2;
  if (/^google\b/i.test(name)) return 1;
  return 0;
}

/** Returns the English voices, most natural sounding first. */
export function rankEnglishVoices<T extends Voice>(voices: T[]): T[] {
  return voices
    .filter(voice => voice.lang.toLowerCase().startsWith('en'))
    .sort(
      (a, b) =>
        getQuality(b) - getQuality(a) ||
        Number(PREFERRED_NAMES.test(b.name)) - Number(PREFERRED_NAMES.test(a.name)) ||
        Number(b.default) - Number(a.default)
    );
}
