import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones, Loader2, Lock, Square, Volume2 } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type { MasarQuestionAudioMetaDto } from '../../shared/masar.ts';

interface MasarQuestionAudioBarProps {
  organizationId: number;
  attemptId: number;
  attemptItemId: number;
  audio: MasarQuestionAudioMetaDto;
  forceStop?: boolean;
  onAudioUpdated: (nextAudio: MasarQuestionAudioMetaDto) => void;
}

const PREFERRED_ARABIC_LOCALES = ['ar-sa', 'ar-ae', 'ar-kw', 'ar-eg', 'ar-jo', 'ar-qa', 'ar-bh', 'ar'];

function pickBestArabicVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const arabicVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ar'));
  if (!arabicVoices.length) return null;

  for (const preferred of PREFERRED_ARABIC_LOCALES) {
    const exactLocal = arabicVoices.find(
      (v) => v.lang.toLowerCase() === preferred && v.localService
    );
    if (exactLocal) return exactLocal;
    const exactAny = arabicVoices.find((v) => v.lang.toLowerCase() === preferred);
    if (exactAny) return exactAny;
  }

  return arabicVoices[0] ?? null;
}

export const MasarQuestionAudioBar: React.FC<MasarQuestionAudioBarProps> = ({
  organizationId,
  attemptId,
  attemptItemId,
  audio,
  forceStop = false,
  onAudioUpdated,
}) => {
  const [speechSupported] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [requesting, setRequesting] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const mountedRef = useRef(true);

  const stopSpeechNow = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel quirks
      }
    }
    activeUtteranceRef.current = null;
    if (mountedRef.current) {
      setIsSpeaking(false);
    }
  }, []);

  // Load available browser voices cleanly (handles async Chrome/Edge voice loading)
  useEffect(() => {
    mountedRef.current = true;
    if (!speechSupported) return () => {
      mountedRef.current = false;
    };

    const syncVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (mountedRef.current && Array.isArray(list)) {
          setVoices(list);
        }
      } catch {
        // Ignore voice enumeration errors
      }
    };

    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);

    return () => {
      mountedRef.current = false;
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
      stopSpeechNow();
    };
  }, [speechSupported, stopSpeechNow]);

  // Stop speech whenever the question changes or lockdown curtain / submission triggers
  useEffect(() => {
    stopSpeechNow();
    setErrorMessage(null);
  }, [attemptItemId, stopSpeechNow]);

  useEffect(() => {
    if (forceStop) {
      stopSpeechNow();
    }
  }, [forceStop, stopSpeechNow]);

  const handlePlay = async () => {
    if (requesting || isSpeaking || audio.remainingPlays <= 0) return;
    setErrorMessage(null);

    if (!speechSupported) {
      setErrorMessage(
        'المتصفح الحالي لا يدعم القراءة الصوتية الآلية (Web Speech API). يمكنك قراءة النص مباشرة أو استخدام متصفح Chrome / Edge.'
      );
      return;
    }

    setRequesting(true);
    try {
      // Reserve 1 listen atomically on the server BEFORE speaking
      const res = await apiClient.consumeMasarItemAudioPlay(
        organizationId,
        attemptId,
        attemptItemId
      );
      if (!mountedRef.current) return;

      onAudioUpdated(res.audio);

      const textToSpeak = (res.audio.speechTextAr || audio.speechTextAr || '').trim();
      if (!textToSpeak) {
        setErrorMessage('تعذّر تجهيز النص الصوتي لهذا السؤال.');
        return;
      }

      stopSpeechNow();

      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      const currentVoices = voices.length ? voices : window.speechSynthesis.getVoices();
      const arabicVoice = pickBestArabicVoice(currentVoices);

      if (arabicVoice) {
        utterance.voice = arabicVoice;
        utterance.lang = arabicVoice.lang;
      } else {
        utterance.lang = 'ar-SA';
      }

      utterance.rate = Math.max(0.75, Math.min(1.1, res.audio.speechRate || 0.9));
      utterance.pitch = 1;
      utterance.volume = 1;

      utterance.onstart = () => {
        if (mountedRef.current) {
          setIsSpeaking(true);
        }
      };
      utterance.onend = () => {
        activeUtteranceRef.current = null;
        if (mountedRef.current) {
          setIsSpeaking(false);
        }
      };
      utterance.onerror = (ev) => {
        activeUtteranceRef.current = null;
        if (mountedRef.current) {
          setIsSpeaking(false);
          // Ignore intentional 'canceled' / 'interrupted' errors caused by stop button or navigation
          if (ev.error !== 'canceled' && ev.error !== 'interrupted') {
            setErrorMessage(
              'تعذّر تشغيل الصوت في المتصفح. تأكد من رفع مستوى الصوت وعدم كتم التبويب.'
            );
          }
        }
      };

      activeUtteranceRef.current = utterance;
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      if (mountedRef.current) {
        const msg = err instanceof Error ? err.message : 'تعذّر بدء القراءة الصوتية.';
        setErrorMessage(msg);
      }
    } finally {
      if (mountedRef.current) {
        setRequesting(false);
      }
    }
  };

  if (!audio.enabled) return null;

  const isExhausted = audio.remainingPlays <= 0 && !isSpeaking;
  const isListeningItem = audio.reason === 'listening_item';

  return (
    <div
      className={`rounded-xl border p-4 transition-colors ${
        isSpeaking
          ? 'bg-teal-50/70 border-[#0F5C5C]/40'
          : isExhausted
            ? 'bg-[#F7F9FA] border-slate-200'
            : 'bg-[#F7F9FA] border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              isSpeaking
                ? 'bg-[#0F5C5C] text-white'
                : isExhausted
                  ? 'bg-slate-200 text-slate-500'
                  : 'bg-teal-50 text-[#0F5C5C] border border-teal-200/80'
            }`}
          >
            {isListeningItem ? (
              <Headphones className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900">{audio.labelAr}</span>
              {isSpeaking && (
                <span className="text-[11px] font-semibold text-[#0F5C5C]">
                  • جاري القراءة الآن...
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{audio.helperNoteAr}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Server-Tracked Remaining Listens Indicator */}
          <div className="text-left">
            <div className="flex items-center justify-end gap-1 mb-1">
              {Array.from({ length: audio.maxPlays }).map((_, idx) => {
                const used = idx < audio.playCount;
                return (
                  <span
                    key={idx}
                    className={`h-1.5 w-6 rounded-full transition-colors ${
                      used ? 'bg-slate-300' : 'bg-[#0F5C5C]'
                    }`}
                  />
                );
              })}
            </div>
            <div className="text-[11px] font-semibold tabular-nums text-slate-600">
              {audio.remainingPlays > 0
                ? `متبقي ${audio.remainingPlays} من ${audio.maxPlays} استماع`
                : `استُنفِد الحد الأقصى (${audio.maxPlays}/${audio.maxPlays})`}
            </div>
          </div>

          {isSpeaking ? (
            <button
              type="button"
              onClick={stopSpeechNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>إيقاف القراءة</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={requesting || audio.remainingPlays <= 0}
              onClick={() => void handlePlay()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white transition-colors"
            >
              {requesting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>جاري التحضير...</span>
                </>
              ) : audio.remainingPlays <= 0 ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>انتهت مرات الاستماع</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>
                    {audio.playCount === 0 ? 'استمع للسؤال' : 'إعادة الاستماع (الأخيرة)'}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="mt-3 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
          {errorMessage}
        </div>
      )}
    </div>
  );
};
