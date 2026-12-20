import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Compass,
  Layers,
  Play,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient, type MasterySuiteOverviewDto } from '../../lib/apiClient.ts';
import {
  MASTERY_STATUS_LABELS,
  SESSION_TYPE_LABELS,
  type MasteryStatus,
  type SessionType,
  type StudentSafeQuestionPayload,
} from '../../shared/mastery.ts';
import { ERROR_TYPE_LABELS, type ErrorType } from '../../shared/questions.ts';
import { SUBMISSION_STATUS_LABELS } from '../../shared/teacherAnalytics.ts';
import type {
  PracticeDashboardDto,
  PracticeSessionStateDto,
} from '../../shared/types.ts';
import { PracticeSessionPlayer } from '../practice/PracticeSessionPlayer.tsx';
import { SkillUnitsSection } from '../units/SkillUnitsSection.tsx';
import { DiagnosticPlacementPanel } from '../competitive/DiagnosticPlacementPanel.tsx';
import { InteractiveSentenceLab } from '../competitive/InteractiveSentenceLab.tsx';
import { SpacedRepetitionPanel } from '../competitive/SpacedRepetitionPanel.tsx';
import { MasteryCertificatesPanel } from '../competitive/MasteryCertificatesPanel.tsx';
import { WeeklyMasteryChallengePanel } from '../competitive/WeeklyMasteryChallengePanel.tsx';

interface PracticeHubViewProps {
  initialSkillId?: number;
}

export function PracticeHubView({ initialSkillId }: PracticeHubViewProps) {
  const { activeOrgId, subjects } = useAuth();

  const [dashboard, setDashboard] = useState<PracticeDashboardDto | null>(null);
  const [suiteOverview, setSuiteOverview] = useState<MasterySuiteOverviewDto | null>(null);
  const [activeTab, setActiveTab] = useState<
    'units' | 'diagnostic' | 'sentence_lab' | 'spaced_rep' | 'certificates' | 'weekly_challenge'
  >('units');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingSkillId, setStartingSkillId] = useState<number | null>(null);
  const [unitsRefreshKey, setUnitsRefreshKey] = useState(0);

  // Filters
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Active Practice Session state
  const [activeSessionBundle, setActiveSessionBundle] = useState<{
    session: PracticeSessionStateDto;
    currentQuestion: StudentSafeQuestionPayload;
    mastery: {
      masteryScore: number;
      confidenceLevel: number;
      attemptsCount: number;
      correctCount: number;
      verificationStatus: MasteryStatus;
    };
  } | null>(null);

  const loadSuiteOverview = useCallback(async () => {
    try {
      const overview = await apiClient.getMasterySuiteOverview(activeOrgId);
      setSuiteOverview(overview);
    } catch {
      // Non-blocking: core practice dashboard remains available
    }
  }, [activeOrgId]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res] = await Promise.all([
        apiClient.getPracticeDashboard(activeOrgId),
        loadSuiteOverview(),
      ]);
      setDashboard(res.dashboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل مساحة التدريب التكيفي.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, loadSuiteOverview]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleStartSession = useCallback(
    async (skillId: number, sessionType: SessionType) => {
      setStartingSkillId(skillId);
      setError(null);
      try {
        const res = await apiClient.startPracticeSession({
          organizationId: activeOrgId,
          skillId,
          sessionType,
        });
        setActiveSessionBundle(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر بدء الجلسة التدريبية.');
      } finally {
        setStartingSkillId(null);
      }
    },
    [activeOrgId]
  );

  // Auto-launch if navigated directly from a specific skill in SkillsMapView
  const [didAutoStart, setDidAutoStart] = useState(false);
  useEffect(() => {
    if (initialSkillId && !didAutoStart && dashboard) {
      setDidAutoStart(true);
      void handleStartSession(initialSkillId, 'practice');
    }
  }, [initialSkillId, didAutoStart, dashboard, handleStartSession]);

  // If inside an active practice session, render the focused player
  if (activeSessionBundle) {
    return (
      <PracticeSessionPlayer
        organizationId={activeSessionBundle.session.organizationId}
        initialSession={activeSessionBundle.session}
        initialQuestion={activeSessionBundle.currentQuestion}
        initialMastery={activeSessionBundle.mastery}
        onExit={() => {
          setActiveSessionBundle(null);
          setUnitsRefreshKey((k) => k + 1);
          void loadDashboard();
        }}
        onStartAnotherSession={(skillId, sType) => {
          void handleStartSession(skillId, sType);
        }}
      />
    );
  }

  const filteredSkills = (dashboard?.skills ?? []).filter((sk) => {
    if (subjectFilter !== 'all' && sk.subjectCode !== subjectFilter) return false;
    if (statusFilter !== 'all' && sk.verificationStatus !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="pb-5 border-b border-slate-200 space-y-4">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            المحرّك التكيفي وقياس الإتقان المتحقق · اللغة العربية (١–١٢)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            مساحة التدريب التكيفي والإتقان
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            تدرّب على الوحدات والمهارات المصغّرة، واكتشف فجواتك في ٥ دقائق، وفكّك الجمل بصريًا في
            مختبر الإعراب، وحافظ على ثبات القواعد بالتكرار المتباعد والشهادات الموثّقة.
          </p>
        </div>

        {/* Clean Segmented Sub-Navigation for Competitive Mastery Suite */}
        <nav
          aria-label="أدوات التدريب والإتقان المتقدمة"
          className="flex flex-wrap items-center gap-2 pt-1"
        >
          {[
            {
              id: 'units' as const,
              label: 'الوحدات والتدريب',
              icon: BookOpen,
              count: null as string | null,
            },
            {
              id: 'diagnostic' as const,
              label: 'التشخيص (٥ دقائق)',
              icon: Compass,
              count: suiteOverview?.diagnostics[0]
                ? `${suiteOverview.diagnostics[0].overallScore}%`
                : null,
            },
            {
              id: 'sentence_lab' as const,
              label: 'مختبر الإعراب البصري',
              icon: Layers,
              count: suiteOverview
                ? `${suiteOverview.sentenceLab.roleSolvedCount}/${suiteOverview.sentenceLab.totalExercises}`
                : null,
            },
            {
              id: 'spaced_rep' as const,
              label: 'المراجعة المتباعدة',
              icon: CalendarClock,
              count: suiteOverview
                ? suiteOverview.spacedRepetition.dueNowCount > 0
                  ? `${suiteOverview.spacedRepetition.dueNowCount} مستحقة`
                  : `${suiteOverview.spacedRepetition.reviews.length}`
                : null,
            },
            {
              id: 'certificates' as const,
              label: 'الشهادات الموثّقة',
              icon: Award,
              count: suiteOverview ? `${suiteOverview.certificates.length}` : null,
            },
            {
              id: 'weekly_challenge' as const,
              label: 'سباق الإتقان الأسبوعي',
              icon: Trophy,
              count: null as string | null,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                {tab.count && (
                  <span
                    className={`text-[11px] font-medium tabular-nums ${
                      isActive ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    · {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
        >
          {error}
        </div>
      )}

      {activeTab === 'diagnostic' && suiteOverview ? (
        <DiagnosticPlacementPanel
          organizationId={activeOrgId}
          diagnostics={suiteOverview.diagnostics}
          onRefreshOverview={() => {
            void loadDashboard();
          }}
          onStartRecommendedSkill={(skillId, sessionType) => {
            void handleStartSession(skillId, sessionType);
          }}
        />
      ) : activeTab === 'sentence_lab' && suiteOverview ? (
        <InteractiveSentenceLab
          organizationId={activeOrgId}
          sentenceLab={suiteOverview.sentenceLab}
          onRefreshOverview={() => {
            void loadSuiteOverview();
          }}
        />
      ) : activeTab === 'spaced_rep' && suiteOverview ? (
        <SpacedRepetitionPanel
          organizationId={activeOrgId}
          spacedRepetition={suiteOverview.spacedRepetition}
          onRefreshOverview={() => {
            void loadSuiteOverview();
          }}
        />
      ) : activeTab === 'certificates' && suiteOverview ? (
        <MasteryCertificatesPanel
          organizationId={activeOrgId}
          certificates={suiteOverview.certificates}
          unitCertificates={suiteOverview.unitCertificates}
          onRefreshOverview={() => {
            void loadSuiteOverview();
          }}
        />
      ) : activeTab === 'weekly_challenge' ? (
        <WeeklyMasteryChallengePanel
          organizationId={activeOrgId}
          onNavigatePracticeTab={(tab) => setActiveTab(tab)}
        />
      ) : loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
      ) : dashboard ? (
        <>
          {/* Live Mastery KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>مهارات متقنة بتحقق مستقل</span>
                <Award className="w-4 h-4 text-[#15803D]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.verifiedCount}
                <span className="text-xs font-normal text-slate-400 mr-1">
                  / {dashboard.summary.totalPublishedSkills}
                </span>
              </div>
              <div className="text-xs text-emerald-700 mt-0.5">
                إثبات مستقل بلا تلميحات
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>مرشّحة لاختبار التحقق</span>
                <ShieldCheck className="w-4 h-4 text-[#0F5C5C]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.candidateCount}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                جاهزة لإثبات الإتقان رسميًا
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>إجمالي المحاولات والدقة</span>
                <Target className="w-4 h-4 text-[#0369A1]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.overallAccuracy}%
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                من {dashboard.summary.totalAttempts} إجابة مسجلة
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>خطط التأسيس والعلاج</span>
                <Compass className="w-4 h-4 text-[#B45309]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.activeRemediationCount}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {dashboard.summary.activeRemediationCount > 0
                  ? 'توجيه تأسيسي نشط لدعمك'
                  : 'لا توجد فجوات متكررة حاليًا'}
              </div>
            </div>
          </section>

          {/* Interactive Skill Units & Micro-Skills (e.g., وحدة الفاعل ف-1 إلى ف-8) */}
          <SkillUnitsSection
            key={unitsRefreshKey}
            onLaunchMicroSkill={(skillId, sessionType) => {
              void handleStartSession(skillId, sessionType);
            }}
          />

          {/* Hero: Recommended Next Adaptive Action */}
          {dashboard.recommendedAction && (
            <section
              className={`rounded-2xl border p-6 flex flex-col md:flex-row md:items-center justify-between gap-5 ${
                dashboard.recommendedAction.sessionType === 'verification'
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : dashboard.recommendedAction.sessionType === 'remediation'
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-white border-slate-200'
              }`}
            >
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
                  <Sparkles className="w-4 h-4" />
                  <span>
                    التدريب الأنسب لك الآن ·{' '}
                    {SESSION_TYPE_LABELS[dashboard.recommendedAction.sessionType].labelAr}
                  </span>
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  <span className="font-mono text-[#0F5C5C] ml-2">
                    {dashboard.recommendedAction.skillCode}
                  </span>
                  {dashboard.recommendedAction.skillTitle}
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {dashboard.recommendedAction.reasonAr}
                </p>
              </div>

              <button
                type="button"
                disabled={startingSkillId !== null}
                onClick={() =>
                  void handleStartSession(
                    dashboard.recommendedAction!.skillId,
                    dashboard.recommendedAction!.sessionType
                  )
                }
                className={`inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                  dashboard.recommendedAction.sessionType === 'verification'
                    ? 'bg-[#15803D] hover:bg-emerald-800'
                    : dashboard.recommendedAction.sessionType === 'remediation'
                    ? 'bg-[#B45309] hover:bg-amber-800'
                    : 'bg-[#0F5C5C] hover:bg-[#0B4747]'
                }`}
              >
                <Play className="w-4 h-4" />
                <span>
                  {startingSkillId === dashboard.recommendedAction.skillId
                    ? 'جاري تجهيز الجلسة...'
                    : dashboard.recommendedAction.sessionType === 'verification'
                    ? 'ابدأ اختبار التحقق المستقل'
                    : dashboard.recommendedAction.sessionType === 'remediation'
                    ? 'ابدأ الجلسة العلاجية'
                    : 'ابدأ التدريب التكيفي الآن'}
                </span>
              </button>
            </section>
          )}

          {/* Active Remediation Plans (Encouraging, Non-Punitive Warm Amber) */}
          {dashboard.remediationPlans.length > 0 && (
            <section className="bg-white border border-amber-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  خطط التأسيس والدعم العلاجي النشطة ({dashboard.remediationPlans.length})
                </h2>
                <span className="text-xs text-amber-800">
                  تم رصدها تلقائيًا من تشخيص أنماط الأخطاء
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {dashboard.remediationPlans.map((plan) => (
                  <div
                    key={plan.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-900">
                        <span className="font-mono text-[#0F5C5C] ml-1.5">{plan.skillCode}</span>
                        {plan.skillTitle}
                      </div>
                      <div className="text-slate-600">
                        نمط الخطأ المشخّص:{' '}
                        <strong className="text-[#B45309]">
                          {ERROR_TYPE_LABELS[plan.triggerErrorType as ErrorType] ??
                            plan.triggerErrorType}
                        </strong>
                        {plan.prerequisiteSkillCode && (
                          <span>
                            {' '}
                            · المهارة السابقة المقترحة: {plan.prerequisiteSkillCode} (
                            {plan.prerequisiteSkillTitle})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {plan.prerequisiteSkillId && (
                        <button
                          type="button"
                          disabled={startingSkillId !== null}
                          onClick={() =>
                            void handleStartSession(plan.prerequisiteSkillId!, 'remediation')
                          }
                          className="px-3 py-1.5 font-medium text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg cursor-pointer"
                        >
                          تأسيس المهارة السابقة
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={startingSkillId !== null}
                        onClick={() => void handleStartSession(plan.skillId, 'remediation')}
                        className="px-3 py-1.5 font-medium text-white bg-[#B45309] hover:bg-amber-800 rounded-lg cursor-pointer"
                      >
                        بدء جلسة علاجية
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Classroom Skill Assignments from Teacher */}
          {dashboard.studentAssignments && dashboard.studentAssignments.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#0F5C5C]" />
                  <span>واجباتك المهارية من المعلم ({dashboard.studentAssignments.length})</span>
                </h2>
                <span className="text-xs text-slate-500">
                  يُحتسب التقدّم تلقائيًا عند التدريب على المهارة
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {dashboard.studentAssignments.map((a) => {
                  const subMeta = SUBMISSION_STATUS_LABELS[a.submissionStatus];
                  const isDone =
                    a.submissionStatus === 'submitted' || a.submissionStatus === 'reviewed';
                  const subTone = isDone
                    ? 'text-[#15803D]'
                    : a.isOverdue
                    ? 'text-[#B45309]'
                    : 'text-[#0369A1]';

                  return (
                    <div
                      key={a.assignmentId}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-slate-500">
                          <span className="font-mono font-semibold text-[#0F5C5C]">
                            {a.skillCode}
                          </span>
                          <span>·</span>
                          <span>{a.classroomName}</span>
                          <span>·</span>
                          <span>المعلم: {a.teacherName}</span>
                          <span>·</span>
                          <span className={`font-semibold ${subTone}`}>
                            {a.isOverdue ? 'متأخر عن الموعد' : subMeta.labelAr}
                          </span>
                        </div>
                        <div className="font-semibold text-sm text-slate-900">{a.title}</div>
                        <div className="text-slate-600 tabular-nums">
                          المهارة: {a.skillTitle} · الهدف: <strong>{a.targetMasteryScore}%</strong>
                          {a.achievedScore !== null && ` · درجتك الحالية: ${a.achievedScore}%`}
                          {a.dueAt &&
                            ` · الاستحقاق: ${new Date(a.dueAt).toLocaleDateString('ar-SA')}`}
                        </div>
                        {a.instructions && (
                          <p className="text-slate-500 leading-relaxed">{a.instructions}</p>
                        )}
                      </div>

                      <div className="shrink-0">
                        {a.assignmentStatus === 'active' && (
                          <button
                            type="button"
                            disabled={startingSkillId !== null}
                            onClick={() => void handleStartSession(a.skillId, 'practice')}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                              isDone
                                ? 'text-slate-700 bg-white border border-slate-300 hover:bg-slate-50'
                                : 'text-white bg-[#0F5C5C] hover:bg-[#0B4747]'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{isDone ? 'مراجعة المهارة' : 'ابدأ واجب المهارة'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Domain & Mastery Status Filters */}
          <section className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 p-1 bg-white border border-slate-200 rounded-xl overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setSubjectFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                  subjectFilter === 'all'
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                جميع المجالات
              </button>
              {subjects.map((sub) => (
                <button
                  key={sub.code}
                  type="button"
                  onClick={() => setSubjectFilter(sub.code)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                    subjectFilter === sub.code
                      ? 'bg-[#0F5C5C] text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {sub.nameAr}
                </button>
              ))}
            </div>

            <select
              aria-label="تصفية حسب حالة الإتقان"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">كل حالات الإتقان</option>
              <option value="verified">متقنة بتحقق مستقل</option>
              <option value="candidate">مرشّحة للتحقق</option>
              <option value="in_progress">قيد التعلم</option>
              <option value="foundation_needed">تحتاج تأسيسًا</option>
              <option value="unverified">جديدة</option>
            </select>
          </section>

          {/* Skills Mastery Grid */}
          <section className="grid md:grid-cols-2 gap-4">
            {filteredSkills.map((sk) => {
              const stInfo = MASTERY_STATUS_LABELS[sk.verificationStatus];
              const toneColor =
                stInfo.tone === 'emerald'
                  ? 'text-[#15803D]'
                  : stInfo.tone === 'teal'
                  ? 'text-[#0F5C5C]'
                  : stInfo.tone === 'azure'
                  ? 'text-[#0369A1]'
                  : stInfo.tone === 'amber'
                  ? 'text-[#B45309]'
                  : 'text-slate-500';

              const barColor =
                stInfo.tone === 'emerald'
                  ? 'bg-[#15803D]'
                  : stInfo.tone === 'teal'
                  ? 'bg-[#0F5C5C]'
                  : stInfo.tone === 'amber'
                  ? 'bg-[#B45309]'
                  : 'bg-[#0369A1]';

              const canStart = sk.publishedQuestionCount > 0;

              return (
                <div
                  key={sk.skillId}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-slate-500">
                        <span className="font-mono font-semibold text-[#0F5C5C] tabular-nums">
                          {sk.skillCode}
                        </span>
                        <span>·</span>
                        <span>{sk.subjectNameAr}</span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {sk.publishedQuestionCount} أسئلة
                        </span>
                      </div>
                      <span className={`font-semibold ${toneColor}`}>{stInfo.shortAr}</span>
                    </div>

                    <div>
                      <h3 className="font-display font-semibold text-base text-slate-900 leading-snug">
                        {sk.title}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                        {sk.description}
                      </p>
                    </div>

                    {/* Mastery Progress Bar */}
                    <div className="space-y-1 pt-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                        <span>
                          الإتقان: <strong className="text-slate-900">{sk.masteryScore}%</strong> ·
                          الثقة: <strong className="text-slate-900">{sk.confidenceLevel}%</strong>
                        </span>
                        <span>المحاولات: {sk.attemptsCount}</span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${barColor}`}
                          style={{ width: `${sk.masteryScore}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={!canStart || startingSkillId !== null}
                      onClick={() => void handleStartSession(sk.skillId, 'practice')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-40 rounded-lg cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>
                        {startingSkillId === sk.skillId
                          ? 'جاري البدء...'
                          : sk.attemptsCount > 0
                          ? 'متابعة التدريب التكيفي'
                          : 'بدء تدريب تكيفي'}
                      </span>
                    </button>

                    {canStart && (
                      <button
                        type="button"
                        disabled={startingSkillId !== null}
                        onClick={() => void handleStartSession(sk.skillId, 'verification')}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer disabled:opacity-40 ${
                          sk.verificationStatus === 'candidate'
                            ? 'text-white bg-[#15803D] border-[#15803D] hover:bg-emerald-800'
                            : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>اختبار التحقق المستقل</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>

          {/* Recent Practice Sessions History */}
          {dashboard.recentSessions.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  سجل جلسات التدريب والتحقق الأخيرة
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  آخر {dashboard.recentSessions.length} جلسات
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">المهارة</th>
                      <th className="px-4 py-2.5 font-medium">نوع الجلسة</th>
                      <th className="px-4 py-2.5 font-medium">النتيجة</th>
                      <th className="px-4 py-2.5 font-medium">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboard.recentSessions.map((sess) => (
                      <tr key={sess.id}>
                        <td className="px-5 py-3">
                          <span className="font-mono font-semibold text-[#0F5C5C] ml-1.5">
                            {sess.skillCode}
                          </span>
                          <span className="text-slate-900 font-medium">{sess.skillTitle}</span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {SESSION_TYPE_LABELS[sess.sessionType]?.labelAr ?? sess.sessionType}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-900">
                          {sess.averageScore}% ({sess.correctCount}/{sess.answeredCount})
                        </td>
                        <td className="px-4 py-3">
                          {sess.sessionType === 'verification' &&
                          sess.verificationPassed !== undefined ? (
                            <span
                              className={`font-semibold ${
                                sess.verificationPassed ? 'text-[#15803D]' : 'text-[#B45309]'
                              }`}
                            >
                              {sess.verificationPassed ? 'اجتياز التحقق' : 'لم يُجتز بعد'}
                            </span>
                          ) : (
                            <span className="text-slate-600">
                              {sess.status === 'completed' ? 'مكتملة' : 'نشطة'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
