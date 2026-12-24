import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  KeyRound,
  Lock,
  PauseCircle,
  PlayCircle,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  MASAR_INVALIDATION_CATEGORY_LABELS,
  type MasarInvalidationCategory,
  type MasarLiveSessionDetailDto,
  type MasarLiveStudentRadarDto,
  type MasarSessionStatus,
  type MasarSnapshotDto,
} from '../../shared/masar.ts';

interface MasarLiveRadarPanelProps {
  organizationId: number;
  sessionId: number;
  canAuthorizeRetest?: boolean;
  onSessionUpdated?: () => void;
  onClosePanel?: () => void;
}

const ATTEMPT_STATUS_META: Record<
  MasarLiveStudentRadarDto['status'],
  { labelAr: string; textClass: string; bgClass: string }
> = {
  not_joined: {
    labelAr: 'لم يدخل بعد',
    textClass: 'text-slate-500',
    bgClass: 'bg-slate-50 border-slate-200',
  },
  preflight: {
    labelAr: 'فحص الكاميرا والجاهزية',
    textClass: 'text-amber-800',
    bgClass: 'bg-amber-50/70 border-amber-200',
  },
  in_progress: {
    labelAr: 'يؤدي الاختبار الآن',
    textClass: 'text-emerald-800',
    bgClass: 'bg-emerald-50/70 border-emerald-200',
  },
  suspended: {
    labelAr: 'معلّق — ينتظر إذن المعلم',
    textClass: 'text-red-700',
    bgClass: 'bg-red-50 border-red-300',
  },
  completed: {
    labelAr: 'أنهى الاختبار',
    textClass: 'text-[#0F5C5C]',
    bgClass: 'bg-teal-50/70 border-teal-200',
  },
  terminated: {
    labelAr: 'أُغلق بقرار المعلم',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100 border-slate-300',
  },
};

function formatTimeShort(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('ar-SA', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const MasarLiveRadarPanel: React.FC<MasarLiveRadarPanelProps> = ({
  organizationId,
  sessionId,
  canAuthorizeRetest = false,
  onSessionUpdated,
  onClosePanel,
}) => {
  const [detail, setDetail] = useState<MasarLiveSessionDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<'connecting' | 'connected' | 'reconnecting'>(
    'connecting'
  );
  const debounceRefreshRef = useRef<number | null>(null);

  // Passcode management state
  const [copiedCode, setCopiedCode] = useState(false);
  const [editingCode, setEditingCode] = useState(false);
  const [customCodeInput, setCustomCodeInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Inline confirmation states (no window.confirm)
  const [confirmCloseSession, setConfirmCloseSession] = useState(false);
  const [confirmTerminateAttemptId, setConfirmTerminateAttemptId] = useState<number | null>(null);

  // Stage A: Inline Re-Test Request (Teacher) & Soft Invalidation (Admin/Supervisor) modals
  const [requestRetestStudent, setRequestRetestStudent] =
    useState<MasarLiveStudentRadarDto | null>(null);
  const [requestRetestNote, setRequestRetestNote] = useState('');
  const [invalidateStudent, setInvalidateStudent] = useState<MasarLiveStudentRadarDto | null>(null);
  const [invalidateCategory, setInvalidateCategory] =
    useState<MasarInvalidationCategory>('rapid_guessing');
  const [invalidateReason, setInvalidateReason] = useState('');
  const [reopenSessionIfClosed, setReopenSessionIfClosed] = useState(true);

  // Snapshot gallery modal
  const [galleryStudent, setGalleryStudent] = useState<MasarLiveStudentRadarDto | null>(null);
  const [gallerySnapshots, setGallerySnapshots] = useState<MasarSnapshotDto[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);

  const loadLiveDetail = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await apiClient.getMasarLiveSession(organizationId, sessionId);
        setDetail(data);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات رادار الجلسة.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [organizationId, sessionId]
  );

  useEffect(() => {
    void loadLiveDetail(false);
  }, [loadLiveDetail]);

  // Real-time SSE push stream + relaxed 30s safety sync while session is active
  useEffect(() => {
    if (!detail || detail.session.status === 'closed') return;

    const unsubscribe = apiClient.subscribeMasarLiveRadarStream(organizationId, sessionId, {
      onStatusChange: (status) => setStreamStatus(status),
      onEvent: (ev) => {
        if (ev.type === 'connected') return;
        if (debounceRefreshRef.current) {
          window.clearTimeout(debounceRefreshRef.current);
        }
        debounceRefreshRef.current = window.setTimeout(() => {
          debounceRefreshRef.current = null;
          void loadLiveDetail(true);
        }, 350);
      },
    });

    const safetyTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadLiveDetail(true);
      }
    }, 30_000);

    return () => {
      unsubscribe();
      window.clearInterval(safetyTimer);
      if (debounceRefreshRef.current) {
        window.clearTimeout(debounceRefreshRef.current);
        debounceRefreshRef.current = null;
      }
    };
  }, [detail?.session.status, organizationId, sessionId, loadLiveDetail]);

  const handleCopyPasscode = async () => {
    const code = detail?.session.passcodeDisplay;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setNotice(`كلمة مرور الجلسة: ${code}`);
    }
  };

  const handleRotatePasscode = async () => {
    setBusyAction('rotate');
    setNotice(null);
    setError(null);
    try {
      const res = await apiClient.updateMasarSessionPasscode(organizationId, sessionId, {
        rotateRandom: true,
      });
      setNotice(`تم توليد كلمة مرور جديدة للجلسة: ${res.session.passcodeDisplay ?? ''}`);
      await loadLiveDetail(true);
      onSessionUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تجديد كلمة المرور.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCustomPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (customCodeInput.trim().length < 4) {
      setError('كلمة مرور الجلسة يجب أن تتكون من 4 رموز على الأقل.');
      return;
    }
    setBusyAction('save_code');
    setNotice(null);
    setError(null);
    try {
      const res = await apiClient.updateMasarSessionPasscode(organizationId, sessionId, {
        customPasscode: customCodeInput.trim(),
      });
      setEditingCode(false);
      setCustomCodeInput('');
      setNotice(`تم اعتماد كلمة المرور المخصصة: ${res.session.passcodeDisplay ?? ''}`);
      await loadLiveDetail(true);
      onSessionUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ كلمة المرور.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangeSessionStatus = async (status: MasarSessionStatus) => {
    setBusyAction(`status_${status}`);
    setNotice(null);
    setError(null);
    try {
      await apiClient.updateMasarSessionStatus(organizationId, sessionId, status);
      setConfirmCloseSession(false);
      setNotice(
        status === 'closed'
          ? 'تم إغلاق جلسة الاختبار وإيقاف قبول محاولات جديدة.'
          : status === 'paused'
            ? 'تم إيقاف دخول الطلاب مؤقتًا.'
            : 'تمت إعادة فتح جلسة الاختبار للطلاب.'
      );
      await loadLiveDetail(true);
      onSessionUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تغيير حالة الجلسة.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAttemptDecision = async (attemptId: number, action: 'resume' | 'terminate') => {
    setBusyAction(`${action}_${attemptId}`);
    setNotice(null);
    setError(null);
    try {
      await apiClient.decideMasarAttempt(organizationId, attemptId, { action });
      setConfirmTerminateAttemptId(null);
      setNotice(
        action === 'resume'
          ? 'تم فك التعليق والسماح للطالب باستئناف الاختبار فورًا.'
          : 'تم إنهاء محاولة الطالب وإغلاقها.'
      );
      await loadLiveDetail(true);
      onSessionUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنفيذ القرار.');
    } finally {
      setBusyAction(null);
    }
  };

  const openSnapshotGallery = async (student: MasarLiveStudentRadarDto) => {
    if (!student.attemptId) return;
    setGalleryStudent(student);
    setGalleryLoading(true);
    setGallerySnapshots([]);
    try {
      const res = await apiClient.listMasarAttemptSnapshots(organizationId, student.attemptId);
      setGallerySnapshots(res.snapshots);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل سجل لقطات التحقق.');
    } finally {
      setGalleryLoading(false);
    }
  };

  const handleSubmitRetestRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestRetestStudent?.attemptId) return;
    if (requestRetestNote.trim().length < 5) {
      setError('يرجى كتابة سبب واضح لا يقل عن 5 أحرف لرفع طلب إعادة الاختبار.');
      return;
    }
    setBusyAction(`retest_req_${requestRetestStudent.attemptId}`);
    setError(null);
    setNotice(null);
    try {
      await apiClient.requestMasarAttemptRetest(
        organizationId,
        requestRetestStudent.attemptId,
        requestRetestNote.trim()
      );
      setNotice(
        `تم رفع طلب مراجعة إعادة الاختبار للطالب «${requestRetestStudent.studentName}» إلى إدارة المدرسة والمشرف الأكاديمي.`
      );
      setRequestRetestStudent(null);
      setRequestRetestNote('');
      await loadLiveDetail(true);
      onSessionUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر رفع طلب إعادة الاختبار.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitInvalidateRetest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invalidateStudent?.attemptId) return;
    setBusyAction(`invalidate_${invalidateStudent.attemptId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.invalidateMasarAttemptAndAuthorizeRetest(
        organizationId,
        invalidateStudent.attemptId,
        {
          category: invalidateCategory,
          reasonAr: invalidateReason.trim() || undefined,
          reopenSessionIfClosed,
        }
      );
      setNotice(
        `تم إلغاء المحاولة رقم (${invalidateStudent.attemptNumber}) للطالب «${invalidateStudent.studentName}» وإتاحة المحاولة رقم (${res.nextAttemptNumber}) فورًا.`
      );
      setInvalidateStudent(null);
      setInvalidateReason('');
      await loadLiveDetail(true);
      onSessionUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إلغاء المحاولة وإتاحة الإعادة.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !detail) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-slate-600 text-sm">
        جاري تحميل رادار المراقبة المباشرة للجلسة...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700">
        {error || 'تعذّر العثور على بيانات جلسة الاختبار.'}
      </div>
    );
  }

  const { session, students, recentEvents } = detail;
  const suspendedCount = students.filter((s) => s.status === 'suspended').length;
  const activeCount = students.filter(
    (s) => s.status === 'in_progress' || s.status === 'preflight'
  ).length;
  const completedCount = students.filter((s) => s.status === 'completed').length;
  const totalAlerts = students.reduce((acc, s) => acc + s.violationCount, 0);

  return (
    <div className="space-y-5">
      {/* Header + Session Passcode & Lifecycle Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{session.windowTitleAr}</span>
              <span>·</span>
              <span>{session.classroomName}</span>
              <span>·</span>
              <span>{session.testModeLabelAr}</span>
              <span>·</span>
              <span className="tabular-nums">{session.targetQuestionCount} سؤالًا تكيفيًا</span>
            </div>
            <h3 className="text-lg font-bold text-slate-900">{session.titleAr}</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadLiveDetail(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحديث الرادار
            </button>

            {session.status === 'open' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleChangeSessionStatus('paused')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                إيقاف مؤقت
              </button>
            )}

            {session.status !== 'open' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleChangeSessionStatus('open')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                إعادة فتح الجلسة
              </button>
            )}

            {session.status !== 'closed' && !confirmCloseSession && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setConfirmCloseSession(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                إغلاق الجلسة
              </button>
            )}

            {confirmCloseSession && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-red-50 border border-red-300 rounded-lg text-xs">
                <span className="text-red-800 font-semibold">تأكيد إغلاق الجلسة؟</span>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleChangeSessionStatus('closed')}
                  className="px-2 py-1 bg-red-600 text-white font-semibold rounded hover:bg-red-700"
                >
                  نعم، أغلق
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCloseSession(false)}
                  className="px-2 py-1 text-slate-600 hover:text-slate-900"
                >
                  تراجع
                </button>
              </div>
            )}

            {onClosePanel && (
              <button
                type="button"
                onClick={onClosePanel}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
              >
                العودة للجلسات
              </button>
            )}
          </div>
        </div>

        {/* Secure Session Passcode Panel */}
        <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#0F5C5C]/10 text-[#0F5C5C] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-600">
                كلمة مرور دخول الاختبار (لا تُعرض للطلاب — يمنحها المعلم داخل الحصة)
              </div>
              <div className="flex items-center gap-3 mt-1">
                <span
                  dir="ltr"
                  className="font-mono text-xl font-bold tracking-widest text-[#0F5C5C] select-all"
                >
                  {session.passcodeDisplay || '—'}
                </span>
                <span className="text-xs text-slate-500">
                  {session.status === 'open'
                    ? 'الجلسة مفتوحة للدخول'
                    : session.status === 'paused'
                      ? 'الجلسة متوقفة مؤقتًا'
                      : 'الجلسة مغلقة'}
                </span>
              </div>
            </div>
          </div>

          {!editingCode ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyPasscode()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg transition-colors"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    تم النسخ
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    نسخ الرمز
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  setCustomCodeInput(session.passcodeDisplay ?? '');
                  setEditingCode(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                تعديل يدوي
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleRotatePasscode()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                توليد رمز جديد
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveCustomPasscode} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={customCodeInput}
                onChange={(e) => setCustomCodeInput(e.target.value)}
                placeholder="مثال: ARABIC-2026"
                maxLength={24}
                className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5C5C] w-44"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-3 py-1.5 text-xs font-semibold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg"
              >
                حفظ الرمز
              </button>
              <button
                type="button"
                onClick={() => setEditingCode(false)}
                className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900"
              >
                إلغاء
              </button>
            </form>
          )}
        </div>

        {/* Policy summary line */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1">
          <span>
            الكاميرا الإلزامية:{' '}
            <strong className="text-slate-900">{session.requireCamera ? 'مفعّلة' : 'اختيارية'}</strong>
          </span>
          <span>·</span>
          <span>
            ملء الشاشة:{' '}
            <strong className="text-slate-900">{session.requireFullscreen ? 'إلزامي' : 'اختياري'}</strong>
          </span>
          <span>·</span>
          <span>
            التعليق التلقائي بعد:{' '}
            <strong className="text-slate-900 tabular-nums">
              {session.violationWarningLimit + 1} مخالفات
            </strong>
          </span>
          <span>·</span>
          <span>
            لقطات التحقق الدورية كل:{' '}
            <strong className="text-slate-900 tabular-nums">{session.snapshotIntervalSec} ثانية</strong>
          </span>
        </div>

        {notice && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium">
            {notice}
          </div>
        )}
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
            {error}
          </div>
        )}
      </div>

      {/* Live Radar KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">إجمالي طلاب الفصل</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{students.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">يؤدّون الاختبار الآن</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{activeCount}</div>
        </div>
        <div
          className={`border rounded-xl p-4 ${
            suspendedCount > 0 ? 'bg-red-50 border-red-300' : 'bg-white border-slate-200'
          }`}
        >
          <div className="text-xs text-slate-600">معلّق ينتظر الإذن</div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              suspendedCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {suspendedCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">أنهوا الاختبار</div>
          <div className="text-2xl font-bold text-[#0F5C5C] mt-1 tabular-nums">{completedCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">إجمالي تنبيهات الرادار</div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              totalAlerts > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {totalAlerts}
          </div>
        </div>
      </div>

      {/* Main Proctoring Grid: Students Table (2/3) + Live Integrity Feed (1/3) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h4 className="font-bold text-slate-900 text-sm">رادار مراقبة الطلاب المباشر</h4>
                {session.status !== 'closed' && (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      streamStatus === 'connected' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    <Radio className="w-3 h-3" />
                    <span>
                      {streamStatus === 'connected'
                        ? 'بث لحظي متصل'
                        : streamStatus === 'connecting'
                          ? 'جاري ربط البث...'
                          : 'إعادة ربط البث...'}
                    </span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                وصول فوري للتنبيهات وإجابات الطلاب لحظة بلحظة مع ترتيب الحالات المعلّقة في المقدمة.
              </p>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {students.length} طالب
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">الطالب</th>
                  <th className="py-3 px-3 font-semibold">الحالة</th>
                  <th className="py-3 px-3 font-semibold">التقدم والمقياس</th>
                  <th className="py-3 px-3 font-semibold">الكاميرا والتحقق</th>
                  <th className="py-3 px-3 font-semibold">تنبيهات النزاهة</th>
                  <th className="py-3 px-4 font-semibold">قرار المراقب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-sm">
                      لا يوجد طلاب مسجلون في هذا الفصل بعد. سيظهر أي طالب يدخل بكلمة مرور الجلسة فورًا هنا.
                    </td>
                  </tr>
                ) : (
                  students.map((st) => {
                    const statusInfo = ATTEMPT_STATUS_META[st.status];
                    const pct =
                      st.targetQuestionCount > 0
                        ? Math.round((st.answeredCount / st.targetQuestionCount) * 100)
                        : 0;
                    const isDarkSnap = st.latestSnapshot?.isDarkFrame ?? false;

                    return (
                      <tr
                        key={st.studentUserId}
                        className={st.status === 'suspended' ? 'bg-red-50/40' : 'hover:bg-slate-50/70'}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 flex items-center gap-2">
                            <span>{st.studentName}</span>
                            {st.attemptNumber > 1 && (
                              <span className="text-[11px] font-bold text-[#0F5C5C] tabular-nums">
                                (المحاولة #{st.attemptNumber})
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            الصف {st.gradeLevel}
                            {st.lastHeartbeatAt ? ` · آخر اتصال ${formatTimeShort(st.lastHeartbeatAt)}` : ''}
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <div
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${statusInfo.bgClass} ${statusInfo.textClass}`}
                          >
                            {st.status === 'suspended' ? (
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            ) : st.status === 'completed' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : st.status === 'in_progress' ? (
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{statusInfo.labelAr}</span>
                          </div>
                          {st.status === 'suspended' && st.suspendedReasonAr && (
                            <div className="text-[11px] text-red-700 mt-1 max-w-[210px] leading-relaxed">
                              {st.suspendedReasonAr}
                            </div>
                          )}
                          {st.retestRequested && (
                            <div className="text-[11px] text-[#0F5C5C] font-semibold mt-1 max-w-[210px]">
                              طلب إعادة مرفوع للإدارة
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          {st.attemptId ? (
                            <div className="space-y-1 min-w-[115px]">
                              <div className="flex items-center justify-between text-xs tabular-nums">
                                <span className="font-semibold text-slate-800">
                                  {st.answeredCount} / {st.targetQuestionCount}
                                </span>
                                <span className="text-slate-500">{pct}%</span>
                              </div>
                              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#0F5C5C] rounded-full transition-all"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              {(st.finalScaleScore ?? st.currentScaleScore) !== null && (
                                <div className="text-[11px] text-slate-600 tabular-nums">
                                  {st.status === 'completed' ? 'الدرجة النهائية: ' : 'تقدير حالي: '}
                                  <strong className="text-[#0F5C5C]">
                                    {st.finalScaleScore ?? st.currentScaleScore}
                                  </strong>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          {st.attemptId ? (
                            <div className="flex items-center gap-2.5">
                              {st.latestSnapshot ? (
                                <button
                                  type="button"
                                  onClick={() => void openSnapshotGallery(st)}
                                  className="group relative w-14 h-10 rounded-md overflow-hidden border border-slate-200 shrink-0 bg-slate-900"
                                  title="عرض سجل لقطات التحقق"
                                >
                                  <img
                                    src={st.latestSnapshot.imageDataUrl}
                                    alt={`لقطة تحقق — ${st.studentName}`}
                                    className="w-full h-full object-cover"
                                  />
                                  <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/40 flex items-center justify-center transition-colors">
                                    <Eye className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100" />
                                  </span>
                                </button>
                              ) : (
                                <div className="w-14 h-10 rounded-md border border-dashed border-slate-200 flex items-center justify-center text-slate-400 bg-slate-50 shrink-0">
                                  <CameraOff className="w-4 h-4" />
                                </div>
                              )}

                              <div className="text-xs space-y-0.5">
                                <div className="flex items-center gap-1">
                                  {st.cameraActive ? (
                                    <Camera className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <CameraOff className="w-3.5 h-3.5 text-red-600" />
                                  )}
                                  <span
                                    className={
                                      st.cameraActive
                                        ? 'text-emerald-700 font-medium'
                                        : 'text-red-700 font-medium'
                                    }
                                  >
                                    {st.cameraActive ? 'نشطة' : 'متوقفة'}
                                  </span>
                                </div>
                                {isDarkSnap && (
                                  <div className="text-[11px] text-amber-700 font-medium">
                                    إطار معتم/مغطّى
                                  </div>
                                )}
                                {st.latestSnapshot && (
                                  <button
                                    type="button"
                                    onClick={() => void openSnapshotGallery(st)}
                                    className="text-[11px] text-[#0F5C5C] hover:underline font-medium"
                                  >
                                    سجل اللقطات
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          {st.attemptId ? (
                            <div className="space-y-1 text-xs">
                              <div
                                className={`font-semibold tabular-nums ${
                                  st.violationCount === 0
                                    ? 'text-emerald-700'
                                    : st.violationCount <= session.violationWarningLimit
                                      ? 'text-amber-700'
                                      : 'text-red-700'
                                }`}
                              >
                                {st.violationCount === 0
                                  ? 'سجل نظيف'
                                  : `${st.violationCount} مخالفة`}
                              </div>
                              {st.rapidGuessFlag && (
                                <div className="text-[11px] text-amber-800 flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  <span>اندفاع سريع ({st.rapidGuessCount})</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          {st.attemptId ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {st.status === 'suspended' && (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleAttemptDecision(st.attemptId!, 'resume')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg transition-colors"
                                >
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  السماح بالاستئناف
                                </button>
                              )}

                              {(st.status === 'suspended' ||
                                st.status === 'in_progress' ||
                                st.status === 'preflight') &&
                                (confirmTerminateAttemptId === st.attemptId ? (
                                  <div className="inline-flex items-center gap-1 bg-red-50 border border-red-300 rounded-lg px-2 py-1 text-[11px]">
                                    <button
                                      type="button"
                                      disabled={busyAction !== null}
                                      onClick={() =>
                                        void handleAttemptDecision(st.attemptId!, 'terminate')
                                      }
                                      className="font-bold text-red-700 hover:underline"
                                    >
                                      تأكيد الإنهاء
                                    </button>
                                    <span className="text-slate-300">|</span>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmTerminateAttemptId(null)}
                                      className="text-slate-600 hover:text-slate-900"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => setConfirmTerminateAttemptId(st.attemptId!)}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    إنهاء
                                  </button>
                                ))}

                              {canAuthorizeRetest ? (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => {
                                    const suggested: MasarInvalidationCategory = st.rapidGuessFlag
                                      ? 'rapid_guessing'
                                      : st.status === 'terminated' || st.status === 'suspended'
                                        ? 'integrity_breach'
                                        : 'technical_outage';
                                    setInvalidateStudent(st);
                                    setInvalidateCategory(suggested);
                                    setInvalidateReason(
                                      st.retestRequestNoteAr ||
                                        MASAR_INVALIDATION_CATEGORY_LABELS[suggested].defaultReasonAr
                                    );
                                    setReopenSessionIfClosed(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
                                  title="إلغاء صلاحية المحاولة وإتاحة محاولة جديدة للطالب"
                                >
                                  <RotateCcw className="w-3.5 h-3.5 text-[#0F5C5C]" />
                                  إلغاء وإتاحة إعادة
                                </button>
                              ) : !st.retestRequested ? (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => {
                                    setRequestRetestStudent(st);
                                    setRequestRetestNote(
                                      st.rapidGuessFlag
                                        ? 'تسرّع وتخمين عشوائي واضح لا يعكس مستوى الطالب الفعلي.'
                                        : ''
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-[#0F5C5C] hover:bg-teal-50 border border-[#0F5C5C]/30 rounded-lg transition-colors"
                                  title="رفع طلب مراجعة إلى إدارة المدرسة لإعادة الاختبار"
                                >
                                  <Send className="w-3 h-3" />
                                  طلب إعادة اختبار
                                </button>
                              ) : (
                                <span className="text-[11px] text-amber-800 font-medium">
                                  بانتظار قرار الإدارة
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Side: Real-Time Integrity Event Stream */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200">
            <h4 className="font-bold text-slate-900 text-sm">سجل أحداث رادار النزاهة</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              توثيق لحظي لكل محاولة مغادرة شاشة أو انقطاع كاميرا أو اختصار تصوير.
            </p>
          </div>
          <div className="divide-y divide-slate-100 max-h-[480px] overflow-y-auto">
            {recentEvents.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                لا توجد تنبيهات نزاهة مسجلة حتى الآن — سير الاختبار مستقر.
              </div>
            ) : (
              recentEvents.map((ev) => (
                <div key={ev.id} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{ev.studentName}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {formatTimeShort(ev.createdAt)}
                    </span>
                  </div>
                  <div
                    className={`text-xs font-semibold ${
                      ev.severity === 'critical'
                        ? 'text-red-700'
                        : ev.severity === 'warning'
                          ? 'text-amber-800'
                          : 'text-[#0F5C5C]'
                    }`}
                  >
                    {ev.eventLabelAr}
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{ev.detailAr}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Snapshot Verification Gallery Modal */}
      {galleryStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900">
                  سجل لقطات التحقق — {galleryStudent.studentName}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  آخر 12 لقطة تحقق (دخول، دوري، وعند تنبيهات النزاهة) محفوظة بدقة منخفضة للخصوصية.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGalleryStudent(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              {galleryLoading ? (
                <div className="py-12 text-center text-sm text-slate-500">جاري تحميل اللقطات...</div>
              ) : gallerySnapshots.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  لا توجد لقطات كاميرا مسجلة لهذه المحاولة حتى الآن.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {gallerySnapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="border border-slate-200 rounded-xl overflow-hidden bg-[#F7F9FA]"
                    >
                      <img
                        src={snap.imageDataUrl}
                        alt="لقطة تحقق"
                        className="w-full h-36 object-cover bg-slate-900"
                      />
                      <div className="p-2.5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span
                            className={`font-semibold ${
                              snap.triggerType === 'violation'
                                ? 'text-red-700'
                                : snap.triggerType === 'entry'
                                  ? 'text-[#0F5C5C]'
                                  : 'text-slate-700'
                            }`}
                          >
                            {snap.triggerType === 'entry'
                              ? 'لقطة الدخول'
                              : snap.triggerType === 'violation'
                                ? 'لقطة عند مخالفة'
                                : 'لقطة تحقق دورية'}
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            {formatTimeShort(snap.capturedAt)}
                          </span>
                        </div>
                        {snap.isDarkFrame && (
                          <div className="text-[11px] text-amber-800 font-medium">
                            تحذير: إطار شديد الإعتام (إضاءة {snap.brightnessScore})
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage A: Teacher Re-Test Review Request Modal */}
      {requestRetestStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  رفع طلب مراجعة لإعادة الاختبار
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  الطالب: {requestRetestStudent.studentName} · المحاولة #
                  {requestRetestStudent.attemptNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRequestRetestStudent(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitRetestRequest} className="p-5 space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  سبب التوصية بإعادة الاختبار (يُرسل لإدارة المدرسة والمشرف الأكاديمي)
                </span>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  maxLength={400}
                  value={requestRetestNote}
                  onChange={(e) => setRequestRetestNote(e.target.value)}
                  placeholder="مثال: انقطع الاتصال لدى الطالب وتكرر التخمين السريع، نوصي بإعادة الاختبار..."
                  className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                />
              </label>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRequestRetestStudent(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 border border-slate-200 rounded-lg"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null || requestRetestNote.trim().length < 5}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg"
                >
                  <Send className="w-3.5 h-3.5" />
                  رفع الطلب للإدارة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stage A: School Admin / Supervisor Soft Invalidation Modal */}
      {invalidateStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  إلغاء المحاولة وإتاحة إعادة الاختبار
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  الطالب: {invalidateStudent.studentName} · المحاولة #{invalidateStudent.attemptNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInvalidateStudent(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitInvalidateRetest} className="p-5 space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">تصنيف سبب الاستبعاد</span>
                <select
                  value={invalidateCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as MasarInvalidationCategory;
                    setInvalidateCategory(nextCat);
                    setInvalidateReason(MASAR_INVALIDATION_CATEGORY_LABELS[nextCat].defaultReasonAr);
                  }}
                  className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                >
                  {(
                    Object.keys(MASAR_INVALIDATION_CATEGORY_LABELS) as MasarInvalidationCategory[]
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {MASAR_INVALIDATION_CATEGORY_LABELS[cat].labelAr}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">السبب الموثّق</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={invalidateReason}
                  onChange={(e) => setInvalidateReason(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                />
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reopenSessionIfClosed}
                  onChange={(e) => setReopenSessionIfClosed(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#0F5C5C]"
                />
                <span className="text-xs text-slate-700">
                  إعادة فتح الجلسة تلقائيًا إن كانت مغلقة لبدء المحاولة #{invalidateStudent.attemptNumber + 1}
                </span>
              </label>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setInvalidateStudent(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 border border-slate-200 rounded-lg"
                >
                  تراجع
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-red-700 hover:bg-red-800 disabled:bg-slate-300 text-white rounded-lg"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  اعتماد الاستبعاد والإعادة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
