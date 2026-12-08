import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Pause, Play, Square, Volume2 } from 'lucide-react';
import { getSpeechChunks } from './readAloudText';
import { rankEnglishVoices } from './readAloudVoices';

interface BookReadAloudProps {
  /** Element holding the text of the current page; empty when the page has no text. */
  contentRef: RefObject<HTMLElement>;
  hasNextPage: boolean;
  onNextPage: () => void;
  pageIndex: number;
  pageTitle?: string;
}

type Status = 'idle' | 'playing' | 'paused';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const isSupported =
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  'SpeechSynthesisUtterance' in window;

const primaryButtonClassName =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-6 py-3 font-bold text-white transition-all hover:bg-red-700 shadow-md';
const selectClassName =
  'max-w-[14rem] rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-gray-700';

/** Reads the open page aloud with the device's own voices, then carries on to the next page. */
export default function BookReadAloud({
  contentRef,
  hasNextPage,
  onNextPage,
  pageIndex,
  pageTitle,
}: BookReadAloudProps) {
  const [status, setStatus] = useState<Status>('idle');
  const [failed, setFailed] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceURI, setVoiceURI] = useState('');
  const [rate, setRate] = useState(1);
  // Until the reader chooses one, use the most natural voice the device has.
  const voice = voices.find(option => option.voiceURI === voiceURI) ?? voices[0];

  const chunkIndexRef = useRef(0);
  // Bumped whenever speech is stopped or restarted, so late events from old speech are ignored.
  const runRef = useRef(0);
  // Chrome can drop the end event of an utterance that nothing references.
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const silence = useCallback(() => {
    runRef.current += 1;
    utteranceRef.current = null;
    window.speechSynthesis.cancel();
  }, []);

  const speak = () => {
    silence();
    setFailed(false);
    setStatus('playing');

    const run = runRef.current;
    const chunks = getSpeechChunks(pageTitle, contentRef.current?.innerText ?? '');

    const speakNextChunk = () => {
      if (chunkIndexRef.current >= chunks.length) {
        chunkIndexRef.current = 0;
        if (hasNextPage) {
          onNextPage();
        } else {
          setStatus('idle');
        }
        return;
      }

      const utterance = new SpeechSynthesisUtterance(chunks[chunkIndexRef.current]);
      utterance.lang = voice?.lang ?? 'en';
      utterance.voice = voice ?? null;
      utterance.rate = rate;
      utterance.onend = () => {
        if (run !== runRef.current) return;
        chunkIndexRef.current += 1;
        speakNextChunk();
      };
      utterance.onerror = event => {
        if (run !== runRef.current) return;
        console.error('Unable to read the page aloud:', event.error);
        silence();
        setStatus('paused');
        setFailed(true);
      };
      utteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
    };

    speakNextChunk();
  };

  // Pausing cancels and later repeats the current piece, because speechSynthesis.pause() is
  // unreliable on Android.
  const pause = useCallback(() => {
    silence();
    setStatus(current => (current === 'playing' ? 'paused' : current));
  }, [silence]);

  const stop = () => {
    silence();
    chunkIndexRef.current = 0;
    setFailed(false);
    setStatus('idle');
  };

  // Lets the effects below run only when the page, voice or speed changes, with current values.
  const restartIfPlayingRef = useRef(() => {});
  useEffect(() => {
    restartIfPlayingRef.current = () => {
      if (status === 'playing') speak();
    };
  });

  // Turning the page, by hand or at the end of a page, moves the reading to the new page.
  useEffect(() => {
    chunkIndexRef.current = 0;
    setFailed(false);
    restartIfPlayingRef.current();
  }, [pageIndex]);

  // Apply a new voice or speed straight away, from the start of the current piece.
  useEffect(() => {
    restartIfPlayingRef.current();
  }, [voiceURI, rate]);

  useEffect(() => {
    if (!isSupported) return;
    const synth = window.speechSynthesis;
    const updateVoices = () => setVoices(rankEnglishVoices(synth.getVoices()));

    updateVoices();
    // Older Safari versions have no addEventListener on speechSynthesis.
    synth.addEventListener?.('voiceschanged', updateVoices);
    // Speech can otherwise outlive the page it came from.
    window.addEventListener('pagehide', pause);

    return () => {
      synth.removeEventListener?.('voiceschanged', updateVoices);
      window.removeEventListener('pagehide', pause);
      silence();
    };
  }, [pause, silence]);

  if (!isSupported) return null;

  return (
    <section
      aria-label="Listen to this book"
      className="rounded-2xl border-2 border-orange-100 bg-white p-4 shadow-md"
    >
      <div className="flex flex-wrap items-center gap-3">
        {status === 'playing' ? (
          <button type="button" onClick={pause} className={primaryButtonClassName}>
            <Pause className="w-5 h-5" />
            Pause
          </button>
        ) : (
          <button type="button" onClick={speak} className={primaryButtonClassName}>
            {status === 'paused' ? <Play className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            {status === 'paused' ? 'Resume' : 'Listen'}
          </button>
        )}

        {status !== 'idle' ? (
          <button
            type="button"
            onClick={stop}
            className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-orange-600 bg-white px-6 py-3 font-bold text-orange-600 transition-all hover:bg-orange-50"
          >
            <Square className="w-5 h-5" />
            Stop
          </button>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
          {voices.length > 1 ? (
            <label className="flex items-center gap-2 text-sm font-medium text-gray-600">
              Voice
              <select
                value={voice?.voiceURI}
                onChange={event => setVoiceURI(event.target.value)}
                className={selectClassName}
              >
                {voices.map(option => (
                  <option key={option.voiceURI} value={option.voiceURI}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="flex items-center gap-2 text-sm font-medium text-gray-600">
            Speed
            <select
              value={rate}
              onChange={event => setRate(Number(event.target.value))}
              className={selectClassName}
            >
              {SPEEDS.map(speed => (
                <option key={speed} value={speed}>
                  {speed}x
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {failed ? (
        <p role="alert" className="mt-3 text-sm text-red-700">
          This page could not be read aloud. Try again or choose another voice.
        </p>
      ) : null}
    </section>
  );
}
