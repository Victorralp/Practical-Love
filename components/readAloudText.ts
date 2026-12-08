// Chrome cuts off long utterances from its online voices, so text is spoken in short pieces.
export const MAX_CHUNK_LENGTH = 220;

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
  const parts = sentences.flatMap(sentence =>
    sentence.length > maxLength ? joinUpToLimit(sentence.split(' '), maxLength) : [sentence]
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
