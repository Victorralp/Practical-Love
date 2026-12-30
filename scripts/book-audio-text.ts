import { createHash } from 'node:crypto';

// What a recording of a study edition page says, and what its file is called.

interface Section {
  title: string;
  blocks: { type: string; text?: string; ref?: string; items?: string[] }[];
}

const plain = (text: string) => text.replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/** The page's title and text in reading order, matching what the reader shows. */
export function getSpokenParagraphs(section: Section): { heading: boolean; text: string }[] {
  const blocks = section.blocks.flatMap(({ type, text = '', ref = '', items = [] }) => {
    const lines =
      type === 'list'
        ? items
        : type === 'scripture'
          ? [text, ref]
          : type === 'original'
            ? ['From the original leaflet', ...text.split('\n')]
            : [text];
    return lines.map(line => ({ heading: type === 'h', text: line }));
  });
  return [{ heading: true, text: section.title }, ...blocks]
    .map(({ heading, text }) => ({ heading, text: plain(text) }))
    .filter(({ text }) => text);
}

/** Changes with the text, so a page that was edited needs, and gets, a new recording. */
export function getRecordingName(section: Section, index: number): string {
  const text = getSpokenParagraphs(section)
    .map(paragraph => paragraph.text)
    .join('\n');
  const hash = createHash('sha256').update(text).digest('hex').slice(0, 8);
  return `${String(index + 1).padStart(2, '0')}-${hash}`;
}
