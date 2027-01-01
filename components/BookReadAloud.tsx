import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Pause, Play, Square, Volume2 } from 'lucide-react';
import { RECORDED_VOICES, getRecordingPath } from './readAloudRecordings';
import { getSpeechChunks, getStallTimeout } from './readAloudText';
import { rankEnglishVoices } from './readAloudVoices';

interface BookReadAloudProps {
  bookId: string;
  /** Element holding the text of the current page; empty when the page has no text. */
  contentRef: RefObject<HTMLElement>;
  hasNextPage: boolean;
  onNextPage: () => void;
  pageIndex: number;
  pageTitle?: string;
  /** Names of the recordings of the pages when the book has been recorded, null for empty pages. */
  recordings?: (string | null)[];
}

type Status = 'idle' | 'playing' | 'paused';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const isSpeechSupported =
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  'SpeechSynthesisUtterance' in window;

const primaryButtonClassName =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-6 py-3 font-bold text-white transition-all hover:bg-red-700 shadow-md';
const selectClassName =
  'max-w-[14rem] rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-gray-700';

/**
 * Reads the open page aloud, then carries on to the next page. Plays the book's recordings when it
 * has them, and otherwise, or when the reader prefers, uses the device's own voices.
 */
export default function BookReadAloud({
  bookId,
  contentRef,
  hasNextPage,
  onNextPage,
  pageIndex,
  pageTitle,
  recordings,
}: BookReadAloudProps) {
  const [status, setStatus] = useState<Status>('idle');
  const [failed, setFailed] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceId, setVoiceId] = useState('');
  const [rate, setRate] = useState(1);
  // Until the reader chooses one, use a recorded voice or else the most natural one on the device.
  const recordedVoices = recordings ? RECORDED_VOICES : [];
  const chosenDeviceVoice = voices.find(option => option.voiceURI === voiceId);
  const recordedVoice = chosenDeviceVoice
    ? undefined
    : (recordedVoices.find(option => option.id === voiceId) ?? recordedVoices[0]);
  const deviceVoice = chosenDeviceVoice ?? voices[0];

  const chunkIndexRef = useRef(0);
  // Bumped whenever reading is stopped or restarted, so late events from before are ignored.
  const runRef = useRef(0);
  // Chrome can drop the end event of an utterance that nothing references.
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  // Some browsers stop speaking without an end or error event, which would leave the reading stuck.
  const stallTimerRef = useRef<number>();
  const stallCountRef = useRef(0);
  // One element plays every page, because iPhones only let an element that was started by a tap
  // go on to play something else.
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // How much of the page's recording has played, from 0 to 1, so that the other recorded voice can
  // carry on from about the same place.
  const progressRef = useRef(0);

  const silence = useCallback(() => {
    runRef.current += 1;
    utteranceRef.current = null;
    window.clearTimeout(stallTimerRef.current);
    audioRef.current?.pause();
    if (isSpeechSupported) window.speechSynthesis.cancel();
  }, []);

  // Also keeps headphone and lock screen buttons from restarting a recording that is done with.
  const unloadRecording = useCallback(() => {
    const audio = audioRef.current;
    if (!audio?.hasAttribute('src')) return;
    audio.removeAttribute('src');
    audio.load();
  }, []);

  // Pausing speech cancels and later repeats the current piece, because speechSynthesis.pause() is
  // unreliable on Android.
  const pause = useCallback(() => {
    silence();
    setStatus(current => (current === 'playing' ? 'paused' : current));
  }, [silence]);

  const fail = (error: unknown) => {
    console.error('Unable to read the page aloud:', error);
    silence();
    unloadRecording();
    setStatus('paused');
    setFailed(true);
  };

  const finishPage = () => {
    chunkIndexRef.current = 0;
    progressRef.current = 0;
    if (hasNextPage) {
      onNextPage();
    } else {
      unloadRecording();
      setStatus('idle');
    }
  };

  const playRecording = (src: string) => {
    const run = runRef.current;
    const audio = (audioRef.current ??= new Audio());
    chunkIndexRef.current = 0;

    audio.ontimeupdate = () => {
      if (audio.duration) progressRef.current = audio.currentTime / audio.duration;
    };
    // Headphone and lock screen buttons can also pause and resume the recording.
    audio.onplay = () => setStatus('playing');
    audio.onpause = () => {
      if (audio.paused && !audio.ended && audio.hasAttribute('src')) pause();
    };
    audio.onended = finishPage;
    audio.onerror = () => {
      if (audio.error) fail(audio.error);
    };

    if (audio.getAttribute('src') !== src) {
      const startAt = progressRef.current;
      audio.onloadedmetadata = () => {
        if (startAt) audio.currentTime = startAt * audio.duration;
      };
      audio.src = src;
    }
    // Loading a recording resets the speed to the default one.
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
    audio.play().catch(error => {
      if (run === runRef.current) fail(error);
    });
  };

  const speakPage = () => {
    const run = runRef.current;
    const chunks = getSpeechChunks(pageTitle, contentRef.current?.innerText ?? '');

    const speakNextChunk = () => {
      if (chunkIndexRef.current >= chunks.length) {
        finishPage();
        return;
      }

      const chunk = chunks[chunkIndexRef.current];
      const utterance = new SpeechSynthesisUtterance(chunk);
      let started = false;
      const watchForStall = () => {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = window.setTimeout(
          () => {
            stallCountRef.current += 1;
            if (stallCountRef.current > 1) {
              fail('the voice stopped responding');
              return;
            }
            // Carry on after a piece that was begun, and try one that never began again.
            if (started) chunkIndexRef.current += 1;
            silence();
            speakPage();
          },
          getStallTimeout(chunk, rate)
        );
      };
      const noteProgress = () => {
        if (run !== runRef.current) return;
        started = true;
        watchForStall();
      };
      utterance.lang = deviceVoice?.lang ?? 'en';
      utterance.voice = deviceVoice ?? null;
      utterance.rate = rate;
      utterance.onstart = noteProgress;
      utterance.onboundary = noteProgress;
      utterance.onend = () => {
        if (run !== runRef.current) return;
        window.clearTimeout(stallTimerRef.current);
        stallCountRef.current = 0;
        chunkIndexRef.current += 1;
        speakNextChunk();
      };
      utterance.onerror = event => {
        if (run === runRef.current) fail(event.error);
      };
      utteranceRef.current = utterance;
      watchForStall();
      window.speechSynthesis.speak(utterance);
    };

    speakNextChunk();
  };

  const play = () => {
    silence();
    stallCountRef.current = 0;
    setFailed(false);
    setStatus('playing');
    if (recordings && recordedVoice) {
      const recording = recordings[pageIndex];
      if (recording) {
        playRecording(getRecordingPath(bookId, recordedVoice.id, recording));
      } else {
        finishPage();
      }
    } else {
      unloadRecording();
      progressRef.current = 0;
      speakPage();
    }
  };

  const stop = () => {
    silence();
    unloadRecording();
    chunkIndexRef.current = 0;
    progressRef.current = 0;
    setFailed(false);
    setStatus('idle');
  };

  // Lets the effects below run only when the page, voice or speed changes, with current values.
  const restartIfPlayingRef = useRef(() => {});
  useEffect(() => {
    restartIfPlayingRef.current = () => {
      if (status === 'playing') {
        play();
      } else {
        unloadRecording();
      }
    };
  });

  // Turning the page, by hand or at the end of a page, moves the reading to the new page.
  useEffect(() => {
    chunkIndexRef.current = 0;
    progressRef.current = 0;
    setFailed(false);
    restartIfPlayingRef.current();
  }, [pageIndex]);

  // Apply a new voice or speed straight away, from the same place in a recording or from the start
  // of the piece being spoken.
  useEffect(() => {
    restartIfPlayingRef.current();
  }, [voiceId, rate]);

  useEffect(() => {
    if (!isSpeechSupported) return;
    const synth = window.speechSynthesis;
    const updateVoices = () => setVoices(rankEnglishVoices(synth.getVoices()));

    updateVoices();
    // Older Safari versions have no addEventListener on speechSynthesis.
    synth.addEventListener?.('voiceschanged', updateVoices);
    return () => synth.removeEventListener?.('voiceschanged', updateVoices);
  }, []);

  // Speech can otherwise outlive the page it came from.
  useEffect(() => {
    window.addEventListener('pagehide', pause);
    return () => {
      window.removeEventListener('pagehide', pause);
      silence();
      unloadRecording();
    };
  }, [pause, silence, unloadRecording]);

  if (!isSpeechSupported && !recordings) return null;

  const deviceVoiceOptions = voices.map(option => (
    <option key={option.voiceURI} value={option.voiceURI}>
      {option.name}
    </option>
  ));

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
          <button type="button" onClick={play} className={primaryButtonClassName}>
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
          {recordedVoices.length + voices.length > 1 ? (
            <label className="flex items-center gap-2 text-sm font-medium text-gray-600">
              Voice
              <select
                value={recordedVoice?.id ?? deviceVoice?.voiceURI}
                onChange={event => setVoiceId(event.target.value)}
                className={selectClassName}
              >
                {recordedVoices.map(option => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
                {recordedVoices.length && voices.length ? (
                  <optgroup label="Voices on this device">{deviceVoiceOptions}</optgroup>
                ) : (
                  deviceVoiceOptions
                )}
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
