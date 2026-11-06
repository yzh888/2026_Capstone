import { useCallback, useEffect, useRef, useState } from 'react';

// Browser speech-to-text for the AI assistant. Uses the Web Speech API
// (Chrome, Edge, Safari) and, while listening, reads the microphone level so
// the voice orb can react to the user's voice. Nothing is sent anywhere by this
// hook: the recognised text is only written into the message box.

interface RecognitionResultList { length: number; [index: number]: { 0: { transcript: string } } }
interface RecognitionEvent { results: RecognitionResultList }
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type VoiceError = 'blocked' | 'noSpeech' | 'failed';

export function useVoiceInput(lang: string) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<VoiceError | null>(null);
  const supported = recognitionCtor() !== null;
  const level = useRef(0);
  const recognition = useRef<Recognition | null>(null);
  const audio = useRef<{ stream: MediaStream; context: AudioContext; frame: number } | null>(null);

  const stopAudio = useCallback(() => {
    const current = audio.current;
    audio.current = null;
    level.current = 0;
    if (!current) return;
    cancelAnimationFrame(current.frame);
    current.stream.getTracks().forEach(track => track.stop());
    void current.context.close().catch(() => {});
  }, []);

  const startAudio = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!recognition.current) { stream.getTracks().forEach(track => track.stop()); return; }
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) { const v = (sample - 128) / 128; sum += v * v; }
        const rms = Math.sqrt(sum / samples.length);
        level.current = level.current * 0.7 + Math.min(1, rms * 4) * 0.3; // smoothed 0..1
        if (audio.current) audio.current.frame = requestAnimationFrame(tick);
      };
      audio.current = { stream, context, frame: requestAnimationFrame(tick) };
    } catch {
      // The level meter is optional; speech recognition reports permission problems itself.
    }
  }, []);

  const stop = useCallback(() => {
    recognition.current?.stop();
  }, []);

  const start = useCallback((base: string, onText: (text: string) => void) => {
    const Ctor = recognitionCtor();
    if (!Ctor || recognition.current) return;
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    const prefix = base.trim();
    rec.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i += 1) transcript += event.results[i][0].transcript;
      transcript = transcript.trim();
      if (transcript) onText(prefix ? `${prefix} ${transcript}` : transcript);
    };
    rec.onerror = (event) => {
      setError(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'blocked'
        : event.error === 'no-speech' ? 'noSpeech' : event.error === 'aborted' ? null : 'failed');
    };
    rec.onend = () => {
      recognition.current = null;
      setListening(false);
      stopAudio();
    };
    recognition.current = rec;
    setError(null);
    setListening(true);
    try {
      rec.start();
      void startAudio();
    } catch {
      recognition.current = null;
      setListening(false);
      setError('failed');
    }
  }, [lang, startAudio, stopAudio]);

  useEffect(() => () => { recognition.current?.abort(); recognition.current = null; stopAudio(); }, [stopAudio]);

  return { supported, listening, error, level, start, stop, clearError: () => setError(null) };
}
