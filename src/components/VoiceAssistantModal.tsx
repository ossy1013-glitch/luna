import { useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Volume2, X } from 'lucide-react';
import type { LanguageCode } from '../types/luna';

interface VoiceAssistantModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  onChangeVoice: (voice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr') => void;
}

export function VoiceAssistantModal({
  open,
  onClose,
  language,
  voiceName,
  onChangeVoice,
}: VoiceAssistantModalProps) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  if (!open) return null;

  const speakResponse = async (text: string) => {
    try {
      const res = await fetch('/api/gemini/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 1500), voiceName }),
      });
      const data = await res.json();
      if (res.ok && data.audioDataUrl) {
        const audio = new Audio(data.audioDataUrl);
        await audio.play();
        return;
      }
    } catch {
      // Fall back to Web Speech API
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 1500)));
    }
  };

  const processAudioBlob = async (blob: Blob) => {
    setBusy(true);
    setError('');
    try {
      const base64 = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
        r.readAsDataURL(blob);
      });

      const trRes = await fetch('/api/gemini/audio/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: base64, mimeType: blob.type || 'audio/webm', language: 'auto' }),
      });
      const trData = await trRes.json();
      if (!trRes.ok) throw new Error(trData.error || 'Transcription failed');
      const userText = (trData.transcript || '').trim();
      if (!userText) throw new Error('No speech detected.');

      const nextTurns = [...turns, { role: 'user' as const, text: userText }];
      setTurns(nextTurns);

      const chatRes = await fetch('/api/gemini/utility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'voice_reply',
          content: `Respond conversationally and concisely in the exact same language as this spoken message: ${userText}`,
        }),
      });
      const chatData = await chatRes.json();
      if (!chatRes.ok) throw new Error(chatData.error || 'Assistant reply failed');

      setTurns((prev) => [...prev, { role: 'assistant', text: chatData.result }]);
      await speakResponse(chatData.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice processing error.');
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = async () => {
    setError('');
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        processAudioBlob(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone permission denied or unavailable in this browser.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Volume2 className="w-5 h-5 text-[#7C52DC] dark:text-[#9670F5]" />
            <h2 className="font-display text-lg font-semibold text-[#14131A] dark:text-[#F2F2F6]">
              LUNA Voice Assistant
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice assistant"
            className="p-1.5 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:bg-[#F1F0F6] dark:hover:bg-[#202027] transition-colors duration-150"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          <label className="text-xs font-medium text-[#666474] dark:text-[#9492A2]">
            Assistant Voice
          </label>
          <select
            value={voiceName}
            onChange={(e) => onChangeVoice(e.target.value as typeof voiceName)}
            className="px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
          >
            <option value="Kore">Kore (Balanced)</option>
            <option value="Puck">Puck (Bright)</option>
            <option value="Charon">Charon (Deep)</option>
            <option value="Fenrir">Fenrir (Crisp)</option>
            <option value="Zephyr">Zephyr (Warm)</option>
          </select>
        </div>

        <div className="h-52 overflow-y-auto rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] p-3.5 space-y-2.5">
          {turns.length === 0 ? (
            <p className="text-xs text-[#666474] dark:text-[#9492A2] text-center pt-16">
              Press the microphone button below to start a spoken conversation in any supported language.
            </p>
          ) : (
            turns.map((turn, idx) => (
              <div
                key={idx}
                className={`p-2.5 rounded-xl text-xs ${
                  turn.role === 'user'
                    ? 'bg-[#F1F0F6] dark:bg-[#202027] ms-8 text-[#14131A] dark:text-[#F2F2F6]'
                    : 'bg-white dark:bg-[#18181D] border border-[#E6E5EE] dark:border-[#2A2A34] me-8 text-[#14131A] dark:text-[#F2F2F6]'
                }`}
              >
                <div className="font-semibold mb-0.5 text-[#7C52DC] dark:text-[#B69BFF]">
                  {turn.role === 'user' ? 'You' : 'LUNA AI'}
                </div>
                <div>{turn.text}</div>
              </div>
            ))
          )}
        </div>

        {error && (
          <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-2.5">
            {error}
          </p>
        )}

        <div className="flex justify-center">
          <button
            type="button"
            onClick={toggleMic}
            disabled={busy}
            className={`inline-flex items-center gap-2.5 px-6 py-2.5 rounded-xl text-sm font-semibold text-white transition-all duration-150 ${
              recording
                ? 'bg-red-500 hover:bg-red-600'
                : 'bg-[#7C52DC] dark:bg-[#9670F5] hover:opacity-90'
            } disabled:opacity-50`}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : recording ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
            <span>
              {busy ? 'Processing Speech...' : recording ? 'Tap to Send Speech' : 'Start Speaking'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
