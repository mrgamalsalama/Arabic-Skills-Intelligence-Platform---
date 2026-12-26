import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Compass,
  FilePenLine,
  GitBranch,
  GitFork,
  Headphones,
  Layers,
  Mic,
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
import { ListeningDictationStudio } from '../labs/ListeningDictationStudio.tsx';
import { AdaptiveDiagnosticPanel } from '../labs/AdaptiveDiagnosticPanel.tsx';
import { ArabicWritingStudio } from '../labs/ArabicWritingStudio.tsx';
import { InteractiveReadingLab } from '../labs/InteractiveReadingLab.tsx';
import { ArabicMorphologyLab } from '../labs/ArabicMorphologyLab.tsx';
import { OralReadingFluencyLab } from '../labs/OralReadingFluencyLab.tsx';

type PracticeMainTab = 'units' | 'sentence_lab' | 'review_diag' | 'achievements';

interface PracticeHubViewProps {
  initialSkillId?: number;
}

export function PracticeHubView({ initialSkillId }: PracticeHubViewProps) {
  const { activeOrgId, subjects } = useAuth();

  const [dashboard, setDashboard] = useState<PracticeDashboardDto | null>(null);
  const [suiteOverview, setSuiteOverview] = useState<MasterySuiteOverviewDto | null>(null);
  const [activeTab, setActiveTab] = useState<PracticeMainTab>('units');
  const [arabicLabSubTab, setArabicLabSubTab] = useState<
    | 'audio_dictation'
    | 'writing_studio'
    | 'reading_lab'
    | 'oral_fluency'
    | 'morphology_lab'
    | 'sentence'
  >('audio_dictation');
  const [reviewSubTab, setReviewSubTab] = useState<
    'adaptive_diag' | 'spaced_rep' | 'diagnostic'
  >('adaptive_diag');
  const [achievementSubTab, setAchievementSubTab] = useState<'weekly_challenge' | 'certificates'>(
    'weekly_challenge'
  );
  const [showAllSkillsCatalog, setShowAllSkillsCatalog] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingSkillId, setStartingSkillId] = useState<number | null>(null);
  const [unitsRefreshKey, setUnitsRefreshKey] = useState(0);

  // Filters inside expandable full skills catalog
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
      if (overview.spacedRepetition.dueNowCount > 0) {
        setReviewSubTab('spaced_rep');
      }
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
    async (skillId: number, sessionType: SessionType, remediationPlanId?: number | null) => {
      setStartingSkillId(skillId);
      setError(null);
      try {
        const res = await apiClient.startPracticeSession({
          organizationId: activeOrgId,
          skillId,
          sessionType,
          remediationPlanId: remediationPlanId ?? undefined,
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

  // Determine the single clearest #1 mission for the student right now
  const urgentAssignment =
    (dashboard?.studentAssignments ?? []).find(
      (a) =>
        a.assignmentStatus === 'active' &&
        a.submissionStatus !== 'submitted' &&
        a.submissionStatus !== 'reviewed'
    ) ?? null;

  const dueSpacedCount = suiteOverview?.spacedRepetition.dueNowCount ?? 0;

  return (
    <div className="space-y-6">
      {/* Clean, Calm Page Header + 4 Primary Tabs */}
      <div className="pb-5 border-b border-slate-200 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#0F5C5C] mb-1">
              مساحة التعلّم والتدريب الذكي · اللغة العربية
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              رحلتك في إتقان اللغة العربية
            </h1>
          </div>

          {dashboard && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
              <span>
                مهارات متقنة:{' '}
                <strong className="text-[#15803D]">{dashboard.summary.verifiedCount}</strong> /{' '}
                {dashboard.summary.totalPublishedSkills}
              </span>
              <span className="text-slate-300">·</span>
              <span>
                الدقة: <strong className="text-slate-900">{dashboard.summary.overallAccuracy}%</strong>
              </span>
              {dueSpacedCount > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setReviewSubTab('spaced_rep');
                      setActiveTab('review_diag');
                    }}
                    className="font-semibold text-[#B45309] hover:underline cursor-pointer"
                  >
                    {dueSpacedCount} مراجعة مستحقة اليوم
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* 4 Calm, Scannable Primary Tabs */}
        <nav
          aria-label="أقسام مساحة الطالب"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-1"
        >
          {[
            {
              id: 'units' as const,
              label: 'مساري والوحدات',
              icon: BookOpen,
              meta: dashboard ? `${dashboard.summary.verifiedCount} متقنة` : null,
            },
            {
              id: 'sentence_lab' as const,
              label: 'المختبرات العربية',
              icon: Layers,
              meta: '٥ مختبرات تفاعلية',
            },
            {
              id: 'review_diag' as const,
              label: 'التشخيص والمراجعة',
              icon: CalendarClock,
              meta:
                dueSpacedCount > 0
                  ? `${dueSpacedCount} مستحقة`
                  : suiteOverview?.diagnostics[0]
                  ? `التشخيص ${suiteOverview.diagnostics[0].overallScore}%`
                  : '٥ دقائق',
            },
            {
              id: 'achievements' as const,
              label: 'إنجازاتي وسباق الأسبوع',
              icon: Trophy,
              meta: suiteOverview ? `${suiteOverview.certificates.length} شهادة` : null,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </span>
                {tab.meta && (
                  <span
                    className={`text-[11px] font-medium tabular-nums shrink-0 ${
                      isActive ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {tab.meta}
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

      {/* TAB 2: UNIFIED ARABIC LABS HUB (4 LIVE LABS + STAGE 3 ROADMAP) */}
      {activeTab === 'sentence_lab' ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
              <button
                type="button"
                onClick={() => setArabicLabSubTab('audio_dictation')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  arabicLabSubTab === 'audio_dictation'
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>الاستماع والإملاء الصوتي</span>
              </button>
              <button
                type="button"
                onClick={() => setArabicLabSubTab('writing_studio')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  arabicLabSubTab === 'writing_studio'
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <FilePenLine className="w-3.5 h-3.5" />
                <span>ورشة الكتابة والتعبير</span>
              </button>
              <button
                type="button"
                onClick={() => setArabicLabSubTab('reading_lab')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  arabicLabSubTab === 'reading_lab'
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>قارئ الفهم القرائي</span>
              </button>
              <button
                type="button"
                onClick={() => setArabicLabSubTab('oral_fluency')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  arabicLabSubTab === 'oral_fluency'
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>الطلاقة القرائية الشفوية (WCPM)</span>
              </button>
              <button
                type="button"
                onClick={() => setArabicLabSubTab('morphology_lab')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  arabicLabSubTab === 'morphology_lab'
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <GitFork className="w-3.5 h-3.5" />
                <span>الجذور والميزان الصرفي</span>
              </button>
              <button
                type="button"
                onClick={() => setArabicLabSubTab('sentence')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  arabicLabSubTab === 'sentence'
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  مختبر الجملة والإعراب
                  {suiteOverview
                    ? ` (${suiteOverview.sentenceLab.roleSolvedCount}/${suiteOverview.sentenceLab.totalExercises})`
                    : ''}
                </span>
              </button>
            </div>
          </div>

          {arabicLabSubTab === 'audio_dictation' ? (
            <ListeningDictationStudio
              organizationId={activeOrgId}
              onLaunchSkillPractice={(skillId, sessionType) => {
                void handleStartSession(skillId, sessionType);
              }}
            />
          ) : arabicLabSubTab === 'writing_studio' ? (
            <ArabicWritingStudio organizationId={activeOrgId} />
          ) : arabicLabSubTab === 'reading_lab' ? (
            <InteractiveReadingLab
              organizationId={activeOrgId}
              onLaunchSkillPractice={(skillId, sessionType) => {
                void handleStartSession(skillId, sessionType);
              }}
            />
          ) : arabicLabSubTab === 'oral_fluency' ? (
            <OralReadingFluencyLab organizationId={activeOrgId} />
          ) : arabicLabSubTab === 'morphology_lab' ? (
            <ArabicMorphologyLab
              organizationId={activeOrgId}
              onLaunchSkillPractice={(skillId, sessionType) => {
                void handleStartSession(skillId, sessionType);
              }}
            />
          ) : suiteOverview ? (
            <InteractiveSentenceLab
              organizationId={activeOrgId}
              sentenceLab={suiteOverview.sentenceLab}
              onRefreshOverview={() => {
                void loadSuiteOverview();
              }}
            />
          ) : (
            <div className="h-48 bg-white border border-slate-200 rounded-2xl animate-pulse" />
          )}
        </div>
      ) : /* TAB 3: ADAPTIVE DIAGNOSTIC, QUICK PLACEMENT & SPACED REPETITION */
      activeTab === 'review_diag' ? (
        <div className="space-y-5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => setReviewSubTab('adaptive_diag')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                reviewSubTab === 'adaptive_diag'
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>التشخيص التكيفي الجذري</span>
            </button>
            <button
              type="button"
              onClick={() => setReviewSubTab('spaced_rep')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                reviewSubTab === 'spaced_rep'
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>
                المراجعة المتباعدة
                {dueSpacedCount > 0 ? ` (${dueSpacedCount} مستحقة)` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setReviewSubTab('diagnostic')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                reviewSubTab === 'diagnostic'
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>التشخيص السريع (٥ دقائق)</span>
            </button>
          </div>

          {reviewSubTab === 'adaptive_diag' ? (
            <AdaptiveDiagnosticPanel
              organizationId={activeOrgId}
              subjects={subjects}
              onRefreshOverview={() => {
                void loadDashboard();
              }}
              onStartRecommendedSkill={(skillId, sessionType) => {
                void handleStartSession(skillId, sessionType);
              }}
            />
          ) : reviewSubTab === 'spaced_rep' && suiteOverview ? (
            <SpacedRepetitionPanel
              organizationId={activeOrgId}
              spacedRepetition={suiteOverview.spacedRepetition}
              onRefreshOverview={() => {
                void loadSuiteOverview();
              }}
            />
          ) : suiteOverview ? (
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
          ) : (
            <div className="h-48 bg-white border border-slate-200 rounded-2xl animate-pulse" />
          )}
        </div>
      ) : /* TAB 4: ACHIEVEMENTS & WEEKLY CHALLENGE (Unified with clean 2-option toggle) */
      activeTab === 'achievements' ? (
        <div className="space-y-5">
          <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => setAchievementSubTab('weekly_challenge')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                achievementSubTab === 'weekly_challenge'
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>سباق الإتقان الأسبوعي</span>
            </button>
            <button
              type="button"
              onClick={() => setAchievementSubTab('certificates')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                achievementSubTab === 'certificates'
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>الشهادات الموثّقة ({suiteOverview?.certificates.length ?? 0})</span>
            </button>
          </div>

          {achievementSubTab === 'weekly_challenge' ? (
            <WeeklyMasteryChallengePanel
              organizationId={activeOrgId}
              onNavigatePracticeTab={(target) => {
                if (target === 'spaced_rep') {
                  setReviewSubTab('spaced_rep');
                  setActiveTab('review_diag');
                } else {
                  setActiveTab(target);
                }
              }}
            />
          ) : suiteOverview ? (
            <MasteryCertificatesPanel
              organizationId={activeOrgId}
              certificates={suiteOverview.certificates}
              unitCertificates={suiteOverview.unitCertificates}
              onRefreshOverview={() => {
                void loadSuiteOverview();
              }}
            />
          ) : null}
        </div>
      ) : loading ? (
        <div className="space-y-4">
          <div className="h-32 bg-white border border-slate-200 rounded-2xl p-6 animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-24 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
              />
            ))}
          </div>
        </div>
      ) : dashboard ? (
        <>
          {/* 1. TODAY'S #1 MISSION HERO (Unmistakable single primary focus at the top) */}
          {urgentAssignment ? (
            <section className="rounded-2xl border border-teal-200 bg-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
                  <ClipboardList className="w-4 h-4" />
                  <span>
                    مهمّتك الأولى اليوم · واجب من المعلم {urgentAssignment.teacherName}
                  </span>
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  {urgentAssignment.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed tabular-nums">
                  المهارة: {urgentAssignment.skillTitle} · هدف الإتقان:{' '}
                  <strong>{urgentAssignment.targetMasteryScore}%</strong>
                  {urgentAssignment.dueAt
                    ? ` · الاستحقاق: ${new Date(urgentAssignment.dueAt).toLocaleDateString('ar-SA')}`
                    : ''}
                </p>
              </div>

              <button
                type="button"
                disabled={startingSkillId !== null}
                onClick={() => void handleStartSession(urgentAssignment.skillId, 'practice')}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-4 h-4" />
                <span>
                  {startingSkillId === urgentAssignment.skillId
                    ? 'جاري التجهيز...'
                    : 'ابدأ الواجب الآن'}
                </span>
              </button>
            </section>
          ) : dueSpacedCount > 0 ? (
            <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#B45309]">
                  <CalendarClock className="w-4 h-4" />
                  <span>مهمّتك الأولى اليوم · تثبيت الذاكرة طويلة المدى</span>
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  لديك {dueSpacedCount} مراجعة متباعدة مستحقة اليوم
                </h2>
                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                  مراجعة سريعة لثلاث دقائق تحافظ على رسوخ القواعد التي أتقنتها وتمنحك نقاطًا فورية
                  في سباق الإتقان الأسبوعي.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setReviewSubTab('spaced_rep');
                  setActiveTab('review_diag');
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#B45309] hover:bg-amber-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>ابدأ المراجعة الآن</span>
              </button>
            </section>
          ) : dashboard.recommendedAction ? (
            <section
              className={`rounded-2xl border p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                dashboard.recommendedAction.sessionType === 'verification'
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : dashboard.recommendedAction.sessionType === 'remediation'
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-white border-teal-200'
              }`}
            >
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
                  <Sparkles className="w-4 h-4" />
                  <span>
                    مهمّتك الأنسب الآن ·{' '}
                    {SESSION_TYPE_LABELS[dashboard.recommendedAction.sessionType].labelAr}
                  </span>
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  {dashboard.recommendedAction.skillTitle}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {dashboard.recommendedAction.reasonAr}
                </p>
              </div>

              <button
                type="button"
                disabled={startingSkillId !== null}
                onClick={() =>
                  void handleStartSession(
                    dashboard.recommendedAction!.skillId,
                    dashboard.recommendedAction!.sessionType,
                    dashboard.recommendedAction!.remediationPlanId ?? undefined
                  )
                }
                className={`inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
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
                    ? 'جاري التجهيز...'
                    : dashboard.recommendedAction.sessionType === 'verification'
                    ? 'ابدأ اختبار التحقق'
                    : dashboard.recommendedAction.sessionType === 'remediation'
                    ? 'ابدأ الجلسة العلاجية'
                    : 'ابدأ التدريب الآن'}
                </span>
              </button>
            </section>
          ) : null}

          {/* 2. COMPACT TEACHER ASSIGNMENTS & ACTIVE REMEDIATION (Only when present) */}
          {((dashboard.studentAssignments && dashboard.studentAssignments.length > 0) ||
            dashboard.remediationPlans.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {dashboard.studentAssignments && dashboard.studentAssignments.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-[#0F5C5C]" />
                      <span>واجبات المعلم ({dashboard.studentAssignments.length})</span>
                    </h2>
                    <span className="text-[11px] text-slate-500">تتزامن تلقائيًا</span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {dashboard.studentAssignments.slice(0, 4).map((a) => {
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
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">{a.title}</div>
                            <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                              {a.skillTitle} ·{' '}
                              <span className={`font-semibold ${subTone}`}>
                                {a.isOverdue ? 'متأخر' : subMeta.labelAr}
                              </span>
                              {a.achievedScore !== null ? ` · ${a.achievedScore}%` : ''}
                            </div>
                          </div>

                          {a.assignmentStatus === 'active' && (
                            <button
                              type="button"
                              disabled={startingSkillId !== null}
                              onClick={() => void handleStartSession(a.skillId, 'practice')}
                              className={`px-3 py-1.5 text-[11px] font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                                isDone
                                  ? 'text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100'
                                  : 'text-white bg-[#0F5C5C] hover:bg-[#0B4747]'
                              }`}
                            >
                              {isDone ? 'مراجعة' : 'ابدأ'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {dashboard.remediationPlans.length > 0 && (
                <section className="bg-white border border-amber-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Compass className="w-4 h-4 text-[#B45309]" />
                      <span>خطط الدعم والتأسيس ({dashboard.remediationPlans.length})</span>
                    </h2>
                    <span className="text-[11px] text-amber-800">لرفع الإتقان بهدوء</span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {dashboard.remediationPlans.slice(0, 4).map((plan) => (
                      <div
                        key={plan.id}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {plan.skillTitle}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                            التركيز:{' '}
                            <strong className="text-[#B45309]">
                              {ERROR_TYPE_LABELS[plan.triggerErrorType as ErrorType] ??
                                plan.triggerErrorType}
                            </strong>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={startingSkillId !== null}
                          onClick={() => void handleStartSession(plan.skillId, 'remediation', plan.id)}
                          className="px-3 py-1.5 text-[11px] font-semibold text-white bg-[#B45309] hover:bg-amber-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          جلسة علاجية
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* 3. CORE CURRICULUM: INTERACTIVE 27-UNIT LADDER */}
          <SkillUnitsSection
            key={unitsRefreshKey}
            totalPublishedSkills={dashboard.summary.totalPublishedSkills}
            onLaunchMicroSkill={(skillId, sessionType) => {
              void handleStartSession(skillId, sessionType);
            }}
          />

          {/* 4. COLLAPSIBLE FULL SKILLS INDEX & SESSION HISTORY (Keeps screen calm & uncluttered) */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAllSkillsCatalog((prev) => !prev)}
              aria-expanded={showAllSkillsCatalog}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-right hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                  الفهرس التفصيلي لجميع المهارات وسجل الجلسات
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {dashboard.skills.length} مهارة متاحة للتصفية المباشرة ·{' '}
                  {dashboard.recentSessions.length} جلسات أخيرة ·{' '}
                  {dashboard.summary.candidateCount} جاهزة للتحقق
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C5C] shrink-0">
                <span>{showAllSkillsCatalog ? 'إخفاء الفهرس' : 'استعراض الفهرس'}</span>
                {showAllSkillsCatalog ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </span>
            </button>

            {showAllSkillsCatalog && (
              <div className="p-5 border-t border-slate-200 space-y-6 bg-[#F8FAFC]/50">
                {/* Domain & Mastery Status Filters */}
                <div className="flex flex-wrap items-center justify-between gap-3">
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
                </div>

                {/* Skills Mastery Grid */}
                <div className="grid md:grid-cols-2 gap-4">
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
                        className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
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

                          <h3 className="font-display font-semibold text-sm text-slate-900 leading-snug">
                            {sk.title}
                          </h3>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                              <span>
                                الإتقان:{' '}
                                <strong className="text-slate-900">{sk.masteryScore}%</strong>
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

                        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={!canStart || startingSkillId !== null}
                            onClick={() => void handleStartSession(sk.skillId, 'practice')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-40 rounded-lg cursor-pointer"
                          >
                            <Target className="w-3.5 h-3.5" />
                            <span>
                              {startingSkillId === sk.skillId
                                ? 'جاري البدء...'
                                : sk.attemptsCount > 0
                                ? 'متابعة التدريب'
                                : 'بدء التدريب'}
                            </span>
                          </button>

                          {canStart && (
                            <button
                              type="button"
                              disabled={startingSkillId !== null}
                              onClick={() => void handleStartSession(sk.skillId, 'verification')}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer disabled:opacity-40 ${
                                sk.verificationStatus === 'candidate'
                                  ? 'text-white bg-[#15803D] border-[#15803D] hover:bg-emerald-800'
                                  : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>اختبار التحقق</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Recent Practice Sessions History */}
                {dashboard.recentSessions.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="font-display text-sm font-semibold text-slate-900">
                        سجل جلسات التدريب والتحقق الأخيرة
                      </h3>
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
                              <td className="px-5 py-2.5">
                                <span className="font-mono font-semibold text-[#0F5C5C] ml-1.5">
                                  {sess.skillCode}
                                </span>
                                <span className="text-slate-900 font-medium">
                                  {sess.skillTitle}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-slate-600">
                                {SESSION_TYPE_LABELS[sess.sessionType]?.labelAr ?? sess.sessionType}
                              </td>
                              <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900">
                                {sess.averageScore}% ({sess.correctCount}/{sess.answeredCount})
                              </td>
                              <td className="px-4 py-2.5">
                                {sess.sessionType === 'verification' &&
                                sess.verificationPassed !== undefined ? (
                                  <span
                                    className={`font-semibold ${
                                      sess.verificationPassed
                                        ? 'text-[#15803D]'
                                        : 'text-[#B45309]'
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
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
