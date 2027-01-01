// Records a book in the voices that the book reader offers, one MP3 per page.
//
//   node scripts/record-book-audio.mjs <kokoro folder> <book id> [voice]
//
// Needs Node 22.18 or later, ffmpeg, and a folder outside this repository that holds:
//   - node_modules with kokoro-js 1.2.1
//   - model/onnx-community/Kokoro-82M-v1.0-ONNX with config.json, tokenizer.json,
//     tokenizer_config.json and onnx/model.onnx from Hugging Face
//
// Pages that already have an up-to-date recording are skipped, so a stopped run can be repeated.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { RECORDED_VOICES, getRecordingPath } from '../components/readAloudRecordings.ts';
import { getSpeechChunks } from '../components/readAloudText.ts';

const VOICES = RECORDED_VOICES.map(({ id }) => id);

const [kokoroFolder, bookId, onlyVoice] = process.argv.slice(2);
if (!kokoroFolder || !bookId || (onlyVoice && !VOICES.includes(onlyVoice))) {
  console.error('Usage: node scripts/record-book-audio.mjs <kokoro folder> <book id> [voice]');
  process.exit(1);
}

// Kokoro silently drops whatever does not fit in 510 speech sounds.
const MAX_CHUNK_LENGTH = 280;
const PAUSE_SECONDS = { chunk: 0.1, paragraph: 0.45, heading: 0.6 };

const root = fileURLToPath(new URL('..', import.meta.url));

// Some books are written as JSX, which only Vite can load.
const vite = await createServer({
  configFile: false,
  root,
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
const { publications } = await vite.ssrLoadModule('/data/publications.tsx');
const { getRecordingNames, getSpokenPages } = await vite.ssrLoadModule(
  '/scripts/book-audio-text.ts'
);
const book = publications.find(({ id }) => id === bookId);
const bookPages = book?.pages ?? (await book?.loadPages?.());
await vite.close();
if (!bookPages) {
  console.error(`There is no book with pages called ${bookId}`);
  process.exit(1);
}

const spokenPages = getSpokenPages(bookPages);
const names = getRecordingNames(bookPages);
const getFile = (voice, name) => join(root, 'public', getRecordingPath(bookId, voice, name));

const kokoroRequire = createRequire(join(resolve(kokoroFolder), 'package.json'));
const { env } = kokoroRequire('@huggingface/transformers');
const { KokoroTTS } = kokoroRequire('kokoro-js');
env.allowRemoteModels = false;
env.localModelPath = join(resolve(kokoroFolder), 'model');
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
  dtype: 'fp32',
  device: 'cpu',
});

async function recordPage(paragraphs, voice, file) {
  const parts = [];
  let sampleRate = 24000;
  for (const { heading, text } of paragraphs) {
    const chunks = getSpeechChunks(undefined, text, MAX_CHUNK_LENGTH);
    for (const [index, chunk] of chunks.entries()) {
      const audio = await tts.generate(chunk, { voice });
      sampleRate = audio.sampling_rate;
      const endsParagraph = index === chunks.length - 1;
      const pause = endsParagraph ? (heading ? 'heading' : 'paragraph') : 'chunk';
      parts.push(audio.audio, new Float32Array(Math.round(PAUSE_SECONDS[pause] * sampleRate)));
    }
  }

  const input = Buffer.concat(
    parts.map(part => Buffer.from(part.buffer, part.byteOffset, part.byteLength))
  );
  const unfinished = `${file}.part`;
  const result = spawnSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-y', '-f', 'f32le', '-ar', String(sampleRate), '-ac', '1', '-i', '-'],
      ...['-af', 'loudnorm=I=-18:TP=-2', '-ar', '24000', '-b:a', '40k', '-f', 'mp3', unfinished],
    ],
    { input, stdio: ['pipe', 'inherit', 'inherit'] }
  );
  if (result.status !== 0) throw result.error ?? new Error(`ffmpeg failed for ${file}`);
  renameSync(unfinished, file);
  return input.length / 4 / sampleRate;
}

for (const voice of onlyVoice ? [onlyVoice] : VOICES) {
  const folder = dirname(getFile(voice, names.find(Boolean)));
  mkdirSync(folder, { recursive: true });
  for (const [index, paragraphs] of spokenPages.entries()) {
    if (!names[index]) continue;
    const file = getFile(voice, names[index]);
    if (existsSync(file)) continue;
    const seconds = await recordPage(paragraphs, voice, file);
    console.log(`${voice} ${names[index]} ${seconds.toFixed(1)}s`);
  }
  for (const file of readdirSync(folder)) {
    if (!names.includes(file.replace(/\.mp3$/, ''))) rmSync(join(folder, file));
  }
}

// The reader offers a book's recordings once it is listed here, so only list complete ones.
const isComplete = VOICES.every(voice =>
  names.every(name => !name || existsSync(getFile(voice, name)))
);
if (isComplete) {
  const manifest = join(root, 'data/book-recordings.json');
  const recordings = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {};
  recordings[bookId] = names;
  writeFileSync(manifest, `${JSON.stringify(recordings, null, 2)}\n`);
}
