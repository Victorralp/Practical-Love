import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { RECORDED_VOICES, getRecordingPath } from '../components/readAloudRecordings';
import { getRecordingNames, getSpokenPages } from '../scripts/book-audio-text';
import recordings from './book-recordings.json';
import { publications } from './publications';

const recordedBooks = publications.filter(({ recordings: names }) => names);

describe('book recordings', () => {
  it('are offered for every recorded book', () => {
    expect(recordedBooks.map(({ id }) => id).sort()).toEqual(Object.keys(recordings).sort());
  });

  // If this fails after editing the book, run scripts/record-book-audio.mjs again.
  it.each(recordedBooks.map(book => [book.id, book] as const))(
    'match the current text of %s',
    async (_, book) => {
      const pages = book.pages ?? (await book.loadPages?.()) ?? [];
      expect(book.recordings).toEqual(getRecordingNames(pages));
    }
  );

  it('exist for every page in every voice', () => {
    const paths = Object.entries(recordings).flatMap(([bookId, names]) =>
      RECORDED_VOICES.flatMap(({ id }) =>
        names.flatMap(name => (name ? getRecordingPath(bookId, id, name) : []))
      )
    );
    expect(paths.filter(path => !existsSync(join('public', path)))).toEqual([]);
  });
});

describe('getSpokenPages', () => {
  const getTexts = (content: string) => getSpokenPages([{ content }])[0].map(({ text }) => text);

  it('reads the title and then the headings and paragraphs of a page', () => {
    const content = createElement(
      'div',
      null,
      createElement('h2', null, 'A start'),
      createElement('p', null, 'Love is ', createElement('em', null, 'patient'), '.'),
      createElement('ul', null, createElement('li', null, 'One'), createElement('li', null, 'Two'))
    );
    expect(getSpokenPages([{ title: 'Chapter One', content }])).toEqual([
      [
        { heading: true, text: 'Chapter One' },
        { heading: true, text: 'A start' },
        { heading: false, text: 'Love is patient.' },
        { heading: false, text: 'One' },
        { heading: false, text: 'Two' },
      ],
    ]);
  });

  it('joins lines that the edge of a printed page cut off', () => {
    expect(
      getTexts('Water carries nutrients to every part of the body\nand cools it.\n\n• Drink often.')
    ).toEqual(['Water carries nutrients to every part of the body and cools it.', 'Drink often.']);
  });

  it('reads a title that repeats on every page only once', () => {
    const pages = ['First.', 'Second.'].map(content => ({ title: 'My Book', content }));
    expect(getSpokenPages(pages).map(page => page.map(({ text }) => text))).toEqual([
      ['My Book', 'First.'],
      ['Second.'],
    ]);
  });

  it('rewrites what the voices would misread', () => {
    expect(getTexts('Pleasing to GOD.\n\nI will begin on ______.')).toEqual([
      'Pleasing to God.',
      'I will begin on blank.',
    ]);
  });
});

describe('getRecordingNames', () => {
  it('numbers the pages and skips those with nothing to read', () => {
    expect(getRecordingNames([{ content: '' }, { content: 'Love never fails.' }])).toEqual([
      null,
      expect.stringMatching(/^02-[0-9a-f]{8}$/),
    ]);
  });
});
