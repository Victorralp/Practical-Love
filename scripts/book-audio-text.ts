import { createHash } from 'node:crypto';
import { Fragment, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PublicationPage } from '../data/publications';

// What the recording of a book's page says, and what its file is called.

export interface SpokenParagraph {
  heading: boolean;
  text: string;
}

const BULLET = /^\s*[●★✓•–-]\s*/;
const NUMBERED = /^\d+\.\s/;
// Lines of the PDF this long or longer were cut off by the edge of the page.
const FULL_LINE_LENGTH = 45;

const isCapitals = (text: string) => /\p{Lu}{3}/u.test(text) && !/\p{Ll}/u.test(text);
const isTitleCase = (text: string) =>
  text.split(' ').every(word => /^\p{Lu}[^\d]*$|^(and|in|of|or|the|to)$/u.test(word));
const isSpeakable = (text: string) => /[\p{L}\p{N}]/u.test(text);

/** Joins text that keeps the line breaks of a PDF back into paragraphs. */
function joinLines(content: string): SpokenParagraph[] {
  const paragraphs: (SpokenParagraph & { lastLine: string })[] = [];
  let afterBlankLine = false;
  for (const line of content.split('\n').map(text => text.replace(/\s+/g, ' ').trim())) {
    const text = line.replace(BULLET, '');
    if (!isSpeakable(text)) {
      afterBlankLine = true;
      continue;
    }

    const heading = isCapitals(text);
    const last = paragraphs[paragraphs.length - 1];
    const startsItem = afterBlankLine || BULLET.test(line) || NUMBERED.test(line);
    afterBlankLine = false;
    const isCutOff =
      last &&
      !startsItem &&
      (heading || last.heading
        ? heading && last.heading
        : /^[\p{Ll}(+]/u.test(text) ||
          /(,|\b(and|for|the))$/.test(last.lastLine) ||
          (!/[.!?:)]["'”’]?$/.test(last.lastLine) &&
            (last.lastLine.length >= FULL_LINE_LENGTH ||
              // A heading too wide for its line.
              (last.lastLine.length >= 30 && isTitleCase(last.lastLine) && isTitleCase(text)))));
    if (isCutOff) {
      last.text += ` ${text}`;
      last.lastLine = line;
    } else {
      paragraphs.push({ heading, text, lastLine: line });
    }
  }
  return paragraphs.map(({ heading, text }) => ({ heading, text }));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'" };

/** Splits rendered page content into the headings and paragraphs that it shows. */
function splitMarkup(html: string): SpokenParagraph[] {
  const paragraphs: SpokenParagraph[] = [{ heading: false, text: '' }];
  let heading = false;
  let afterSpan = false;
  const startParagraph = () => paragraphs.push({ heading, text: '' });

  const shown = html
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
    // Captions say what a picture shows; the links in them only credit it.
    .replace(/<figcaption[\s\S]*?<\/figcaption>/g, caption =>
      caption.replace(/<a[\s\S]*?<\/a>/g, '')
    );
  for (const [token, tag] of shown.matchAll(/<\/?([a-z][a-z0-9]*)[^>]*>|[^<]+/g)) {
    if (tag === 'br') {
      paragraphs[paragraphs.length - 1].text += ' ';
    } else if (tag === 'span') {
      afterSpan = true;
    } else if (tag && !/^(a|b|em|i|strong|sup|sub)$/.test(tag)) {
      if (/^h[1-6]$/.test(tag)) heading = !token.startsWith('</');
      startParagraph();
    } else if (!tag) {
      const text = token.replace(/&([^;\s]+);/g, (entity, name) => ENTITIES[name] ?? entity);
      // Spans that touch without a space are drawn apart, such as the two sides of a comparison.
      const touches =
        /\S$/.test(paragraphs[paragraphs.length - 1].text) && /^[^\s.,;:!?)’”]/.test(text);
      if (afterSpan && touches) startParagraph();
      afterSpan = false;
      for (const [index, line] of text.split('\n').entries()) {
        if (index) startParagraph();
        paragraphs[paragraphs.length - 1].text += line;
      }
    }
  }
  return paragraphs;
}

/** A number that is drawn in front of a paragraph belongs to it. */
function joinNumbers(paragraphs: SpokenParagraph[]): SpokenParagraph[] {
  return paragraphs.reduce<SpokenParagraph[]>((joined, paragraph) => {
    const last = joined[joined.length - 1];
    if (last && /^(Step )?\d{1,2}\.?$/.test(last.text)) {
      const separator = last.text.endsWith('.') ? ' ' : /^\d/.test(last.text) ? '. ' : ': ';
      joined[joined.length - 1] = { ...paragraph, text: last.text + separator + paragraph.text };
    } else {
      joined.push(paragraph);
    }
    return joined;
  }, []);
}

const makeSpeakable = (text: string) =>
  text
    // The voices spell these out letter by letter when they are in capitals.
    .replace(/\bGOD\b/g, 'God')
    .replace(/\b(OWE|MAN|OIL)\b/g, word => word.toLowerCase())
    // ... and read this one as the word "who".
    .replace(/\bWHO standard\b/g, 'W.H.O. standard')
    // A line to write on.
    .replace(/_{3,}/g, 'blank')
    .replace(/[✓✔]/g, '')
    .replace(/https?:\/\/\S+( \S+\.html)?/g, '')
    .replace(/\b(\d+)x\b/g, '$1 times')
    .replace(/\b0\d{9,}\b/g, number => [...number].join(' '));

/** The title and text of each page of a book in reading order, matching what the reader shows. */
export function getSpokenPages(pages: PublicationPage[]): SpokenParagraph[][] {
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

  return pages.map(({ title: pageTitle = '', content }, index) => {
    const title = normalize(pageTitle);
    const paragraphs = (
      typeof content === 'string'
        ? joinLines(content)
        : splitMarkup(renderToStaticMarkup(createElement(Fragment, null, content)))
    )
      .map(({ heading, text }) => ({ heading, text: normalize(text) }))
      .filter(({ text }) => isSpeakable(text));

    // The same title on page after page is the header that the book prints above its text.
    const isRunningHeader =
      paragraphs.length > 0 && pages.slice(0, index).some(page => page.title === pageTitle);
    const body = joinNumbers(paragraphs).filter(({ text }) => !isSame(text, title));
    return [...(title && !isRunningHeader ? [{ heading: true, text: title }] : []), ...body]
      .map(({ heading, text }) => ({ heading, text: normalize(makeSpeakable(text)) }))
      .filter(({ text }) => isSpeakable(text));
  });
}

/**
 * The names of the recordings of a book's pages, or null for a page with nothing to read. A name
 * changes with the page's text, so a page that was edited needs, and gets, a new recording.
 */
export function getRecordingNames(pages: PublicationPage[]): (string | null)[] {
  return getSpokenPages(pages).map((paragraphs, index) => {
    if (paragraphs.length === 0) return null;
    const text = paragraphs.map(paragraph => paragraph.text).join('\n');
    const hash = createHash('sha256').update(text).digest('hex').slice(0, 8);
    return `${String(index + 1).padStart(2, '0')}-${hash}`;
  });
}
