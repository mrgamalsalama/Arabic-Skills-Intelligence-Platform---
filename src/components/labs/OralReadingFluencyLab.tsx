import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Mic,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  ORF_BENCHMARK_DISCLAIMER_AR,
  ORF_BENCHMARK_STATUS_META,
  ORF_STAGE_BENCHMARKS,
  type OralFluencyAttemptDto,
  type OralFluencyGradeBand,
  type OralFluencyPassageDef,
} from '../../shared/oralFluency.ts';

interface OralReadingFluencyLabProps {
  organizationId: number | null;
}

const GRADE_BAND_ORDER: OralFluencyGradeBand[] = ['1-3', '4-6', '7-9', '10-12'];
const MAX_RECORDING_SECONDS = 90;

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'audio/webm';
}

function normalizeMimeForServer(rawMime: string): string {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() || 'audio/webm';
  if (
    base === 'audio/webm' ||
    base === 'audio/wav' ||
    base === 'audio/mp3' ||
    base === 'audio/mpeg' ||
    base === 'audio/ogg' ||
    base === 'audio/mp4' ||
    base === 'audio/x-m4a' ||
    base === 'audio/aac'
  ) {
    return base;
  }
  return 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!base64) {
        reject(new Error('تعذّر تجهيز ملف التسجيل الصوتي للإرسال.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('حدث خطأ أثناء قراءة التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatAttemptDateAr(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ar-SA', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function OralReadingFluencyLab({ organizationId }: OralReadingFluencyLabProps) {
  const [passages, setPassages] = useState<OralFluencyPassageDef[]>([]);
  const [attempts, setAttempts] = useState<OralFluencyAttemptDto[]>([]);
  const [bestWcpm, setBestWcpm] = useState<number | null>(null);
  const [latestWcpm, setLatestWcpm] = useState<number | null>(null);
  const [wcpmGrowthDelta, setWcpmGrowthDelta] = useState<number | null>(null);
  const [selectedBand, setSelectedBand] = useState<OralFluencyGradeBand>('4-6');
  const [selectedPassageCode, setSelectedPassageCode] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Microphone recording state
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState<string>('audio/webm');
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordedDurationSec, setRecordedDurationSec] = useState<number>(0);

  // Evaluation & active result state
  const [submitting, setSubmitting] = useState(false);
  const [activeAttempt, setActiveAttempt] = useState<OralFluencyAttemptDto | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtMsRef = useRef<number>(0);

  const cleanupStream = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cleanupStream();
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }
    };
  }, [cleanupStream, recordedAudioUrl]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getOralFluencyCatalog(organizationId);
      setPassages(data.passages);
      setAttempts(data.attempts);
      setBestWcpm(data.bestWcpm);
      setLatestWcpm(data.latestWcpm);
      setWcpmGrowthDelta(data.wcpmGrowthDelta);
      setSelectedBand(data.recommendedGradeBand);

      const firstInBand =
        data.passages.find((p) => p.gradeBand === data.recommendedGradeBand) ??
        data.passages[0];
      if (firstInBand) {
        setSelectedPassageCode((prev) =>
          prev && data.passages.some((p) => p.passageCode === prev)
            ? prev
            : firstInBand.passageCode
        );
      }
      if (data.attempts.length > 0 && !activeAttempt) {
        setActiveAttempt(data.attempts[0]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذّر تحميل مختبر الطلاقة القرائية الشفوية.'
      );
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const passagesInBand = useMemo(
    () => passages.filter((p) => p.gradeBand === selectedBand),
    [passages, selectedBand]
  );

  const activePassage = useMemo(() => {
    return (
      passages.find((p) => p.passageCode === selectedPassageCode) ??
      passagesInBand[0] ??
      passages[0] ??
      null
    );
  }, [passages, passagesInBand, selectedPassageCode]);

  const resetRecording = useCallback(() => {
    if (recordedAudioUrl) {
      URL.revokeObjectURL(recordedAudioUrl);
    }
    setRecordedBlob(null);
    setRecordedAudioUrl(null);
    setRecordedDurationSec(0);
    setElapsedSeconds(0);
    setError(null);
  }, [recordedAudioUrl]);

  const handleSelectBand = (band: OralFluencyGradeBand) => {
    if (isRecording) return;
    setSelectedBand(band);
    const first = passages.find((p) => p.gradeBand === band);
    if (first) {
      setSelectedPassageCode(first.passageCode);
    }
    resetRecording();
  };

  const handleSelectPassage = (code: string) => {
    if (isRecording) return;
    setSelectedPassageCode(code);
    resetRecording();
  };

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
  }, []);

  const startRecording = async () => {
    setError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setError('المتصفح الحالي لا يدعم التسجيل عبر الميكروفون. يُرجى استخدام متصفح حديث.');
      return;
    }

    resetRecording();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = pickSupportedAudioMimeType();
      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      startedAtMsRef.current = Date.now();
      setRecordedMime(normalizeMimeForServer(recorder.mimeType || preferredMime));

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const elapsedSec = Math.max(
          1,
          Math.round((Date.now() - startedAtMsRef.current) / 1000)
        );
        const finalMime = normalizeMimeForServer(recorder.mimeType || preferredMime);
        const blob = new Blob(chunksRef.current, { type: finalMime });
        cleanupStream();

        if (blob.size < 256) {
          setError('لم يُلتقط صوت كافٍ في التسجيل. تأكّد من تفعيل الميكروفون ثم أعد المحاولة.');
          return;
        }

        const url = URL.createObjectURL(blob);
        setRecordedBlob(blob);
        setRecordedMime(finalMime);
        setRecordedAudioUrl(url);
        setRecordedDurationSec(elapsedSec);
      };

      recorder.start(250);
      setIsRecording(true);
      setElapsedSeconds(0);

      timerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAtMsRef.current) / 1000);
        setElapsedSeconds(secs);
        if (secs >= MAX_RECORDING_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      cleanupStream();
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'تم رفض إذن الوصول إلى الميكروفون. اسمح للمتصفح باستخدام الميكروفون ثم أعد المحاولة.'
          : 'تعذّر بدء التسجيل الصوتي عبر الميكروفون. تحقّق من توصيل الميكروفون وصلاحيات المتصفح.';
      setError(msg);
    }
  };

  const handleAnalyzeRecording = async () => {
    if (!activePassage || !recordedBlob) return;
    if (recordedDurationSec < 5) {
      setError('مدة التسجيل قصيرة جدًا (أقل من ٥ ثوانٍ). اقرأ النص كاملًا بصوت واضح ثم أوقف التسجيل.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const audioBase64 = await blobToBase64(recordedBlob);
      const res = await apiClient.submitOralFluencyAttempt({
        organizationId,
        passageCode: activePassage.passageCode,
        durationSeconds: recordedDurationSec,
        audioBase64,
        audioMimeType: recordedMime,
      });

      const nextAttempts = [res.attempt, ...attempts.filter((a) => a.id !== res.attempt.id)];
      setAttempts(nextAttempts);
      setActiveAttempt(res.attempt);

      const nextBest = Math.max(...nextAttempts.map((a) => a.wcpm));
      setBestWcpm(nextBest);
      setLatestWcpm(res.attempt.wcpm);
      if (nextAttempts.length >= 2) {
        const oldest = nextAttempts[nextAttempts.length - 1];
        setWcpmGrowthDelta(res.attempt.wcpm - oldest.wcpm);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذّر تحليل التسجيل الصوتي وحساب الطلاقة القرائية.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  const stageNorm = ORF_STAGE_BENCHMARKS[selectedBand];

  return (
    <div className="space-y-5">
      {/* Header & Longitudinal Summary Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#0F5C5C]">
              مختبر الطلاقة القرائية الشفوية · قياس WCPM ودقة القراءة الجهرية
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900">
              اقرأ النص المضبوط بالشكل بصوت واضح لقياس سرعتك ودقتك القرائية
            </h2>
            <p className="text-xs text-slate-600">
              يُحوّل صوتك آليًا إلى نص ويُقارن كلمةً بكلمة مع النص الأصلي لاستخراج عدد الكلمات الصحيحة
              في الدقيقة (WCPM) وتحديد الكلمات التي تحتاج مراجعة.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 shrink-0">
            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-center min-w-[92px]">
              <div className="text-[11px] text-slate-500">أحدث طلاقة</div>
              <div className="font-display text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {latestWcpm !== null ? `${latestWcpm}` : '—'}
              </div>
              <div className="text-[10px] text-slate-500">كلمة / دقيقة</div>
            </div>
            <div className="px-3.5 py-2.5 bg-teal-50/70 border border-teal-200 rounded-lg text-center min-w-[92px]">
              <div className="text-[11px] text-[#0F5C5C]">أعلى رقم</div>
              <div className="font-display text-lg font-bold text-[#0F5C5C] tabular-nums mt-0.5">
                {bestWcpm !== null ? `${bestWcpm}` : '—'}
              </div>
              <div className="text-[10px] text-slate-500">WCPM</div>
            </div>
            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-center min-w-[92px]">
              <div className="text-[11px] text-slate-500">التطوّر</div>
              <div
                className={`font-display text-lg font-bold tabular-nums mt-0.5 ${
                  wcpmGrowthDelta === null
                    ? 'text-slate-400'
                    : wcpmGrowthDelta >= 0
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                }`}
              >
                {wcpmGrowthDelta === null
                  ? '—'
                  : `${wcpmGrowthDelta >= 0 ? '+' : ''}${wcpmGrowthDelta}`}
              </div>
              <div className="text-[10px] text-slate-500">عن أول محاولة</div>
            </div>
          </div>
        </div>

        {/* Stage Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="inline-flex flex-wrap items-center gap-1.5">
            {GRADE_BAND_ORDER.map((band) => {
              const info = ORF_STAGE_BENCHMARKS[band];
              const isSelected = band === selectedBand;
              return (
                <button
                  key={band}
                  type="button"
                  disabled={isRecording}
                  onClick={() => handleSelectBand(band)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {info.labelAr}
                </button>
              );
            })}
          </div>
          <div className="text-xs text-slate-600 tabular-nums">
            المعيار التأسيسي الأولي:{' '}
            <span className="font-bold text-[#0F5C5C]">{stageNorm.benchmarkWcpm} كلمة/دقيقة</span>
            {' · '}المستوى المتفوّق:{' '}
            <span className="font-semibold text-emerald-700">{stageNorm.stretchWcpm}+</span>
          </div>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          {ORF_BENCHMARK_DISCLAIMER_AR}
        </p>

        {/* Passage Selector Cards */}
        <div className="grid sm:grid-cols-2 gap-3">
          {passagesInBand.map((passage) => {
            const isSelected = activePassage?.passageCode === passage.passageCode;
            const bestForPassage = attempts
              .filter((a) => a.passageCode === passage.passageCode)
              .reduce<number | null>((max, a) => (max === null || a.wcpm > max ? a.wcpm : max), null);

            return (
              <button
                key={passage.passageCode}
                type="button"
                disabled={isRecording}
                onClick={() => handleSelectPassage(passage.passageCode)}
                className={`text-right p-3.5 rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
                  isSelected
                    ? 'bg-teal-50/60 border-[#0F5C5C]'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-sm text-slate-900">
                      {passage.titleAr}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {passage.genreAr} · {passage.wordCount} كلمة مضبوطة بالشكل
                    </div>
                  </div>
                  {bestForPassage !== null && (
                    <span className="text-xs font-bold text-[#0F5C5C] tabular-nums shrink-0">
                      أفضل: {bestForPassage} WCPM
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Active Reading Sheet + Recorder Controls */}
      {activePassage && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900">
                {activePassage.titleAr}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {activePassage.stageLabelAr} · {activePassage.genreAr} · {activePassage.wordCount}{' '}
                كلمة · المعيار {activePassage.benchmarkWcpm} كلمة/دقيقة
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 tabular-nums">
              <Clock className="w-4 h-4 text-[#0F5C5C]" />
              <span>الحد الأقصى للتسجيل: {MAX_RECORDING_SECONDS} ثانية</span>
            </div>
          </div>

          {/* Crisp Vocalized Arabic Reading Passage */}
          <div className="bg-[#FAFBF9] border border-slate-200 rounded-xl p-6">
            <p
              dir="rtl"
              className="text-xl sm:text-2xl leading-[2.3] text-slate-900 font-medium tracking-normal select-text"
            >
              {activePassage.vocalizedTextAr}
            </p>
          </div>

          {/* Recorder Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex flex-wrap items-center gap-3">
              {!isRecording ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void startRecording()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F5C5C] hover:bg-[#0c4a4a] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Mic className="w-4 h-4" />
                  <span>{recordedBlob ? 'تسجيل محاولة جديدة' : 'ابدأ القراءة الجهرية الآن'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span>أوقف التسجيل</span>
                </button>
              )}

              {isRecording && (
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold tabular-nums">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                  <span>جاري التسجيل · {formatTimer(elapsedSeconds)}</span>
                </div>
              )}

              {!isRecording && recordedBlob && (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleAnalyzeRecording()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>
                      {submitting
                        ? 'جاري التحليل الصوتي وحساب WCPM...'
                        : 'تحليل الطلاقة وحساب WCPM'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={resetRecording}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>مسح التسجيل</span>
                  </button>
                </>
              )}
            </div>

            {!isRecording && recordedAudioUrl && (
              <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                <Volume2 className="w-4 h-4 text-[#0F5C5C] shrink-0" />
                <audio controls src={recordedAudioUrl} className="h-8 max-w-[220px]" />
                <span className="text-xs text-slate-500 tabular-nums shrink-0">
                  {recordedDurationSec} ث
                </span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Detailed Word-by-Word Alignment & Pedagogical Result */}
      {activeAttempt && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="text-xs font-semibold text-[#0F5C5C]">
                نتيجة قياس الطلاقة القرائية · {activeAttempt.passageTitleAr}
              </div>
              <div
                className={`font-display text-base font-bold mt-0.5 ${
                  ORF_BENCHMARK_STATUS_META[activeAttempt.benchmarkStatus]?.toneClass ??
                  'text-slate-900'
                }`}
              >
                {activeAttempt.benchmarkLabelAr}
              </div>
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {formatAttemptDateAr(activeAttempt.createdAt)} · مدة القراءة{' '}
              {activeAttempt.durationSeconds} ثانية
            </div>
          </div>

          {/* 4 KPI Tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200">
              <div className="flex items-center justify-between text-xs text-[#0F5C5C]">
                <span>الطلاقة القرائية (WCPM)</span>
                <TrendingUp className="w-4 h-4" />
              </div>
              <div className="font-display text-2xl font-bold text-[#0F5C5C] tabular-nums mt-1.5">
                {activeAttempt.wcpm}
              </div>
              <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                المعيار المرحلي: {activeAttempt.benchmarkWcpm} كلمة/دقيقة
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>دقة القراءة</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                {activeAttempt.accuracyPct}%
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {activeAttempt.wordsCorrect} من {activeAttempt.wordCount} كلمة
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>كلمات أُبدلت أثناء القراءة</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <div className="font-display text-2xl font-bold text-amber-800 tabular-nums mt-1.5">
                {activeAttempt.substitutedCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">مظلّلة باللون الكهرماني أدناه</div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>كلمات سقطت أو لم تُقرأ</span>
                <Award className="w-4 h-4 text-slate-500" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-700 tabular-nums mt-1.5">
                {activeAttempt.omittedCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">مُشار إليها بخط متوسّط أدناه</div>
            </div>
          </div>

          {/* Pedagogical Feedback */}
          <div className="bg-teal-50/50 border border-teal-200/80 rounded-xl p-4 text-sm text-slate-800 leading-relaxed">
            <span className="font-bold text-[#0F5C5C]">التوجيه التربوي: </span>
            {activeAttempt.feedbackAr}
          </div>

          {/* Word-by-Word Alignment Highlight Map */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">خريطة مطابقة الكلمات (كلمة بكلمة)</h4>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-200 border border-emerald-400" />
                  <span>قراءة صحيحة</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-200 border border-amber-400" />
                  <span>استبدال (تظهر الكلمة المنطوقة)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-slate-200 border border-slate-400" />
                  <span>كلمة سقطت</span>
                </span>
              </div>
            </div>

            <div
              dir="rtl"
              className="p-4 bg-[#FAFBF9] border border-slate-200 rounded-xl flex flex-wrap gap-x-2 gap-y-2.5 leading-loose"
            >
              {activeAttempt.alignment.map((tok, idx) => {
                if (tok.status === 'correct') {
                  return (
                    <span
                      key={`${idx}-${tok.targetWord}`}
                      className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-950 text-base font-medium"
                    >
                      {tok.targetWord}
                    </span>
                  );
                }
                if (tok.status === 'substituted') {
                  return (
                    <span
                      key={`${idx}-${tok.targetWord}`}
                      className="inline-flex items-baseline gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
                      title={`المكتوب: ${tok.targetWord} — المنطوق: ${tok.spokenWord ?? '—'}`}
                    >
                      <span>{tok.targetWord}</span>
                      {tok.spokenWord && (
                        <span className="text-[11px] text-amber-800 font-normal">
                          (نُطِقت: {tok.spokenWord})
                        </span>
                      )}
                    </span>
                  );
                }
                return (
                  <span
                    key={`${idx}-${tok.targetWord}`}
                    className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 text-slate-500 line-through text-base"
                    title="كلمة لم تُقرأ"
                  >
                    {tok.targetWord}
                  </span>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Longitudinal Attempt History Strip */}
      {attempts.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-slate-900">
              سجل تطور الطلاقة القرائية ({attempts.length} محاولة)
            </h3>
            <span className="text-xs text-slate-500">اضغط على أي محاولة لاستعراض خريطتها</span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {attempts.slice(0, 9).map((item) => {
              const isSelected = activeAttempt?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveAttempt(item)}
                  className={`text-right p-3 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/70 border-[#0F5C5C]'
                      : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {item.passageTitleAr}
                    </span>
                    <span className="font-display text-sm font-bold text-[#0F5C5C] tabular-nums shrink-0">
                      {item.wcpm} WCPM
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-500 tabular-nums">
                    <span>دقة {item.accuracyPct}%</span>
                    <span>{formatAttemptDateAr(item.createdAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
