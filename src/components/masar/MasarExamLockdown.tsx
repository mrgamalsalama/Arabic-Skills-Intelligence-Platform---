import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  Lock,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  formatMasarGradeAr,
  type MasarAttemptSummaryDto,
  type MasarIntegrityEventType,
  type MasarServedQuestionDto,
} from '../../shared/masar.ts';
import { MasarStudentReportCard } from './MasarAnalyticsPanel.tsx';
import { MasarQuestionAudioBar } from './MasarQuestionAudioBar.tsx';

interface MasarExamLockdownProps {
  organizationId: number;
  studentName: string;
  studentEmail: string;
  initialAttempt: MasarAttemptSummaryDto;
  initialQuestion: MasarServedQuestionDto | null;
  onExit: () => void;
  onStartPracticeSkill?: (skillId: number) => void;
  onPrintStudentReport?: (attemptId: number) => void;
}

type StudentReportableEvent = Exclude<
  MasarIntegrityEventType,
  'rapid_guessing_alert' | 'auto_suspended' | 'teacher_resumed' | 'teacher_terminated'
>;

export const MasarExamLockdown: React.FC<MasarExamLockdownProps> = ({
  organizationId,
  studentName,
  studentEmail,
  initialAttempt,
  initialQuestion,
  onExit,
  onStartPracticeSkill,
  onPrintStudentReport,
}) => {
  const [attempt, setAttempt] = useState<MasarAttemptSummaryDto>(initialAttempt);
  const [question, setQuestion] = useState<MasarServedQuestionDto | null>(initialQuestion);

  // Camera & Preflight state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraBrightness, setCameraBrightness] = useState<number>(120);
  const [consentChecked, setConsentChecked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );
  const [preflightSubmitting, setPreflightSubmitting] = useState(false);

  // Active exam answer state
  const [selectedOptionKey, setSelectedOptionKey] = useState<string>('');
  const [textAnswer, setTextAnswer] = useState<string>('');
  const [classificationMap, setClassificationMap] = useState<Record<string, string>>({});
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [passageFontSize, setPassageFontSize] = useState<'normal' | 'large' | 'xlarge'>(
    initialAttempt.gradeLevel <= 3 ? 'large' : 'normal'
  );
  const questionShownAtRef = useRef<number>(Date.now());

  // Integrity Radar & Privacy Blur Curtain state
  const [blurCurtainWarning, setBlurCurtainWarning] = useState<{
    titleAr: string;
    detailAr: string;
    warningsRemaining: number;
  } | null>(null);
  const lastViolationTsRef = useRef<number>(0);
  const darkFramesStreakRef = useRef<number>(0);

  const stopCameraAndFullscreen = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.onended = null;
        track.stop();
      }
      streamRef.current = null;
    }
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel quirks
      }
    }
  }, []);

  // Capture compressed JPEG frame + average luminance (0..255)
  const captureCameraFrame = useCallback((): {
    dataUrl: string;
    brightnessScore: number;
    isDarkFrame: boolean;
  } | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return null;

    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }
    const w = 320;
    const h = 240;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, w, h);
    const frame = ctx.getImageData(0, 0, w, h).data;
    let lumSum = 0;
    let samples = 0;
    for (let i = 0; i < frame.length; i += 32) {
      lumSum += 0.299 * frame[i] + 0.587 * frame[i + 1] + 0.114 * frame[i + 2];
      samples += 1;
    }
    const brightnessScore = samples > 0 ? Math.round(lumSum / samples) : 0;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.52);
    return {
      dataUrl,
      brightnessScore,
      isDarkFrame: brightnessScore < 18,
    };
  }, []);

  const reportViolation = useCallback(
    async (eventType: StudentReportableEvent, detailAr: string) => {
      if (attempt.status !== 'in_progress') return;
      const now = Date.now();
      // Debounce rapid duplicate events (e.g., blur + visibilitychange firing together)
      if (now - lastViolationTsRef.current < 1800) return;
      lastViolationTsRef.current = now;

      const snap = captureCameraFrame();
      try {
        const res = await apiClient.reportMasarIntegrityEvent(organizationId, attempt.id, {
          eventType,
          detailAr,
          snapshotDataUrl: snap?.dataUrl,
          brightnessScore: snap?.brightnessScore,
        });

        setAttempt((prev) => ({
          ...prev,
          violationCount: res.violationCount,
          status: res.attemptStatus,
          suspendedReasonAr: res.suspendedReasonAr ?? prev.suspendedReasonAr,
        }));

        if (res.suspended) {
          setBlurCurtainWarning(null);
        } else {
          setBlurCurtainWarning({
            titleAr: 'تنبيه من رادار نزاهة الاختبار',
            detailAr,
            warningsRemaining: res.warningsRemaining,
          });
        }
      } catch {
        // Show local warning even if network hiccupped
        setBlurCurtainWarning({
          titleAr: 'تنبيه من رادار نزاهة الاختبار',
          detailAr,
          warningsRemaining: Math.max(
            0,
            attempt.violationWarningLimit - (attempt.violationCount + 1)
          ),
        });
      }
    },
    [
      attempt.id,
      attempt.status,
      attempt.violationCount,
      attempt.violationWarningLimit,
      captureCameraFrame,
      organizationId,
    ]
  );

  // Automatic mandatory camera startup on mount (for preflight / in_progress / suspended)
  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('المتصفح الحالي لا يدعم تشغيل الكاميرا المطلوبة للاختبار.');
      setCameraReady(false);
      return;
    }
    try {
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          setCameraReady(false);
          void reportViolation('camera_lost', 'تم إيقاف أو فصل بث الكاميرا أثناء تأدية الاختبار.');
        };
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      setCameraReady(true);
      window.setTimeout(() => {
        const frame = captureCameraFrame();
        if (frame) setCameraBrightness(frame.brightnessScore);
      }, 600);
    } catch {
      setCameraReady(false);
      setCameraError(
        'تعذّر تشغيل الكاميرا تلقائيًا. يرجى السماح للمتصفح بالوصول إلى الكاميرا ثم الضغط على «إعادة فحص الكاميرا».'
      );
    }
  }, [captureCameraFrame, reportViolation]);

  // Attach existing stream whenever video element mounts across screen transitions
  useEffect(() => {
    if (videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [attempt.status]);

  // Initialize camera immediately when entering MasarExamLockdown
  useEffect(() => {
    if (attempt.status === 'completed' || attempt.status === 'terminated') {
      stopCameraAndFullscreen();
      return;
    }
    if (attempt.requireCamera) {
      void startCamera();
    }
    return () => {
      stopCameraAndFullscreen();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset per-question inputs when served question changes
  useEffect(() => {
    setSelectedOptionKey('');
    setTextAnswer('');
    setClassificationMap({});
    setActionError(null);
    questionShownAtRef.current = Date.now();
  }, [question?.attemptItemId]);

  const requestFullscreenSafe = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(Boolean(document.fullscreenElement));
      return true;
    } catch {
      return false;
    }
  }, []);

  // Active Exam Integrity Radar listeners (tab switch, blur, fullscreen exit, screenshots, copy/paste, devtools)
  useEffect(() => {
    if (attempt.status !== 'in_progress') return;

    const handleVisibility = () => {
      if (document.hidden) {
        void reportViolation('tab_switch', 'تم رصد مغادرة تبويب الاختبار أو تصغير النافذة.');
      }
    };

    const handleWindowBlur = () => {
      if (!document.hidden) {
        void reportViolation('window_blur', 'تم رصد الانتقال إلى نافذة أو تطبيق آخر خارج الاختبار.');
      }
    };

    const handleFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (attempt.requireFullscreen && !fs) {
        void reportViolation(
          'fullscreen_exit',
          'تم الخروج من وضع ملء الشاشة الإلزامي أثناء تأدية الاختبار.'
        );
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      // Block PrintScreen & macOS/Windows screenshot shortcuts & Print
      if (
        e.key === 'PrintScreen' ||
        (ctrlOrMeta && key === 'p') ||
        (ctrlOrMeta && e.shiftKey && ['s', '3', '4', '5'].includes(key))
      ) {
        e.preventDefault();
        e.stopPropagation();
        void reportViolation(
          'screenshot_shortcut',
          'تم حظر محاولة استخدام اختصار تصوير الشاشة أو الطباعة.'
        );
        return;
      }

      // Block DevTools & View Source
      if (
        e.key === 'F12' ||
        (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key)) ||
        (ctrlOrMeta && key === 'u')
      ) {
        e.preventDefault();
        e.stopPropagation();
        void reportViolation('devtools_attempt', 'تم حظر محاولة فتح أدوات المطور أو فحص الصفحة.');
        return;
      }

      // Block Copy / Paste / Cut shortcuts (except typing inside fill_blank input)
      if (ctrlOrMeta && ['c', 'v', 'x'].includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        void reportViolation('copy_paste_attempt', 'النسخ واللصق غير مسموحين داخل بيئة اختبار مسار.');
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      void reportViolation('copy_paste_attempt', 'القائمة المختصرة (زر الفأرة الأيمن) معطلة أثناء الاختبار.');
    };

    const handleClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      void reportViolation('copy_paste_attempt', 'محاولة نسخ أو لصق نص داخل صفحة الاختبار.');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleClipboard);
    document.addEventListener('cut', handleClipboard);
    document.addEventListener('paste', handleClipboard);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleClipboard);
      document.removeEventListener('cut', handleClipboard);
      document.removeEventListener('paste', handleClipboard);
    };
  }, [attempt.requireFullscreen, attempt.status, reportViolation]);

  // Periodic camera verification snapshots + covered-lens detector during active exam
  useEffect(() => {
    if (attempt.status !== 'in_progress') return;

    const intervalMs = Math.max(15, attempt.snapshotIntervalSec || 45) * 1000;
    const snapTimer = window.setInterval(() => {
      const snap = captureCameraFrame();
      const liveTrack = streamRef.current
        ?.getVideoTracks()
        .some((t) => t.readyState === 'live' && t.enabled);

      if (attempt.requireCamera && !liveTrack) {
        setCameraReady(false);
        void reportViolation('camera_lost', 'انقطع بث الكاميرا أثناء الاختبار.');
        return;
      }

      if (snap) {
        setCameraBrightness(snap.brightnessScore);
        if (attempt.requireCamera && snap.isDarkFrame) {
          darkFramesStreakRef.current += 1;
          if (darkFramesStreakRef.current >= 2) {
            darkFramesStreakRef.current = 0;
            void reportViolation(
              'camera_covered',
              'تم رصد تغطية عدسة الكاميرا أو إعتام الصورة بشكل متكرر.'
            );
          }
        } else {
          darkFramesStreakRef.current = 0;
        }
      }

      void apiClient
        .sendMasarHeartbeat(organizationId, attempt.id, {
          cameraActive: Boolean(liveTrack),
          fullscreenActive: Boolean(document.fullscreenElement),
          snapshotDataUrl: snap?.dataUrl,
          triggerType: 'periodic',
          brightnessScore: snap?.brightnessScore,
          isDarkFrame: snap?.isDarkFrame,
        })
        .then((res) => {
          if (res.status !== attempt.status) {
            setAttempt((prev) => ({
              ...prev,
              status: res.status,
              suspendedReasonAr: res.suspendedReasonAr,
            }));
          }
        })
        .catch(() => {});
    }, intervalMs);

    return () => window.clearInterval(snapTimer);
  }, [
    attempt.id,
    attempt.requireCamera,
    attempt.snapshotIntervalSec,
    attempt.status,
    captureCameraFrame,
    organizationId,
    reportViolation,
  ]);

  // Fast 4-second heartbeat while SUSPENDED so student resumes immediately once teacher clicks "السماح بالاستئناف"
  useEffect(() => {
    if (attempt.status !== 'suspended') return;

    const pollTimer = window.setInterval(() => {
      const liveTrack = Boolean(
        streamRef.current?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
      );
      void apiClient
        .sendMasarHeartbeat(organizationId, attempt.id, {
          cameraActive: liveTrack,
          fullscreenActive: Boolean(document.fullscreenElement),
        })
        .then((res) => {
          if (res.status === 'in_progress') {
            setAttempt((prev) => ({
              ...prev,
              status: 'in_progress',
              suspendedReasonAr: null,
            }));
            if (res.currentQuestion) {
              setQuestion(res.currentQuestion);
            }
            setBlurCurtainWarning(null);
          } else if (res.status === 'terminated') {
            setAttempt((prev) => ({
              ...prev,
              status: 'terminated',
              suspendedReasonAr: res.suspendedReasonAr,
            }));
            stopCameraAndFullscreen();
          }
        })
        .catch(() => {});
    }, 4000);

    return () => window.clearInterval(pollTimer);
  }, [attempt.id, attempt.status, organizationId, stopCameraAndFullscreen]);

  // Start exam after Pre-Flight Gate
  const handleCompletePreflight = async () => {
    setActionError(null);
    if (!consentChecked) {
      setActionError('يرجى تأكيد الموافقة على ضوابط النزاهة والكاميرا أولًا.');
      return;
    }
    if (attempt.requireCamera && !cameraReady) {
      setActionError('يلزم تشغيل الكاميرا والتحقق من عملها قبل بدء الاختبار.');
      return;
    }

    setPreflightSubmitting(true);
    try {
      let fsOk = Boolean(document.fullscreenElement);
      if (attempt.requireFullscreen && !fsOk) {
        fsOk = await requestFullscreenSafe();
      }
      const entrySnap = captureCameraFrame();
      if (attempt.requireCamera && entrySnap?.isDarkFrame) {
        setActionError('تبدو الكاميرا مغطاة أو مظلمة جدًا؛ يرجى كشف العدسة وتحسين الإضاءة ثم المحاولة مجددًا.');
        setPreflightSubmitting(false);
        return;
      }

      const res = await apiClient.completeMasarPreflight(organizationId, attempt.id, {
        cameraVerified: attempt.requireCamera ? cameraReady : true,
        fullscreenActive: fsOk,
        consentAccepted: true,
        entrySnapshotDataUrl: entrySnap?.dataUrl,
        brightnessScore: entrySnap?.brightnessScore,
      });

      setAttempt(res.attempt);
      setQuestion(res.currentQuestion);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذّر بدء الاختبار.');
    } finally {
      setPreflightSubmitting(false);
    }
  };

  // Build submittedAnswer object matching backend evaluateStudentResponse
  const canSubmitCurrentQuestion = useMemo(() => {
    if (!question) return false;
    if (question.questionType === 'mcq' || question.questionType === 'true_false') {
      return selectedOptionKey.trim().length > 0;
    }
    if (question.questionType === 'error_spotting') {
      return question.options.length > 0
        ? selectedOptionKey.trim().length > 0
        : textAnswer.trim().length > 0;
    }
    if (question.questionType === 'fill_blank') {
      return textAnswer.trim().length > 0;
    }
    if (question.questionType === 'classification') {
      const items = question.classificationMeta?.items ?? [];
      return items.length > 0 && items.every((it) => Boolean(classificationMap[it.key]));
    }
    return false;
  }, [classificationMap, question, selectedOptionKey, textAnswer]);

  const handleSubmitAnswer = async () => {
    if (!question || !canSubmitCurrentQuestion || submittingAnswer) return;
    setSubmittingAnswer(true);
    setActionError(null);

    let submittedAnswer: Record<string, unknown> = {};
    if (question.questionType === 'mcq' || question.questionType === 'true_false') {
      submittedAnswer = { selectedOptionKey };
    } else if (question.questionType === 'error_spotting') {
      submittedAnswer =
        question.options.length > 0
          ? { selectedOptionKey }
          : { correctedText: textAnswer.trim() };
    } else if (question.questionType === 'fill_blank') {
      submittedAnswer = { answerText: textAnswer.trim() };
    } else if (question.questionType === 'classification') {
      submittedAnswer = { mapping: classificationMap };
    }

    const elapsedMs = Math.max(400, Date.now() - questionShownAtRef.current);

    try {
      const res = await apiClient.submitMasarAnswer(organizationId, attempt.id, {
        attemptItemId: question.attemptItemId,
        submittedAnswer,
        responseTimeMs: elapsedMs,
      });

      setAttempt(res.attempt);
      setQuestion(res.nextQuestion);
      if (res.completed) {
        stopCameraAndFullscreen();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر حفظ الإجابة.';
      setActionError(msg);
      if (msg.includes('معلّقة')) {
        setAttempt((prev) => ({ ...prev, status: 'suspended', suspendedReasonAr: msg }));
      }
    } finally {
      setSubmittingAnswer(false);
    }
  };

  // Watermark pattern text
  const watermarkText = `${studentName} · ${studentEmail} · جلسة #${attempt.sessionId}`;

  // ============================================================================
  // Render 1: Completed -> Full Student Growth Report
  // ============================================================================
  if (attempt.status === 'completed') {
    return (
      <div className="space-y-5">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-700 shrink-0" />
            <div>
              <h3 className="font-bold text-emerald-900">
                أحسنت! أتممت اختبار «مسار» للنمو التكيفي بنجاح
              </h3>
              <p className="text-xs text-emerald-800 mt-0.5">
                تم إغلاق الكاميرا ووضع التأمين وحفظ تقريرك التكيفي وخطتك التدريبية الفورية.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-800 border border-emerald-300 rounded-lg"
          >
            العودة إلى بوابة مسار
          </button>
        </div>

        <MasarStudentReportCard
          organizationId={organizationId}
          attempt={attempt}
          onStartPracticeSkill={(skillId) => {
            onExit();
            onStartPracticeSkill?.(skillId);
          }}
          onPrintStudentReport={onPrintStudentReport}
        />
      </div>
    );
  }

  // ============================================================================
  // Render 2: Terminated by Teacher
  // ============================================================================
  if (attempt.status === 'terminated') {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-8 max-w-xl mx-auto text-center space-y-4">
        <XCircle className="w-12 h-12 text-red-600 mx-auto" />
        <h3 className="text-lg font-bold text-slate-900">تم إنهاء محاولة الاختبار من قِبل المعلم</h3>
        <p className="text-sm text-slate-600 leading-relaxed">
          {attempt.suspendedReasonAr || 'أغلق المعلم المراقب هذه المحاولة. يرجى مراجعة معلم الفصل.'}
        </p>
        <button
          type="button"
          onClick={onExit}
          className="px-5 py-2.5 text-sm font-semibold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-xl"
        >
          العودة إلى بوابة مسار
        </button>
      </div>
    );
  }

  // ============================================================================
  // Render 3: Mandatory Pre-Flight Security & Camera Gate
  // ============================================================================
  if (attempt.status === 'preflight') {
    return (
      <div className="fixed inset-0 z-50 bg-[#F7F9FA] overflow-y-auto flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full p-6 md:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#0F5C5C]">
                بوابة الأمان وفحص الجاهزية قبل بدء اختبار «مسار»
              </div>
              <h2 className="text-xl font-bold text-slate-900">{attempt.sessionTitleAr}</h2>
              <p className="text-xs text-slate-500">
                {attempt.testModeLabelAr} · {attempt.targetQuestionCount} سؤالًا تكيفيًا · الصف{' '}
                {attempt.gradeLevel}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                stopCameraAndFullscreen();
                onExit();
              }}
              className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
            >
              إلغاء والعودة
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            {/* Live Camera Verification Card */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-[#0F5C5C]" />
                  فحص الكاميرا التلقائي
                </span>
                <span
                  className={`text-xs font-semibold ${
                    cameraReady ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {cameraReady ? 'الكاميرا تعمل بنجاح' : 'بانتظار السماح بالكاميرا'}
                </span>
              </div>

              <div className="relative aspect-[4/3] bg-slate-900 rounded-xl overflow-hidden border border-slate-200 flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] ${
                    cameraReady ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                {!cameraReady && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-slate-200 space-y-2">
                    <CameraOff className="w-8 h-8 text-slate-400" />
                    <p className="text-xs leading-relaxed">
                      {cameraError || 'جاري تشغيل الكاميرا تلقائيًا للتحقق...'}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  {cameraReady
                    ? cameraBrightness < 18
                      ? 'تحذير: الإضاءة مظلمة جدًا، يرجى كشف العدسة'
                      : 'الإضاءة واضحة ومناسبة للتحقق'
                    : 'الكاميرا إلزامية لبدء الاختبار'}
                </span>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-[#0F5C5C] hover:bg-teal-50 border border-teal-200 rounded-lg"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  إعادة فحص الكاميرا
                </button>
              </div>
            </div>

            {/* Security Rules & Consent */}
            <div className="space-y-4">
              <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs text-slate-700 leading-relaxed">
                <div className="font-bold text-slate-900 flex items-center gap-1.5 text-sm">
                  <ShieldCheck className="w-4 h-4 text-[#0F5C5C]" />
                  ضوابط النزاهة وحماية الاختبار
                </div>
                <ul className="space-y-1.5 list-disc pr-4">
                  <li>
                    تبقى الكاميرا مفعّلة طوال الاختبار مع التقاط صور تحقق دورية للمعلم المراقب فقط.
                  </li>
                  <li>
                    يُفتح الاختبار في وضع ملء الشاشة الإلزامي وتُمنع اختصارات تصوير الشاشة والنسخ واللصق.
                  </li>
                  <li>
                    مغادرة شاشة الاختبار أو تبديل التبويب أو تغطية الكاميرا تُسجَّل فورًا في رادار المعلم:
                    <strong className="text-slate-900">
                      {' '}
                      إنذاران تحذيريان، ثم تعليق تلقائي للجلسة حتى يأذن المعلم بالاستئناف.
                    </strong>
                  </li>
                  <li>
                    الاختبار تكيّفي: يتغير مستوى السؤال حسب أدائك ولا يمكن الرجوع للسؤال السابق بعد تأكيده.
                  </li>
                  {attempt.gradeLevel <= 3 && (
                    <li>
                      <strong className="text-slate-900">القراءة الصوتية المساندة مفعّلة:</strong>{' '}
                      يمكنك الاستماع لقراءة كل سؤال وخياراته باللغة العربية مرتين كحد أقصى.
                    </li>
                  )}
                </ul>
              </div>

              <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-[#0F5C5C]/50">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0F5C5C] rounded"
                />
                <span className="text-xs text-slate-800 leading-relaxed font-medium">
                  أقرّ بموافقتي على تشغيل الكاميرا والتقاط صور تحقق دورية وتفعيل رادار النزاهة ووضع ملء الشاشة طوال مدة اختبار «مسار».
                </span>
              </label>

              {actionError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
                  {actionError}
                </div>
              )}

              <button
                type="button"
                disabled={preflightSubmitting || (attempt.requireCamera && !cameraReady) || !consentChecked}
                onClick={() => void handleCompletePreflight()}
                className="w-full py-3 px-4 bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-sm rounded-xl flex items-center justify-center gap-2 transition-colors"
              >
                <Maximize2 className="w-4 h-4" />
                <span>
                  {preflightSubmitting
                    ? 'جاري تفعيل بيئة التأمين وتجهيز السؤال الأول...'
                    : 'تفعيل ملء الشاشة وبدء اختبار مسار الآن'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // Render 4: Active Lockdown Exam OR Suspended Waiting Screen
  // ============================================================================
  const progressPct = Math.round(
    (attempt.answeredCount / Math.max(1, attempt.targetQuestionCount)) * 100
  );
  const warningsLeft = Math.max(0, attempt.violationWarningLimit - attempt.violationCount);
  const isBlurred = Boolean(blurCurtainWarning) || attempt.status === 'suspended';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F7F9FA] flex flex-col select-none overflow-hidden"
      style={{ WebkitUserSelect: 'none', userSelect: 'none' }}
    >
      {/* Subtle Anti-Leak Diagonal Student Watermark Layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-10 overflow-hidden opacity-[0.045]"
      >
        <div className="grid grid-cols-3 gap-16 -rotate-12 scale-125 py-10">
          {Array.from({ length: 18 }).map((_, idx) => (
            <div
              key={idx}
              className="text-xs font-mono font-bold text-slate-900 whitespace-nowrap text-center"
            >
              {watermarkText}
            </div>
          ))}
        </div>
      </div>

      {/* Top Distraction-Free Proctoring Bar */}
      <header className="relative z-20 bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F5C5C] text-white flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">
              اختبار مسار للنمو التكيفي —{' '}
              <span className="text-[#0F5C5C]">{formatMasarGradeAr(attempt.gradeLevel)}</span>
            </div>
            <div className="text-xs text-slate-500">
              {question ? question.domainLabelAr : attempt.testModeLabelAr} ·{' '}
              <span className="tabular-nums">
                السؤال {Math.min(attempt.answeredCount + 1, attempt.targetQuestionCount)} من{' '}
                {attempt.targetQuestionCount}
              </span>
            </div>
          </div>
        </div>

        {/* Center Progress Bar */}
        <div className="flex-1 max-w-md hidden sm:block">
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1 tabular-nums">
            <span>التقدم في الجلسة</span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F5C5C] rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Right Security Telemetry + Live Miniature Webcam */}
        <div className="flex items-center gap-3">
          <div className="text-left text-xs space-y-0.5 hidden md:block">
            <div
              className={`font-semibold flex items-center justify-end gap-1 ${
                attempt.violationCount === 0 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>
                {attempt.violationCount === 0
                  ? 'رادار النزاهة نشط'
                  : `متبقي ${warningsLeft} إنذار قبل التعليق`}
              </span>
            </div>
            <div className="text-[11px] text-slate-500">
              {cameraReady ? 'الكاميرا متصلة' : 'الكاميرا متوقفة'} ·{' '}
              {isFullscreen ? 'ملء الشاشة مفعل' : 'خارج ملء الشاشة'}
            </div>
          </div>

          {attempt.requireCamera && (
            <div className="relative w-24 h-16 rounded-lg overflow-hidden border border-slate-300 bg-slate-900 shrink-0">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover scale-x-[-1]"
              />
              {!cameraReady && (
                <div className="absolute inset-0 bg-red-900/80 flex items-center justify-center text-white">
                  <CameraOff className="w-4 h-4" />
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Question Canvas (blurred instantly when privacy curtain or suspension is active) */}
      <main
        className={`relative z-20 flex-1 overflow-y-auto px-4 py-6 md:py-8 flex items-start justify-center transition-all ${
          isBlurred ? 'blur-xl pointer-events-none select-none' : ''
        }`}
      >
        {!question ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-2xl w-full text-center text-sm text-slate-600">
            جاري تجهيز السؤال التكيفي التالي...
          </div>
        ) : (
          <div
            className={
              question.passage
                ? 'max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
                : 'max-w-3xl w-full'
            }
          >
            {/* Stage D: Sticky Vowelized Extended Reading Passage Pane (PIRLS / PISA Split-Screen) */}
            {question.passage && (
              <aside className="lg:col-span-6 lg:sticky lg:top-0 lg:max-h-[calc(100vh-9.5rem)] overflow-y-auto bg-white border border-slate-200 rounded-2xl p-6 md:p-7 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
                    <BookOpen className="w-4 h-4 text-[#0F5C5C] shrink-0" />
                    <span className="font-semibold text-[#0F5C5C]">
                      نص الفهم القرائي ({question.passage.frameworkTag})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{question.passage.genreAr}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{question.passage.wordCount} كلمة</span>
                  </div>

                  {/* Reading Comfort Font-Size Controls */}
                  <div
                    className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg shrink-0"
                    role="group"
                    aria-label="حجم خط النص القرائي"
                  >
                    {(
                      [
                        ['normal', 'أ-'],
                        ['large', 'أ'],
                        ['xlarge', 'أ+'],
                      ] as const
                    ).map(([sizeKey, label]) => (
                      <button
                        key={sizeKey}
                        type="button"
                        onClick={() => setPassageFontSize(sizeKey)}
                        className={`px-2 py-1 text-xs font-bold rounded-md transition-colors ${
                          passageFontSize === sizeKey
                            ? 'bg-white text-[#0F5C5C] shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <h2 className="text-xl font-bold text-slate-900 leading-snug">
                  {question.passage.titleAr}
                </h2>

                <div
                  className={`text-slate-800 whitespace-pre-line font-normal ${
                    passageFontSize === 'xlarge'
                      ? 'text-xl leading-[2.4]'
                      : passageFontSize === 'large'
                        ? 'text-lg leading-[2.25]'
                        : 'text-base leading-[2.05]'
                  }`}
                >
                  {question.passage.passageTextAr}
                </div>
              </aside>
            )}

            {/* Active Question Card */}
            <div
              className={`${
                question.passage ? 'lg:col-span-6' : ''
              } bg-white border border-slate-200 rounded-2xl w-full p-6 md:p-8 space-y-6`}
            >
              <div className="space-y-2 border-b border-slate-100 pb-3">
                <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                  <span>{question.domainLabelAr}</span>
                  <span className="tabular-nums font-semibold text-[#0F5C5C]">
                    سؤال {question.itemOrder} / {question.totalQuestions}
                  </span>
                </div>

                {question.passage && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="text-xs text-slate-600">
                      <span className="font-bold text-[#0F5C5C] tabular-nums">
                        سؤال {question.passage.bundleIndex} من {question.passage.bundleTotal} على هذا
                        النص
                      </span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span>{question.passage.cognitiveLevelLabelAr}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: question.passage.bundleTotal }).map((_, idx) => (
                        <span
                          key={idx}
                          className={`h-1.5 w-6 rounded-full ${
                            idx < question.passage!.bundleIndex ? 'bg-[#0F5C5C]' : 'bg-slate-200'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {question.audio?.enabled && (
                <MasarQuestionAudioBar
                  organizationId={organizationId}
                  attemptId={attempt.id}
                  attemptItemId={question.attemptItemId}
                  audio={question.audio}
                  forceStop={isBlurred || submittingAnswer || attempt.status !== 'in_progress'}
                  onAudioUpdated={(nextAudio) =>
                    setQuestion((prev) =>
                      prev && prev.attemptItemId === question.attemptItemId
                        ? { ...prev, audio: nextAudio }
                        : prev
                    )
                  }
                />
              )}

              <div className="text-lg md:text-xl font-bold text-slate-900 leading-relaxed whitespace-pre-line">
                {question.questionText}
              </div>

              {/* Interactive Question Inputs by Type */}
              {(question.questionType === 'mcq' ||
                question.questionType === 'true_false' ||
                (question.questionType === 'error_spotting' && question.options.length > 0)) && (
                <div className="space-y-2.5">
                  {question.options.map((opt) => {
                    const chosen = selectedOptionKey === opt.optionKey;
                    return (
                      <button
                        key={opt.optionKey}
                        type="button"
                        onClick={() => setSelectedOptionKey(opt.optionKey)}
                        className={`w-full text-right p-4 rounded-xl border transition-all flex items-center gap-3.5 ${
                          chosen
                            ? 'border-[#0F5C5C] bg-teal-50/60 text-slate-900'
                            : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800'
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-lg border text-xs font-bold flex items-center justify-center shrink-0 ${
                            chosen
                              ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                              : 'bg-[#F7F9FA] border-slate-200 text-slate-600'
                          }`}
                        >
                          {opt.optionKey}
                        </span>
                        <span className="text-base leading-relaxed font-medium">
                          {opt.optionText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {(question.questionType === 'fill_blank' ||
                (question.questionType === 'error_spotting' && question.options.length === 0)) && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600">
                    {question.questionType === 'error_spotting'
                      ? 'اكتب التصويب الصحيح بدقة:'
                      : 'اكتب الإجابة الصحيحة في الفراغ:'}
                  </label>
                  <input
                    type="text"
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    onPaste={(e) => e.preventDefault()}
                    placeholder="أدخل إجابتك هنا..."
                    className="w-full px-4 py-3.5 text-base bg-[#F7F9FA] border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F5C5C] focus:bg-white"
                    autoComplete="off"
                  />
                </div>
              )}

              {question.questionType === 'classification' && question.classificationMeta && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-slate-600">
                    صنّف كل عنصر إلى الفئة الصحيحة:
                  </div>
                  {question.classificationMeta.items.map((item) => (
                    <div
                      key={item.key}
                      className="p-3.5 rounded-xl border border-slate-200 bg-[#F7F9FA] flex flex-wrap items-center justify-between gap-3"
                    >
                      <span className="font-semibold text-slate-900 text-sm">{item.text}</span>
                      <div className="flex flex-wrap items-center gap-2">
                        {question.classificationMeta!.categories.map((cat) => {
                          const selected = classificationMap[item.key] === cat.key;
                          return (
                            <button
                              key={cat.key}
                              type="button"
                              onClick={() =>
                                setClassificationMap((prev) => ({ ...prev, [item.key]: cat.key }))
                              }
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                                selected
                                  ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              {cat.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {actionError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
                  {actionError}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-4">
                <span className="text-xs text-slate-500">
                  تُغلق الإجابة نهائيًا بعد التأكيد ولا يمكن العودة للسؤال السابق.
                </span>
                <button
                  type="button"
                  disabled={!canSubmitCurrentQuestion || submittingAnswer}
                  onClick={() => void handleSubmitAnswer()}
                  className="px-6 py-3 bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-sm rounded-xl transition-colors"
                >
                  {submittingAnswer
                    ? 'جاري الحفظ والتكيّف...'
                    : question.itemOrder >= question.totalQuestions
                      ? 'تأكيد الإجابة وإنهاء الاختبار'
                      : 'تأكيد الإجابة والانتقال'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Instant Privacy Blur Curtain Overlay for Tiered Warnings (Warnings 1..limit) */}
      {blurCurtainWarning && attempt.status === 'in_progress' && (
        <div className="fixed inset-0 z-40 bg-slate-900/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white border border-amber-300 rounded-2xl max-w-md w-full p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">{blurCurtainWarning.titleAr}</h3>
            <p className="text-sm text-slate-700 leading-relaxed">{blurCurtainWarning.detailAr}</p>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-900">
              {blurCurtainWarning.warningsRemaining > 0
                ? `متبقي لك ${blurCurtainWarning.warningsRemaining} إنذار فقط قبل تعليق الجلسة تلقائيًا.`
                : 'هذا آخر إنذار؛ أي مخالفة تالية ستعلّق الجلسة تلقائيًا حتى يأذن المعلم.'}
            </div>
            <button
              type="button"
              onClick={async () => {
                if (attempt.requireFullscreen) {
                  await requestFullscreenSafe();
                }
                if (attempt.requireCamera && !cameraReady) {
                  await startCamera();
                }
                setBlurCurtainWarning(null);
              }}
              className="w-full py-2.5 px-4 bg-[#0F5C5C] hover:bg-[#0B4747] text-white font-bold text-sm rounded-xl"
            >
              فهمت — العودة للاختبار بملء الشاشة
            </button>
          </div>
        </div>
      )}

      {/* Suspended Lock Screen -> Automatically resumes when teacher approves */}
      {attempt.status === 'suspended' && (
        <div className="fixed inset-0 z-40 bg-slate-900/85 backdrop-blur-lg flex items-center justify-center p-4">
          <div className="bg-white border border-red-300 rounded-2xl max-w-lg w-full p-7 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-red-100 text-red-700 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <h3 className="text-xl font-bold text-red-800">
              تم تعليق جلسة الاختبار تلقائيًا
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              {attempt.suspendedReasonAr ||
                'تجاوزت الحد المسموح من تنبيهات النزاهة. تم إشعار المعلم المراقب فورًا.'}
            </p>
            <div className="p-3.5 bg-[#F7F9FA] border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
              لا تغلق هذه الصفحة. أخبر المعلم داخل القاعة؛ وبمجرد ضغطه على{' '}
              <strong className="text-slate-900">«السماح بالاستئناف»</strong> سيُفتح لك السؤال تلقائيًا خلال ثوانٍ.
            </div>
            <div className="text-xs text-[#0F5C5C] font-semibold">
              جاري التحقق التلقائي من موافقة المعلم كل 4 ثوانٍ...
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
