import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  BookOpenCheck,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  Compass,
  KeyRound,
  Lock,
  Plus,
  Radio,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  MASAR_TERM_LABELS,
  MASAR_TEST_MODE_META,
  type MasarAnalyticsDto,
  type MasarAttemptStatus,
  type MasarAttemptSummaryDto,
  type MasarOrgConfigDto,
  type MasarOrgPlatformComparisonDto,
  type MasarPrintableStudentReportDto,
  type MasarProctorSessionDto,
  type MasarServedQuestionDto,
  type MasarSnapshotRetentionSummaryDto,
  type MasarSuperAdminOrgRowDto,
  type MasarTerm,
  type MasarTestMode,
  type MasarWindowDto,
  type MasarWindowStatus,
} from '../../shared/masar.ts';
import type { ClassroomDto } from '../../shared/types.ts';
import { MasarOrgAnalyticsSection, MasarStudentReportCard } from '../masar/MasarAnalyticsPanel.tsx';
import { MasarExamLockdown } from '../masar/MasarExamLockdown.tsx';
import { MasarLiveRadarPanel } from '../masar/MasarLiveRadarPanel.tsx';
import {
  MasarCalibrationStudioPanel,
  MasarCrossSchoolBenchmarkPanel,
} from '../masar/MasarPhase2BenchmarksAndCalibration.tsx';
import {
  MasarSchoolA4ReportModal,
  MasarStudentA4ReportModal,
} from '../masar/MasarPrintableReportModal.tsx';
import { MasarStandardsGuidePanel } from '../masar/MasarStandardsGuidePanel.tsx';
import { MasarRetestGovernancePanel } from '../masar/MasarRetestGovernancePanel.tsx';
import { MasarReadingPassagesAdminPanel } from '../masar/MasarReadingPassagesAdminPanel.tsx';

interface MasarViewProps {
  onStartPracticeSkill?: (skillId: number) => void;
}

type MasarTab =
  | 'super_admin'
  | 'benchmarks'
  | 'calibration'
  | 'school_settings'
  | 'teacher_sessions'
  | 'retest_governance'
  | 'passages'
  | 'analytics'
  | 'standards'
  | 'student';

export const MasarView: React.FC<MasarViewProps> = ({ onStartPracticeSkill }) => {
  const { activeRole, realRole, isPreviewRole, activeOrgId, profile } = useAuth();

  const isRealSuperAdmin = realRole === 'platform_super_admin' && !isPreviewRole;
  const isSchoolAdmin =
    activeRole === 'platform_super_admin' ||
    activeRole === 'organization_admin' ||
    activeRole === 'academic_supervisor';
  const isTeacher = activeRole === 'teacher';
  const isStudentView = activeRole === 'student';

  const defaultTab: MasarTab = isStudentView
    ? 'student'
    : isRealSuperAdmin
      ? 'super_admin'
      : isSchoolAdmin
        ? 'school_settings'
        : 'teacher_sessions';

  const [activeTab, setActiveTab] = useState<MasarTab>(defaultTab);

  // Sync tab if user switches preview role
  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  // Shared org-level data
  const [config, setConfig] = useState<MasarOrgConfigDto | null>(null);
  const [windows, setWindows] = useState<MasarWindowDto[]>([]);
  const [classrooms, setClassrooms] = useState<ClassroomDto[]>([]);
  const [sessions, setSessions] = useState<MasarProctorSessionDto[]>([]);
  const [pendingRetestCount, setPendingRetestCount] = useState(0);
  const [loadingOrgData, setLoadingOrgData] = useState(false);

  // Super Admin org matrix
  const [superAdminOrgs, setSuperAdminOrgs] = useState<MasarSuperAdminOrgRowDto[]>([]);
  const [superAdminSearch, setSuperAdminSearch] = useState('');
  const [togglingOrgId, setTogglingOrgId] = useState<number | null>(null);

  // School Admin config draft & new window form
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [snapshotRetention, setSnapshotRetention] =
    useState<MasarSnapshotRetentionSummaryDto | null>(null);
  const [purgingSnapshots, setPurgingSnapshots] = useState(false);
  const [policyDraft, setPolicyDraft] = useState<{
    defaultQuestionCount: number;
    defaultTestMode: MasarTestMode;
    violationWarningLimit: number;
    requireCamera: boolean;
    snapshotIntervalSec: number;
    requireFullscreen: boolean;
    snapshotRetentionDays: number;
  }>({
    defaultQuestionCount: 36,
    defaultTestMode: 'comprehensive',
    violationWarningLimit: 2,
    requireCamera: true,
    snapshotIntervalSec: 45,
    requireFullscreen: true,
    snapshotRetentionDays: 90,
  });

  const [newWindowYear, setNewWindowYear] = useState('1447-1448');
  const [newWindowTerm, setNewWindowTerm] = useState<MasarTerm>('fall');
  const [newWindowStatus, setNewWindowStatus] = useState<MasarWindowStatus>('active');
  const [newWindowTitle, setNewWindowTitle] = useState('');
  const [savingWindow, setSavingWindow] = useState(false);

  // Teacher create session form & selected live radar session
  const [selectedLiveSessionId, setSelectedLiveSessionId] = useState<number | null>(null);
  const [sessionWindowId, setSessionWindowId] = useState<number>(0);
  const [sessionClassroomId, setSessionClassroomId] = useState<number>(0);
  const [sessionTestMode, setSessionTestMode] = useState<MasarTestMode>('comprehensive');
  const [sessionQuestionCount, setSessionQuestionCount] = useState<number>(36);
  const [sessionCustomPasscode, setSessionCustomPasscode] = useState('');
  const [sessionTitleAr, setSessionTitleAr] = useState('');
  const [creatingSession, setCreatingSession] = useState(false);

  // Analytics tab state
  const [analytics, setAnalytics] = useState<MasarAnalyticsDto | null>(null);
  const [schoolComparison, setSchoolComparison] = useState<MasarOrgPlatformComparisonDto | null>(
    null
  );
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsClassroomId, setAnalyticsClassroomId] = useState<number | null>(null);
  const [analyticsWindowId, setAnalyticsWindowId] = useState<number | null>(null);

  // Phase 2: A4 Printable report modals
  const [printableStudentReport, setPrintableStudentReport] =
    useState<MasarPrintableStudentReportDto | null>(null);
  const [loadingPrintableReport, setLoadingPrintableReport] = useState(false);
  const [showSchoolA4Modal, setShowSchoolA4Modal] = useState(false);

  // Student workspace & lockdown exam state
  const [studentSessions, setStudentSessions] = useState<MasarProctorSessionDto[]>([]);
  const [studentAttemptsMap, setStudentAttemptsMap] = useState<
    Record<number, { attemptId: number; status: MasarAttemptStatus; finalScaleScore: number | null }>
  >({});
  const [studentHistory, setStudentHistory] = useState<MasarAttemptSummaryDto[]>([]);
  const [selectedHistoryId, setSelectedHistoryId] = useState<number | null>(null);
  const [passcodeBySession, setPasscodeBySession] = useState<Record<number, string>>({});
  const [joiningSessionId, setJoiningSessionId] = useState<number | null>(null);
  const [activeLockdown, setActiveLockdown] = useState<{
    attempt: MasarAttemptSummaryDto;
    question: MasarServedQuestionDto | null;
  } | null>(null);

  // Feedback banners
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 1. Load Super Admin Governance Table
  const loadSuperAdminOrgs = useCallback(async () => {
    if (!isRealSuperAdmin) return;
    try {
      const res = await apiClient.listMasarSuperAdminOrgs();
      setSuperAdminOrgs(res.organizations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل قائمة المؤسسات.');
    }
  }, [isRealSuperAdmin]);

  // 2. Load Org Config, Windows, Classrooms, Sessions / Student Data
  const loadOrgWorkspace = useCallback(async () => {
    if (!activeOrgId) return;
    setLoadingOrgData(true);
    setError(null);
    try {
      const cfgRes = await apiClient.getMasarOrgConfig(activeOrgId);
      setConfig(cfgRes.config);
      setPolicyDraft({
        defaultQuestionCount: cfgRes.config.defaultQuestionCount,
        defaultTestMode: cfgRes.config.defaultTestMode,
        violationWarningLimit: cfgRes.config.violationWarningLimit,
        requireCamera: cfgRes.config.requireCamera,
        snapshotIntervalSec: cfgRes.config.snapshotIntervalSec,
        requireFullscreen: cfgRes.config.requireFullscreen,
        snapshotRetentionDays: cfgRes.config.snapshotRetentionDays ?? 90,
      });
      setSessionTestMode(cfgRes.config.defaultTestMode);
      setSessionQuestionCount(cfgRes.config.defaultQuestionCount);

      if (isStudentView) {
        const stuRes = await apiClient.getMasarStudentWorkspace(activeOrgId, isPreviewRole);
        setStudentSessions(stuRes.sessions);
        setStudentAttemptsMap(stuRes.myAttemptsBySession);
        setStudentHistory(stuRes.history);
        const firstCompleted = stuRes.history.find((h) => h.status === 'completed');
        setSelectedHistoryId(firstCompleted?.id ?? stuRes.history[0]?.id ?? null);
      } else {
        const [winRes, clsRes, sesRes, govRes, retRes] = await Promise.all([
          apiClient.listMasarWindows(activeOrgId),
          apiClient.listClassrooms(activeOrgId).catch(() => ({ classrooms: [] as ClassroomDto[] })),
          apiClient.listMasarSessions(activeOrgId).catch(() => ({ sessions: [] as MasarProctorSessionDto[] })),
          apiClient.getMasarRetestGovernance(activeOrgId).catch(() => null),
          isSchoolAdmin
            ? apiClient.getMasarSnapshotRetention(activeOrgId).catch(() => null)
            : Promise.resolve(null),
        ]);
        setWindows(winRes.windows);
        setClassrooms(clsRes.classrooms);
        setSessions(sesRes.sessions);
        setPendingRetestCount(govRes?.overview.summary.pendingRequestsCount ?? 0);
        setSnapshotRetention(retRes?.summary ?? null);

        const activeWin =
          winRes.windows.find((w: MasarWindowDto) => w.status === 'active') ?? winRes.windows[0];
        if (activeWin) setSessionWindowId((prev) => prev || activeWin.id);
        if (clsRes.classrooms.length > 0) {
          setSessionClassroomId((prev) => prev || clsRes.classrooms[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات قسم مسار.');
    } finally {
      setLoadingOrgData(false);
    }
  }, [activeOrgId, isPreviewRole, isSchoolAdmin, isStudentView]);

  const loadAnalytics = useCallback(async () => {
    if (!activeOrgId || isStudentView) return;
    setAnalyticsLoading(true);
    try {
      const [res, compRes] = await Promise.all([
        apiClient.getMasarAnalytics(activeOrgId, {
          classroomId: analyticsClassroomId,
          windowId: analyticsWindowId,
        }),
        apiClient
          .getMasarSchoolPlatformComparison(activeOrgId, 'all')
          .catch(() => ({ comparison: null })),
      ]);
      setAnalytics(res.analytics);
      setSchoolComparison(compRes.comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل تحليلات مسار.');
    } finally {
      setAnalyticsLoading(false);
    }
  }, [activeOrgId, analyticsClassroomId, analyticsWindowId, isStudentView]);

  const handleOpenStudentPrintableReport = useCallback(
    async (attemptId: number) => {
      if (!activeOrgId) return;
      setLoadingPrintableReport(true);
      setError(null);
      try {
        const res = await apiClient.getMasarPrintableStudentReport(activeOrgId, attemptId);
        setPrintableStudentReport(res.report);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تجهيز تقرير A4 للطباعة.');
      } finally {
        setLoadingPrintableReport(false);
      }
    },
    [activeOrgId]
  );

  useEffect(() => {
    void loadSuperAdminOrgs();
  }, [loadSuperAdminOrgs]);

  useEffect(() => {
    void loadOrgWorkspace();
  }, [loadOrgWorkspace]);

  useEffect(() => {
    if (activeTab === 'analytics') {
      void loadAnalytics();
    }
  }, [activeTab, loadAnalytics]);

  // Handlers: Super Admin toggle
  const handlePlatformToggle = async (orgId: number, enabled: boolean) => {
    setTogglingOrgId(orgId);
    setNotice(null);
    setError(null);
    try {
      await apiClient.setMasarPlatformEnabled(orgId, enabled);
      setNotice(
        enabled
          ? 'تم تفعيل صلاحية «اختبارات مسار» للمؤسسة. يمكن لإدارة المدرسة الآن تفعيلها لمعلميها.'
          : 'تم إيقاف صلاحية «اختبارات مسار» عن المؤسسة.'
      );
      await loadSuperAdminOrgs();
      if (orgId === activeOrgId) {
        await loadOrgWorkspace();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث صلاحية المؤسسة.');
    } finally {
      setTogglingOrgId(null);
    }
  };

  // Handlers: School Admin toggle & policy save
  const handleSchoolToggle = async (nextEnabled: boolean) => {
    if (!activeOrgId) return;
    setSavingPolicy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiClient.updateMasarSchoolConfig(activeOrgId, {
        schoolEnabled: nextEnabled,
      });
      setConfig(res.config);
      setNotice(
        nextEnabled
          ? 'تم تفعيل اختبارات «مسار» في المدرسة بنجاح؛ يمكن للمعلمين الآن فتح جلسات الاختبار لفصولهم.'
          : 'تم إيقاف اختبارات «مسار» مؤقتًا في المدرسة.'
      );
      await loadOrgWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث تفعيل المدرسة.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSaveSchoolPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId) return;
    setSavingPolicy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiClient.updateMasarSchoolConfig(activeOrgId, policyDraft);
      setConfig(res.config);
      const retRes = await apiClient.getMasarSnapshotRetention(activeOrgId).catch(() => null);
      if (retRes) setSnapshotRetention(retRes.summary);
      setNotice('تم حفظ سياسات الاختبار التكيفي وضوابط النزاهة والخصوصية بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ السياسات.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handlePurgeExpiredSnapshots = async () => {
    if (!activeOrgId) return;
    setPurgingSnapshots(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiClient.purgeExpiredMasarSnapshots(activeOrgId);
      setSnapshotRetention(res.summary);
      setNotice(
        res.deletedCount > 0
          ? `تم تنظيف وحذف ${res.deletedCount} لقطة كاميرا منتهية الصلاحية (أقدم من ${res.retentionDays} يومًا) وتوثيق العملية في سجل التدقيق.`
          : `لا توجد لقطات كاميرا أقدم من ${res.retentionDays} يومًا؛ سجل الخصوصية محدث بالكامل.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنظيف اللقطات المنتهية.');
    } finally {
      setPurgingSnapshots(false);
    }
  };

  const handleCreateWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId) return;
    setSavingWindow(true);
    setNotice(null);
    setError(null);
    try {
      await apiClient.upsertMasarWindow(activeOrgId, {
        academicYear: newWindowYear.trim(),
        term: newWindowTerm,
        titleAr: newWindowTitle.trim() || undefined,
        status: newWindowStatus,
      });
      setNewWindowTitle('');
      setNotice('تم حفظ نافذة القياس الموسمية بنجاح.');
      await loadOrgWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ نافذة القياس.');
    } finally {
      setSavingWindow(false);
    }
  };

  const handleQuickWindowStatus = async (win: MasarWindowDto, nextStatus: MasarWindowStatus) => {
    if (!activeOrgId) return;
    setNotice(null);
    setError(null);
    try {
      await apiClient.upsertMasarWindow(activeOrgId, {
        academicYear: win.academicYear,
        term: win.term,
        titleAr: win.titleAr,
        status: nextStatus,
      });
      setNotice(`تم تحديث حالة النافذة «${win.titleAr}».`);
      await loadOrgWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث النافذة.');
    }
  };

  // Handler: Teacher opens new proctored Masar session
  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId || !sessionWindowId || !sessionClassroomId) {
      setError('يرجى اختيار نافذة القياس النشطة والفصل الدراسي.');
      return;
    }
    setCreatingSession(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiClient.createMasarSession(activeOrgId, {
        windowId: sessionWindowId,
        classroomId: sessionClassroomId,
        titleAr: sessionTitleAr.trim() || undefined,
        testMode: sessionTestMode,
        targetQuestionCount: sessionQuestionCount,
        customPasscode: sessionCustomPasscode.trim() || undefined,
      });
      setSessionTitleAr('');
      setSessionCustomPasscode('');
      setNotice(
        `تم فتح جلسة الاختبار بنجاح. كلمة مرور الدخول للطلاب: ${res.session.passcodeDisplay ?? ''}`
      );
      await loadOrgWorkspace();
      setSelectedLiveSessionId(res.session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر فتح جلسة الاختبار.');
    } finally {
      setCreatingSession(false);
    }
  };

  // Handler: Student enters session passcode to join exam
  const handleStudentJoinSession = async (e: React.FormEvent, sessionId: number) => {
    e.preventDefault();
    if (!activeOrgId) return;
    const passcode = (passcodeBySession[sessionId] ?? '').trim();
    if (!passcode) {
      setError('يرجى إدخال كلمة مرور الدخول التي أعطاك إياها المعلم.');
      return;
    }
    setJoiningSessionId(sessionId);
    setError(null);
    setNotice(null);
    try {
      const joined = await apiClient.joinMasarSession(activeOrgId, sessionId, {
        passcode,
        previewMode: isPreviewRole,
      });
      setActiveLockdown({
        attempt: joined.attempt,
        question: joined.currentQuestion,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر الدخول إلى جلسة الاختبار.');
    } finally {
      setJoiningSessionId(null);
    }
  };

  const filteredSuperAdminOrgs = useMemo(() => {
    const q = superAdminSearch.trim().toLowerCase();
    if (!q) return superAdminOrgs;
    return superAdminOrgs.filter(
      (o) =>
        o.organizationName.toLowerCase().includes(q) ||
        o.schoolCode.toLowerCase().includes(q) ||
        (o.city ?? '').toLowerCase().includes(q)
    );
  }, [superAdminOrgs, superAdminSearch]);

  const activeWindows = useMemo(() => windows.filter((w) => w.status === 'active'), [windows]);

  const selectedStudentAttempt = useMemo(() => {
    if (studentHistory.length === 0) return null;
    return (
      studentHistory.find((h) => h.id === selectedHistoryId) ??
      studentHistory.find((h) => h.status === 'completed') ??
      studentHistory[0]
    );
  }, [selectedHistoryId, studentHistory]);

  // If student is actively inside the lockdown exam or viewing immediate post-exam report
  if (activeLockdown && activeOrgId) {
    return (
      <>
        <MasarExamLockdown
          organizationId={activeOrgId}
          studentName={profile?.fullName ?? 'طالب'}
          studentEmail={profile?.email ?? ''}
          initialAttempt={activeLockdown.attempt}
          initialQuestion={activeLockdown.question}
          onExit={() => {
            setActiveLockdown(null);
            void loadOrgWorkspace();
          }}
          onStartPracticeSkill={onStartPracticeSkill}
          onPrintStudentReport={(attemptId) => void handleOpenStudentPrintableReport(attemptId)}
        />
        {printableStudentReport && (
          <MasarStudentA4ReportModal
            report={printableStudentReport}
            onClose={() => setPrintableStudentReport(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
            <Compass className="w-4 h-4" />
            <span>مقياس مسار الطولي (140 – 260) · قياس تكيفي آمن للغة العربية</span>
          </div>
          <h2 className="text-2xl font-bold text-slate-900">
            مسار — اختبارات مسار للنمو التكيفي
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
            نظام قياس تكيّفي ثلاثي المواسم (الخريف · الشتاء · الربيع) مدعوم بكلمة مرور جلسة، وكاميرا تحقق إلزامية، ورادار نزاهة مباشر للمعلم، وتقارير نمو تربط الطالب بمهاراته الجاهزة للتعلّم فورًا.
          </p>
        </div>

        {/* Status summary of current active school */}
        {config && (
          <div className="bg-[#F7F9FA] border border-slate-200 rounded-xl px-4 py-3 text-xs space-y-1 min-w-[230px]">
            <div className="font-bold text-slate-900">{config.organizationName}</div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">صلاحية المنصة:</span>
              <span
                className={`font-semibold ${
                  config.platformEnabled ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {config.platformEnabled ? 'مفعّلة' : 'موقوفة'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">تفعيل إدارة المدرسة:</span>
              <span
                className={`font-semibold ${
                  config.schoolEnabled ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {config.schoolEnabled ? 'نشط للمعلمين' : 'غير مفعّل بعد'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Role-Adaptive Navigation Tabs */}
      {!isStudentView && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          {isRealSuperAdmin && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSelectedLiveSessionId(null);
                  setActiveTab('super_admin');
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                  activeTab === 'super_admin'
                    ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Building2 className="w-4 h-4" />
                حوكمة المدارس المشتركة
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedLiveSessionId(null);
                  setActiveTab('benchmarks');
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                  activeTab === 'benchmarks'
                    ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <TrendingUp className="w-4 h-4" />
                مقارنة المدارس والفروع
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedLiveSessionId(null);
                  setActiveTab('calibration');
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                  activeTab === 'calibration'
                    ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Scale className="w-4 h-4" />
                المعايرة الإحصائية (IRT)
              </button>
            </>
          )}

          {isSchoolAdmin && (
            <button
              type="button"
              onClick={() => {
                setSelectedLiveSessionId(null);
                setActiveTab('school_settings');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                activeTab === 'school_settings'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="w-4 h-4" />
              إعدادات المدرسة والنوافذ
            </button>
          )}

          {(isSchoolAdmin || isTeacher) && (
            <button
              type="button"
              onClick={() => setActiveTab('teacher_sessions')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                activeTab === 'teacher_sessions'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Radio className="w-4 h-4" />
              جلسات الاختبار والرادار المباشر
            </button>
          )}

          {(isSchoolAdmin || isTeacher) && (
            <button
              type="button"
              onClick={() => {
                setSelectedLiveSessionId(null);
                setActiveTab('retest_governance');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors tabular-nums ${
                activeTab === 'retest_governance'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              {pendingRetestCount > 0
                ? `حوكمة إعادة الاختبار (${pendingRetestCount})`
                : 'حوكمة إعادة الاختبار'}
            </button>
          )}

          {isSchoolAdmin && (
            <button
              type="button"
              onClick={() => {
                setSelectedLiveSessionId(null);
                setActiveTab('passages');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                activeTab === 'passages'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              مكتبة نصوص القراءة (PIRLS/PISA)
            </button>
          )}

          {(isSchoolAdmin || isTeacher) && (
            <button
              type="button"
              onClick={() => {
                setSelectedLiveSessionId(null);
                setActiveTab('analytics');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                activeTab === 'analytics'
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              تقارير النمو والمصفوفة الرباعية
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSelectedLiveSessionId(null);
              setActiveTab('standards');
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
              activeTab === 'standards'
                ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <BookOpenCheck className="w-4 h-4" />
            معايير التقييم والاعتمادية
          </button>
        </div>
      )}

      {/* Student Role Compact Switcher (Sessions/Reports vs Official Standards Guide) */}
      {isStudentView && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('student')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
              activeTab === 'student'
                ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            جلساتي وتقارير النمو
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('standards')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
              activeTab === 'standards'
                ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <BookOpenCheck className="w-4 h-4" />
            دليل معايير التقييم
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold">
          {error}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: Platform Super Admin — Enable / Disable Masar per School       */}
      {/* ===================================================================== */}
      {activeTab === 'super_admin' && isRealSuperAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-slate-900 text-base">
                تفعيل وتعطيل خاصية «اختبارات مسار» للمدارس والمؤسسات المشتركة
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                لا تستطيع أي مدرسة استخدام اختبارات مسار أو فتح جلسات مراقبة إلا بعد تفعيلها من هذه اللوحة ثم تفعيل إدارة المدرسة.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={superAdminSearch}
                onChange={(e) => setSuperAdminSearch(e.target.value)}
                placeholder="بحث باسم المدرسة أو الرمز..."
                className="w-full pr-9 pl-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">المؤسسة التعليمية</th>
                  <th className="py-3 px-3 font-semibold">الرمز والمدينة</th>
                  <th className="py-3 px-3 font-semibold">صلاحية مدير المنصة</th>
                  <th className="py-3 px-3 font-semibold">حالة تفعيل المدرسة</th>
                  <th className="py-3 px-3 font-semibold">النشاط (نوافذ · جلسات · محاولات)</th>
                  <th className="py-3 px-4 font-semibold">التحكم</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSuperAdminOrgs.map((org) => (
                  <tr key={org.organizationId} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-semibold text-slate-900">
                      {org.organizationName}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-600">
                      <span className="font-mono">{org.schoolCode}</span>
                      {org.city ? ` · ${org.city}` : ''}
                    </td>
                    <td className="py-3.5 px-3 text-xs font-bold">
                      {org.platformEnabled ? (
                        <span className="text-emerald-700 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          مفعّلة من المنصة
                        </span>
                      ) : (
                        <span className="text-slate-500 inline-flex items-center gap-1">
                          <Lock className="w-3.5 h-3.5" />
                          غير مفعّلة
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-xs">
                      {org.effectiveEnabled ? (
                        <span className="text-[#0F5C5C] font-semibold">نشطة وجاهزة للطلاب</span>
                      ) : org.platformEnabled ? (
                        <span className="text-amber-700">بانتظار تفعيل إدارة المدرسة</span>
                      ) : (
                        <span className="text-slate-400">مقفلة</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-600 tabular-nums">
                      {org.activeWindowsCount} نافذة · {org.sessionsCount} جلسة ·{' '}
                      {org.completedAttemptsCount} اختبار مكتمل
                    </td>
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        disabled={togglingOrgId === org.organizationId}
                        onClick={() =>
                          void handlePlatformToggle(org.organizationId, !org.platformEnabled)
                        }
                        className={`px-3.5 py-1.5 text-xs font-bold rounded-lg border transition-colors ${
                          org.platformEnabled
                            ? 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200'
                            : 'bg-[#0F5C5C] hover:bg-[#0B4747] text-white border-[#0F5C5C]'
                        }`}
                      >
                        {togglingOrgId === org.organizationId
                          ? 'جاري الحفظ...'
                          : org.platformEnabled
                            ? 'تعطيل الميزة'
                            : 'تفعيل للمؤسسة'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: School Admin — Activation, Proctoring Policy & Seasonal Windows*/}
      {/* ===================================================================== */}
      {activeTab === 'school_settings' && isSchoolAdmin && (
        <div className="space-y-5">
          {!activeOrgId ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
              يرجى اختيار مؤسسة تعليمية من الشريط العلوي لضبط إعدادات اختبارات «مسار».
            </div>
          ) : loadingOrgData && !config ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              جاري تحميل إعدادات المدرسة...
            </div>
          ) : config ? (
            <>
              {/* Step 1: School Activation Gate */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {config.effectiveEnabled ? (
                      <ShieldCheck className="w-5 h-5 text-emerald-700" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-amber-600" />
                    )}
                    <h3 className="font-bold text-slate-900">
                      تفعيل خاصية اختبارات «مسار» لمعلمي وطلاب المدرسة
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
                    {!config.platformEnabled
                      ? 'هذه الميزة غير مفعّلة لهذه المؤسسة من قِبل مدير المنصة العام بعد. يرجى التواصل مع إدارة المنصة لتفعيل الاشتراك في اختبارات مسار.'
                      : config.schoolEnabled
                        ? 'الخاصية مفعّلة الآن؛ يمكن لمعلمي الفصول فتح جلسات اختبار وتوليد كلمات المرور للطلاب.'
                        : 'صلاحية المنصة متاحة لمدرستك. اضغط «تفعيل اختبارات مسار للمدرسة» ليتمكن المعلمون من فتح الاختبارات وتُنشأ نافذة القياس الافتراضية تلقائيًا.'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!config.platformEnabled || savingPolicy}
                  onClick={() => void handleSchoolToggle(!config.schoolEnabled)}
                  className={`px-5 py-2.5 text-xs font-bold rounded-xl border transition-colors ${
                    !config.platformEnabled
                      ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                      : config.schoolEnabled
                        ? 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200'
                        : 'bg-[#0F5C5C] hover:bg-[#0B4747] text-white border-[#0F5C5C]'
                  }`}
                >
                  {savingPolicy
                    ? 'جاري الحفظ...'
                    : config.schoolEnabled
                      ? 'إيقاف الميزة في المدرسة'
                      : 'تفعيل اختبارات مسار للمدرسة'}
                </button>
              </div>

              {/* Step 2: Adaptive Testing & Security Policy Settings */}
              <form
                onSubmit={handleSaveSchoolPolicy}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Sliders className="w-4 h-4 text-[#0F5C5C]" />
                  <h4 className="font-bold text-slate-900 text-sm">
                    ضوابط الاختبار التكيفي وسياسات الأمان والكاميرا
                  </h4>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-slate-700">
                      نوع الاختبار الافتراضي
                    </span>
                    <select
                      value={policyDraft.defaultTestMode}
                      onChange={(e) =>
                        setPolicyDraft((p) => ({
                          ...p,
                          defaultTestMode: e.target.value as MasarTestMode,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                    >
                      {(Object.keys(MASAR_TEST_MODE_META) as MasarTestMode[]).map((m) => (
                        <option key={m} value={m}>
                          {MASAR_TEST_MODE_META[m].labelAr}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-slate-700">
                      عدد الأسئلة التكيّفية (12 – 44)
                    </span>
                    <input
                      type="number"
                      min={12}
                      max={44}
                      value={policyDraft.defaultQuestionCount}
                      onChange={(e) =>
                        setPolicyDraft((p) => ({
                          ...p,
                          defaultQuestionCount: Number(e.target.value) || 36,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg tabular-nums"
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-slate-700">
                      عدد الإنذارات قبل التعليق التلقائي (1 – 5)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={policyDraft.violationWarningLimit}
                      onChange={(e) =>
                        setPolicyDraft((p) => ({
                          ...p,
                          violationWarningLimit: Number(e.target.value) || 2,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg tabular-nums"
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-slate-700">
                      فترة لقطات التحقق الدورية بالكاميرا (بالثواني)
                    </span>
                    <input
                      type="number"
                      min={15}
                      max={180}
                      value={policyDraft.snapshotIntervalSec}
                      onChange={(e) =>
                        setPolicyDraft((p) => ({
                          ...p,
                          snapshotIntervalSec: Number(e.target.value) || 45,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg tabular-nums"
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-slate-700">
                      فترة الاحتفاظ بلقطات التحقق (الخصوصية)
                    </span>
                    <select
                      value={policyDraft.snapshotRetentionDays}
                      onChange={(e) =>
                        setPolicyDraft((p) => ({
                          ...p,
                          snapshotRetentionDays: Number(e.target.value) || 90,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                    >
                      <option value={30}>30 يومًا (حد أدنى للخصوصية)</option>
                      <option value={60}>60 يومًا</option>
                      <option value={90}>90 يومًا (موصى به — فصل دراسي)</option>
                      <option value={180}>180 يومًا (نصف عام دراسي)</option>
                    </select>
                  </label>

                  <label className="flex items-center gap-2.5 pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={policyDraft.requireCamera}
                      onChange={(e) =>
                        setPolicyDraft((p) => ({ ...p, requireCamera: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#0F5C5C]"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      إلزام تشغيل الكاميرا وكشف انقطاعها ولقطات التحقق
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={policyDraft.requireFullscreen}
                      onChange={(e) =>
                        setPolicyDraft((p) => ({ ...p, requireFullscreen: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#0F5C5C]"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      إلزام وضع ملء الشاشة طوال الاختبار
                    </span>
                  </label>
                </div>

                {snapshotRetention && (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-800">
                        حوكمة خصوصية لقطات الكاميرا (الاحتفاظ: {snapshotRetention.retentionDays} يومًا)
                      </div>
                      <div className="text-slate-600 tabular-nums">
                        إجمالي اللقطات المحفوظة: <strong>{snapshotRetention.totalSnapshots}</strong> ·
                        منتهية الصلاحية وجاهزة للتنظيف:{' '}
                        <strong
                          className={
                            snapshotRetention.expiredSnapshots > 0
                              ? 'text-amber-800'
                              : 'text-emerald-700'
                          }
                        >
                          {snapshotRetention.expiredSnapshots}
                        </strong>
                        {snapshotRetention.lastPurgedAt && (
                          <span>
                            {' '}
                            · آخر تنظيف:{' '}
                            {new Date(snapshotRetention.lastPurgedAt).toLocaleDateString('ar-SA')}
                          </span>
                        )}
                      </div>
                    </div>

                    {(activeRole === 'organization_admin' ||
                      activeRole === 'platform_super_admin') && (
                      <button
                        type="button"
                        disabled={purgingSnapshots}
                        onClick={() => void handlePurgeExpiredSnapshots()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {purgingSnapshots
                            ? 'جاري التنظيف...'
                            : 'تنظيف اللقطات المنتهية الآن'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={savingPolicy}
                    className="px-5 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg"
                  >
                    {savingPolicy ? 'جاري الحفظ...' : 'حفظ سياسات المدرسة'}
                  </button>
                </div>
              </form>

              {/* Step 3: Seasonal Testing Windows (Fall / Winter / Spring) */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Calendar className="w-4 h-4 text-[#0F5C5C]" />
                  <h4 className="font-bold text-slate-900 text-sm">
                    نوافذ القياس الموسمية (الخريف · الشتاء · الربيع)
                  </h4>
                </div>

                <form
                  onSubmit={handleCreateWindow}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-[#F7F9FA] p-4 rounded-xl border border-slate-200"
                >
                  <input
                    type="text"
                    value={newWindowYear}
                    onChange={(e) => setNewWindowYear(e.target.value)}
                    placeholder="العام الدراسي (1447-1448)"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                  <select
                    value={newWindowTerm}
                    onChange={(e) => setNewWindowTerm(e.target.value as MasarTerm)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="fall">{MASAR_TERM_LABELS.fall}</option>
                    <option value="winter">{MASAR_TERM_LABELS.winter}</option>
                    <option value="spring">{MASAR_TERM_LABELS.spring}</option>
                  </select>
                  <input
                    type="text"
                    value={newWindowTitle}
                    onChange={(e) => setNewWindowTitle(e.target.value)}
                    placeholder="عنوان مخصص (اختياري)"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                  <select
                    value={newWindowStatus}
                    onChange={(e) => setNewWindowStatus(e.target.value as MasarWindowStatus)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="active">نشطة الآن</option>
                    <option value="scheduled">مجدولة</option>
                    <option value="closed">مغلقة</option>
                  </select>
                  <button
                    type="submit"
                    disabled={savingWindow || !config.platformEnabled}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة / تحديث نافذة
                  </button>
                </form>

                {windows.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-6">
                    لم تُنشأ نوافذ قياس بعد. أنشئ نافذة «الخريف» أو فعّل المدرسة لإنشائها تلقائيًا.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {windows.map((w) => (
                      <div
                        key={w.id}
                        className="border border-slate-200 rounded-xl p-4 space-y-2.5 flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-500">{w.academicYear}</span>
                            <span
                              className={`font-bold ${
                                w.status === 'active'
                                  ? 'text-emerald-700'
                                  : w.status === 'scheduled'
                                    ? 'text-amber-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              {w.status === 'active'
                                ? 'نشطة'
                                : w.status === 'scheduled'
                                  ? 'مجدولة'
                                  : 'مغلقة'}
                            </span>
                          </div>
                          <div className="font-bold text-slate-900 text-sm mt-1">{w.titleAr}</div>
                          <div className="text-xs text-slate-500 mt-1 tabular-nums">
                            {w.sessionsCount} جلسة · {w.completedAttemptsCount} اختبار مكتمل
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                          {w.status !== 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickWindowStatus(w, 'active')}
                              className="text-xs font-semibold text-[#0F5C5C] hover:underline"
                            >
                              تفعيل النافذة
                            </button>
                          )}
                          {w.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickWindowStatus(w, 'closed')}
                              className="text-xs font-semibold text-slate-600 hover:text-red-700"
                            >
                              إغلاق النافذة
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: Teacher & Admin Proctor Sessions + Live Radar                  */}
      {/* ===================================================================== */}
      {activeTab === 'teacher_sessions' && (isSchoolAdmin || isTeacher) && activeOrgId && (
        <div className="space-y-5">
          {selectedLiveSessionId ? (
            <MasarLiveRadarPanel
              organizationId={activeOrgId}
              sessionId={selectedLiveSessionId}
              canAuthorizeRetest={isSchoolAdmin}
              onSessionUpdated={() => void loadOrgWorkspace()}
              onClosePanel={() => setSelectedLiveSessionId(null)}
            />
          ) : !config?.effectiveEnabled ? (
            <div className="bg-white border border-amber-200 rounded-xl p-8 text-center space-y-2">
              <Lock className="w-8 h-8 text-amber-600 mx-auto" />
              <h3 className="font-bold text-slate-900">
                خاصية اختبارات «مسار» غير مفعّلة حاليًا لهذه المدرسة
              </h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                {!config?.platformEnabled
                  ? 'يلزم أولًا تفعيل الميزة لهذه المؤسسة من مدير المنصة العام، ثم تفعيلها من إدارة المدرسة.'
                  : 'تمت الموافقة من المنصة؛ بانتظار قيام إدارة المدرسة بتفعيل الميزة من تبويب «إعدادات المدرسة والنوافذ».'}
              </p>
            </div>
          ) : (
            <>
              {/* Create New Classroom Proctor Session Form */}
              <form
                onSubmit={handleCreateSession}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-base">
                      فتح جلسة اختبار «مسار» جديدة للفصل
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      يولّد النظام كلمة مرور آمنة تلقائيًا مع إمكانية كتابة رمز مخصص أو تعديله لاحقًا.
                    </p>
                  </div>
                </div>

                {activeWindows.length === 0 || classrooms.length === 0 ? (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
                    {activeWindows.length === 0
                      ? 'لا توجد نافذة قياس موسمية نشطة حاليًا؛ يرجى تفعيل نافذة من إعدادات المدرسة.'
                      : 'لا توجد فصول دراسية مسندة لك بعد.'}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-slate-700">
                          نافذة القياس النشطة
                        </span>
                        <select
                          value={sessionWindowId}
                          onChange={(e) => setSessionWindowId(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                        >
                          {activeWindows.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.titleAr}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-slate-700">الفصل الدراسي</span>
                        <select
                          value={sessionClassroomId}
                          onChange={(e) => setSessionClassroomId(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                        >
                          {classrooms.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} — الصف {c.gradeLevel}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-slate-700">نوع الاختبار</span>
                        <select
                          value={sessionTestMode}
                          onChange={(e) => setSessionTestMode(e.target.value as MasarTestMode)}
                          className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                        >
                          {(Object.keys(MASAR_TEST_MODE_META) as MasarTestMode[]).map((m) => (
                            <option key={m} value={m}>
                              {MASAR_TEST_MODE_META[m].shortAr}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-slate-700">
                          عدد الأسئلة التكيّفية (12 – 44)
                        </span>
                        <input
                          type="number"
                          min={12}
                          max={44}
                          value={sessionQuestionCount}
                          onChange={(e) => setSessionQuestionCount(Number(e.target.value) || 36)}
                          className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg tabular-nums"
                        />
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-slate-700">
                          كلمة مرور مخصصة (اختياري — اتركه فارغًا للتوليد التلقائي)
                        </span>
                        <input
                          type="text"
                          dir="ltr"
                          value={sessionCustomPasscode}
                          onChange={(e) => setSessionCustomPasscode(e.target.value)}
                          placeholder="مثال: MSR-9012"
                          maxLength={24}
                          className="w-full px-3 py-2 text-xs font-mono bg-[#F7F9FA] border border-slate-200 rounded-lg"
                        />
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-slate-700">
                          عنوان الجلسة (اختياري)
                        </span>
                        <input
                          type="text"
                          value={sessionTitleAr}
                          onChange={(e) => setSessionTitleAr(e.target.value)}
                          placeholder="يُنشأ تلقائيًا باسم الفصل والنافذة"
                          className="w-full px-3 py-2 text-xs bg-[#F7F9FA] border border-slate-200 rounded-lg"
                        />
                      </label>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={creatingSession}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-xl"
                      >
                        <KeyRound className="w-4 h-4" />
                        <span>
                          {creatingSession
                            ? 'جاري فتح الجلسة وتوليد الرمز...'
                            : 'فتح جلسة الاختبار وتوليد كلمة المرور'}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </form>

              {/* Sessions List */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h4 className="font-bold text-slate-900 text-sm">
                    جلسات الاختبار المفتوحة والسابقة ({sessions.length})
                  </h4>
                </div>

                {sessions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    لم تُفتح أي جلسة اختبار «مسار» بعد. استخدم النموذج أعلاه لفتح أول جلسة وتوليد كلمة مرور الدخول لطلاب الفصل.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {sessions.map((ses) => (
                      <div
                        key={ses.id}
                        className="p-4 md:px-5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span
                              className={`font-bold ${
                                ses.status === 'open'
                                  ? 'text-emerald-700'
                                  : ses.status === 'paused'
                                    ? 'text-amber-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              {ses.status === 'open'
                                ? 'مفتوحة الآن'
                                : ses.status === 'paused'
                                  ? 'متوقفة مؤقتًا'
                                  : 'مغلقة'}
                            </span>
                            <span>·</span>
                            <span>{ses.classroomName}</span>
                            <span>·</span>
                            <span>{ses.windowTitleAr}</span>
                            <span>·</span>
                            <span>{ses.testModeLabelAr}</span>
                          </div>
                          <div className="font-bold text-slate-900 text-sm">{ses.titleAr}</div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
                            <span>
                              كلمة المرور:{' '}
                              <strong dir="ltr" className="font-mono text-[#0F5C5C]">
                                {ses.passcodeDisplay}
                              </strong>
                            </span>
                            <span>·</span>
                            <span>نشط: {ses.activeCount}</span>
                            {ses.suspendedCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-red-700 font-bold">
                                  معلّق ينتظر الإذن: {ses.suspendedCount}
                                </span>
                              </>
                            )}
                            <span>·</span>
                            <span>مكتمل: {ses.completedCount} / {ses.enrolledCount}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSelectedLiveSessionId(ses.id)}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg transition-colors"
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span>فتح رادار المراقبة المباشر</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1B & 1C: Phase 2 Super Admin Cross-School Benchmarks & IRT Studio */}
      {/* ===================================================================== */}
      {activeTab === 'benchmarks' && isRealSuperAdmin && <MasarCrossSchoolBenchmarkPanel />}

      {activeTab === 'calibration' && isRealSuperAdmin && <MasarCalibrationStudioPanel />}

      {/* ===================================================================== */}
      {/* TAB 3B: Stage A Re-Test Governance & Soft Invalidation                */}
      {/* ===================================================================== */}
      {activeTab === 'retest_governance' && (isSchoolAdmin || isTeacher) && activeOrgId && (
        <MasarRetestGovernancePanel
          organizationId={activeOrgId}
          onGovernanceChanged={() => void loadOrgWorkspace()}
        />
      )}

      {/* ===================================================================== */}
      {/* TAB 3C: Stage D Extended Reading Passages Library & Admin Editor      */}
      {/* ===================================================================== */}
      {activeTab === 'passages' && isSchoolAdmin && activeOrgId && (
        <MasarReadingPassagesAdminPanel organizationId={activeOrgId} />
      )}

      {/* ===================================================================== */}
      {/* TAB 4: Teacher & School Growth Analytics + Quadrant                   */}
      {/* ===================================================================== */}
      {activeTab === 'analytics' && (isSchoolAdmin || isTeacher) && activeOrgId && (
        <MasarOrgAnalyticsSection
          organizationId={activeOrgId}
          analytics={analytics}
          comparison={schoolComparison}
          loading={analyticsLoading}
          classrooms={classrooms}
          windows={windows}
          selectedClassroomId={analyticsClassroomId}
          selectedWindowId={analyticsWindowId}
          onChangeClassroom={setAnalyticsClassroomId}
          onChangeWindow={setAnalyticsWindowId}
          onPrintSchoolReport={() => setShowSchoolA4Modal(true)}
        />
      )}

      {/* ===================================================================== */}
      {/* TAB 4B: International Standards & Stage Blueprints Guide (All Roles)  */}
      {/* ===================================================================== */}
      {activeTab === 'standards' && (
        <MasarStandardsGuidePanel organizationName={config?.organizationName ?? null} />
      )}

      {/* ===================================================================== */}
      {/* TAB 5: Student View — Passcode Entry + Longitudinal Growth Report     */}
      {/* ===================================================================== */}
      {isStudentView && activeTab === 'student' && (
        <div className="space-y-6">
          {!config?.effectiveEnabled ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <Lock className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="font-bold text-slate-900">اختبارات «مسار» غير مفعّلة في مدرستك حاليًا</h3>
              <p className="text-xs text-slate-500">
                سيظهر لك الاختبار هنا فور تفعيله من إدارة المدرسة وفتح المعلم للجلسة.
              </p>
            </div>
          ) : (
            <>
              {/* Open Classroom Sessions Requiring Passcode */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#0F5C5C]" />
                      جلسات اختبار «مسار» المفتوحة لك الآن
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      لا يُفتح الاختبار إلا بكلمة المرور التي يعطيها لك المعلم داخل القاعة، مع تفعيل الكاميرا وملء الشاشة تلقائيًا.
                    </p>
                  </div>
                </div>

                {studentSessions.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    لا توجد جلسة اختبار مفتوحة لفصلك في هذه اللحظة. انتظر قيام المعلم بفتح الجلسة وتزويدك بكلمة المرور.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {studentSessions.map((ses) => {
                      const myAttempt = studentAttemptsMap[ses.id];
                      const isCompleted = myAttempt?.status === 'completed';
                      const isTerminated = myAttempt?.status === 'terminated';

                      return (
                        <div
                          key={ses.id}
                          className="border border-slate-200 rounded-xl p-4 bg-[#F7F9FA] flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-slate-500">
                              <span>{ses.windowTitleAr}</span>
                              <span className="tabular-nums">{ses.targetQuestionCount} سؤالًا</span>
                            </div>
                            <div className="font-bold text-slate-900 text-sm">{ses.titleAr}</div>
                            <div className="text-xs text-slate-600">
                              {ses.classroomName} · المعلم: {ses.teacherName} · {ses.testModeLabelAr}
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-500 pt-1">
                              {ses.requireCamera && (
                                <span className="inline-flex items-center gap-1">
                                  <Camera className="w-3.5 h-3.5 text-[#0F5C5C]" />
                                  كاميرا إلزامية
                                </span>
                              )}
                              {ses.requireFullscreen && (
                                <span className="inline-flex items-center gap-1">
                                  <ShieldCheck className="w-3.5 h-3.5 text-[#0F5C5C]" />
                                  ملء شاشة ورادار نزاهة
                                </span>
                              )}
                            </div>
                          </div>

                          {isCompleted ? (
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-semibold flex items-center justify-between">
                              <span>أتممت هذه الجلسة بنجاح</span>
                              <span className="font-bold tabular-nums">
                                درجة مسار: {myAttempt.finalScaleScore}
                              </span>
                            </div>
                          ) : isTerminated ? (
                            <div className="p-3 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-600 font-semibold">
                              تم إغلاق محاولتك في هذه الجلسة بقرار المعلم.
                            </div>
                          ) : (
                            <form
                              onSubmit={(e) => void handleStudentJoinSession(e, ses.id)}
                              className="flex flex-col sm:flex-row gap-2"
                            >
                              <input
                                type="text"
                                dir="ltr"
                                value={passcodeBySession[ses.id] ?? ''}
                                onChange={(e) =>
                                  setPasscodeBySession((prev) => ({
                                    ...prev,
                                    [ses.id]: e.target.value,
                                  }))
                                }
                                placeholder="أدخل كلمة مرور الجلسة..."
                                className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
                                autoComplete="off"
                              />
                              <button
                                type="submit"
                                disabled={joiningSessionId === ses.id}
                                className="px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg shrink-0"
                              >
                                {joiningSessionId === ses.id
                                  ? 'جاري التحقق...'
                                  : myAttempt
                                    ? 'متابعة الجلسة'
                                    : 'دخول الاختبار الآمن'}
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Student Longitudinal Growth Report & History */}
              {selectedStudentAttempt && (
                <div className="space-y-4">
                  {studentHistory.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-600">
                        اختر تقرير قياس سابق:
                      </span>
                      {studentHistory
                        .filter((h) => h.status === 'completed')
                        .map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => setSelectedHistoryId(h.id)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                              selectedStudentAttempt.id === h.id
                                ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {h.windowTitleAr} ({h.finalScaleScore})
                          </button>
                        ))}
                    </div>
                  )}

                  {selectedStudentAttempt.status === 'completed' && (
                    <MasarStudentReportCard
                      organizationId={activeOrgId ?? undefined}
                      attempt={selectedStudentAttempt}
                      history={studentHistory}
                      onStartPracticeSkill={onStartPracticeSkill}
                      onPrintStudentReport={(attemptId) =>
                        void handleOpenStudentPrintableReport(attemptId)
                      }
                      printingReport={loadingPrintableReport}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Official A4 Printable Modals */}
      {printableStudentReport && (
        <MasarStudentA4ReportModal
          report={printableStudentReport}
          onClose={() => setPrintableStudentReport(null)}
        />
      )}

      {showSchoolA4Modal && analytics && config && (
        <MasarSchoolA4ReportModal
          organizationName={config.organizationName}
          schoolCode={config.schoolCode}
          scopeLabelAr={[
            analyticsWindowId
              ? windows.find((w) => w.id === analyticsWindowId)?.titleAr ?? 'نافذة محددة'
              : 'جميع النوافذ الموسمية',
            analyticsClassroomId
              ? classrooms.find((c) => c.id === analyticsClassroomId)?.name ?? 'فصل محدد'
              : 'جميع الفصول',
          ].join(' · ')}
          analytics={analytics}
          comparison={schoolComparison}
          onClose={() => setShowSchoolA4Modal(false)}
        />
      )}
    </div>
  );
};
