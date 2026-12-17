import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, readApiResponse } from './apiError.ts';
import { API_BASE } from './api.ts';

const SPEECH_API = `${API_BASE}/speech/transcribe`;

type VoiceLike = Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>;

/** Best installed voice for a language: exact tag, then same language, preferring local (offline) voices. */
export function pickVoice<T extends VoiceLike>(voices: readonly T[], speechTag: string): T | null {
  const base = speechTag.split('-')[0].toLowerCase();
  const normalized = (lang: string) => lang.replace('_', '-').toLowerCase();
  const ranked = voices
    .filter(voice => normalized(voice.lang).split('-')[0] === base)
    .sort((a, b) => {
      const exact = Number(normalized(b.lang) === speechTag.toLowerCase()) - Number(normalized(a.lang) === speechTag.toLowerCase());
      return exact !== 0 ? exact : Number(b.localService) - Number(a.localService);
    });
  return ranked[0] ?? null;
}

/** Speaks text with the OS voices, lowered a little so it sounds like the alien. */
/** Speech in a study language. The alien speaks low (pitch 0.7); pronunciation practice uses `{ pitch: 1 }`. */
export function useAlienVoice(speechTag: string, { pitch = 0.7, rate = 0.95 }: { pitch?: number; rate?: number } = {}) {
  const [speaking, setSpeaking] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis.getVoices() : []);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    // Voices load asynchronously in Chromium; the first getVoices() call is often empty.
    const update = () => setVoices(synth.getVoices());
    synth.addEventListener('voiceschanged', update);
    return () => {
      synth.removeEventListener('voiceschanged', update);
      synth.cancel();
    };
  }, []);

  const voice = pickVoice(voices, speechTag);

  const speak = useCallback((text: string, slow = false) => {
    if (!('speechSynthesis' in window) || !text.trim()) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = speechTag;
    if (voice) utterance.voice = voice;
    utterance.pitch = pitch;
    utterance.rate = slow ? rate * 0.7 : rate;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    synth.speak(utterance);
  }, [speechTag, voice, pitch, rate]);

  const stop = useCallback(() => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  return { speak, stop, speaking, hasVoice: voice !== null };
}

export interface Transcription {
  text: string;
  language: string;
  duration: number;
  speechDuration: number;
  /** Silences of 1.5 s or more between phrases. */
  pauses: number;
}

type RecorderState = 'idle' | 'recording' | 'transcribing';

/** Records from the microphone and sends the clip to the local Whisper endpoint. */
export function useVoiceRecorder(language: string, onTranscribed: (result: Transcription) => void) {
  const [state, setState] = useState<RecorderState>('idle');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const discardRef = useRef(false);

  const releaseMic = () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (state !== 'recording') return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [state]);

  // Closing the call mid-recording must not leave the microphone on.
  useEffect(() => () => {
    discardRef.current = true;
    recorderRef.current?.stop();
    releaseMic();
  }, []);

  const transcribe = useCallback(async (blob: Blob) => {
    setState('transcribing');
    try {
      const form = new FormData();
      form.append('audio', blob, 'answer.webm');
      form.append('language', language);
      const res = await fetch(SPEECH_API, { method: 'POST', body: form });
      const data = await readApiResponse<Partial<Transcription>>(res, '녹음을 받아쓰지 못했습니다. 다시 시도해 주세요.');
      if (typeof data.text !== 'string' || !data.text.trim()) {
        throw new ApiRequestError('말소리를 알아듣지 못했습니다. 다시 말해 주세요.');
      }
      onTranscribed({
        text: data.text.trim(),
        language: typeof data.language === 'string' ? data.language : language,
        duration: typeof data.duration === 'number' ? data.duration : 0,
        speechDuration: typeof data.speechDuration === 'number' ? data.speechDuration : 0,
        pauses: typeof data.pauses === 'number' ? data.pauses : 0,
      });
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : '음성 인식 서버에 연결하지 못했습니다. 백엔드를 확인해 주세요.');
    } finally {
      setState('idle');
    }
  }, [language, onTranscribed]);

  const start = useCallback(async () => {
    if (state !== 'idle') return;
    setError('');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setError('마이크를 사용할 수 없습니다. Windows 설정 > 개인 정보 > 마이크에서 데스크톱 앱 접근을 허용해 주세요.');
      return;
    }
    streamRef.current = stream;
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = event => { if (event.data.size > 0) chunks.push(event.data); };
    recorder.onstop = () => {
      releaseMic();
      recorderRef.current = null;
      if (discardRef.current) return;
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      if (blob.size === 0) {
        setState('idle');
        setError('녹음된 소리가 없습니다. 다시 시도해 주세요.');
        return;
      }
      void transcribe(blob);
    };
    recorderRef.current = recorder;
    discardRef.current = false;
    setElapsed(0);
    recorder.start();
    setState('recording');
  }, [state, transcribe]);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  return { state, error, elapsed, start, stop };
}
