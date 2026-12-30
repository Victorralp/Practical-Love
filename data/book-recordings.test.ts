import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RECORDED_VOICES, getRecordingPath } from '../components/readAloudRecordings';
import { getRecordingName, getSpokenParagraphs } from '../scripts/book-audio-text';
import recordings from './book-recordings.json';
import practicalLove from './study-editions/practical-love.json';
import visionForChurches from './study-editions/vision-for-churches-and-clinics.json';

describe('book recordings', () => {
  // If this fails after editing the book, run scripts/record-book-audio.mjs again.
  it.each([
    ['practical-love', practicalLove],
    ['vision-for-churches-and-clinics', visionForChurches],
  ] as const)('match the current text of %s', (bookId, edition) => {
    expect(recordings[bookId]).toEqual(edition.sections.map(getRecordingName));
  });

  it('exist for every page in every voice', () => {
    const paths = Object.entries(recordings).flatMap(([bookId, names]) =>
      RECORDED_VOICES.flatMap(({ id }) => names.map(name => getRecordingPath(bookId, id, name)))
    );
    expect(paths.filter(path => !existsSync(join('public', path)))).toEqual([]);
  });
});

describe('getSpokenParagraphs', () => {
  it('reads the title and then each block, without formatting marks', () => {
    const section = {
      title: 'Chapter One',
      blocks: [
        { type: 'h', text: 'A start' },
        { type: 'p', text: 'Love is *patient*.' },
        { type: 'list', items: ['One', '**Two**'] },
      ],
    };
    expect(getSpokenParagraphs(section)).toEqual([
      { heading: true, text: 'Chapter One' },
      { heading: true, text: 'A start' },
      { heading: false, text: 'Love is patient.' },
      { heading: false, text: 'One' },
      { heading: false, text: 'Two' },
    ]);
  });
});
