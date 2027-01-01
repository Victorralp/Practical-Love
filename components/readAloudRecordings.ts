/** The voices that books are recorded in, best first. The ids are Kokoro's names for them. */
export const RECORDED_VOICES = [
  { id: 'af_heart', name: 'Female' },
  { id: 'am_michael', name: 'Male' },
];

export const getRecordingPath = (bookId: string, voiceId: string, recordingName: string) =>
  `/publications/audio/${bookId}/${voiceId}/${recordingName}.mp3`;
