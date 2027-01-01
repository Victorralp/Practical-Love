// Chrome cuts off its online voices after about 15 seconds, so text is spoken in pieces short
// enough to finish in about that time even at the slowest speed.
export const MAX_CHUNK_LENGTH = 150;

/**
 * How long, in milliseconds, a voice may go without any sign of progress on `text` before it counts
 * as stuck. Voices say about 15 characters a second, so even a slow one that is late to start fits.
 */
export const getStallTimeout = (text: string, rate: number) =>
  10_000 + (text.length / 5 / rate) * 1000;

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

function joinUpToLimit(parts: string[], maxLength: number): string[] {
  const joined: string[] = [];
  for (const part of parts) {
    const last = joined[joined.length - 1];
    if (last !== undefined && last.length + 1 + part.length <= maxLength) {
      joined[joined.length - 1] = `${last} ${part}`;
    } else {
      joined.push(part);
    }
  }
  return joined;
}

function splitParagraph(paragraph: string, maxLength: number): string[] {
  const sentences = paragraph.match(/\S.*?(?:[.!?…]["'”’)\]]*(?=\s|$)|$)/g) ?? [];
  // Also breaks up a single word, such as a web address, that is longer than the limit.
  const words = new RegExp(`\\S{1,${maxLength}}`, 'g');
  const splitWords = (text: string) =>
    text.length > maxLength ? joinUpToLimit(text.match(words) ?? [], maxLength) : [text];
  // Long sentences break at commas and the like, where a reader would pause anyway.
  const splitClauses = (sentence: string) =>
    (sentence.match(/\S.*?(?:[,;:—–](?=\s|$)|$)/g) ?? []).flatMap(splitWords);
  const parts = sentences.flatMap(sentence =>
    sentence.length > maxLength ? joinUpToLimit(splitClauses(sentence), maxLength) : [sentence]
  );
  return joinUpToLimit(parts, maxLength);
}

/** Splits a page into pieces to speak in order. Each line of `text` is its own paragraph. */
export function getSpeechChunks(
  title: string | undefined,
  text: string,
  maxLength = MAX_CHUNK_LENGTH
): string[] {
  const paragraphs = text
    .split('\n')
    .map(normalize)
    .filter(paragraph => /[\p{L}\p{N}]/u.test(paragraph));
  const heading = normalize(title ?? '');

  // Some pages repeat their title as the first line; say it only once.
  if (heading && paragraphs[0]?.toLowerCase() !== heading.toLowerCase()) {
    paragraphs.unshift(heading);
  }

  return paragraphs.flatMap(paragraph => splitParagraph(paragraph, maxLength));
}
