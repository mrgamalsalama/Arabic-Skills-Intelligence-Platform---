import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Brain,
  Building2,
  Crown,
  Flame,
  RefreshCw,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { apiClient, type WeeklyChallengeApiClientDto } from '../../lib/apiClient.ts';
import type { WeeklyChallengeEntry } from '../../shared/growthAndExams.ts';

type ChallengeCategoryKey = 'most_improved' | 'top_mastery' | 'retention';

interface WeeklyMasteryChallengePanelProps {
  organizationId: number | null;
  onNavigatePracticeTab?: (tab: 'units' | 'spaced_rep' | 'sentence_lab') => void;
}

const CATEGORY_META: Array<{
  key: ChallengeCategoryKey;
  titleAr: string;
  subtitleAr: string;
  metricHeaderAr: string;
  icon: typeof TrendingUp;
}> = [
  {
    key: 'most_improved',
    titleAr: 'نجوم التطوّر',
    subtitleAr: 'أكبر تحسّن في الدقة وسدّ الفجوات مقارنة بالأسبوع الماضي',
    metricHeaderAr: 'نقاط التطوّر',
    icon: TrendingUp,
  },
  {
    key: 'top_mastery',
    titleAr: 'رواد الإتقان المتحقق',
    subtitleAr: 'المهارات المجتازة بتحقق مستقل + تمارين مختبر الإعراب البصري',
    metricHeaderAr: 'نقاط الإتقان',
    icon: Award,
  },
  {
    key: 'retention',
    titleAr: 'أبطال تثبيت الذاكرة',
    subtitleAr: 'المواظبة على مراجعات التكرار المتباعد وانتظام الأيام النشطة',
    metricHeaderAr: 'نقاط التثبيت',
    icon: Brain,
  },
];

export function WeeklyMasteryChallengePanel({
  organizationId,
  onNavigatePracticeTab,
}: WeeklyMasteryChallengePanelProps) {
  const [scope, setScope] = useState<'school' | 'classroom'>('school');
  const [activeCategory, setActiveCategory] = useState<ChallengeCategoryKey>('most_improved');
  const [data, setData] = useState<WeeklyChallengeApiClientDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadChallenge = useCallback(async () => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getWeeklyMasteryChallenge(organizationId, { scope });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل لوحة سباق الإتقان الأسبوعي.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, scope]);

  useEffect(() => {
    void loadChallenge();
  }, [loadChallenge]);

  if (!organizationId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        يرجى اختيار المدرسة أولًا لعرض سباق الإتقان الأسبوعي.
      </div>
    );
  }

  const activeList: WeeklyChallengeEntry[] = !data
    ? []
    : activeCategory === 'most_improved'
    ? data.challenge.mostImproved
    : activeCategory === 'top_mastery'
    ? data.challenge.topVerifiedMastery
    : data.challenge.retentionChampions;

  const activeCategoryMeta =
    CATEGORY_META.find((c) => c.key === activeCategory) ?? CATEGORY_META[0];
  const myStanding = data?.challenge.myStanding ?? null;
  const myStudentId = myStanding?.entry?.studentId ?? null;

  const getScoreForCategory = (entry: WeeklyChallengeEntry) => {
    if (activeCategory === 'most_improved') return entry.improvementScore;
    if (activeCategory === 'top_mastery') return entry.verifiedMasteryScore;
    return entry.retentionScore;
  };

  const getEvidenceForCategory = (entry: WeeklyChallengeEntry) => {
    if (activeCategory === 'most_improved') {
      return `تطوّر الدقة +${entry.accuracyDeltaPct}% · دقة الأسبوع ${entry.weeklyAccuracyPct}%`;
    }
    if (activeCategory === 'top_mastery') {
      return `${entry.thisWeekVerifiedSkills} مهارات متحققة · ${entry.thisWeekLabSolved} تمرين مختبر`;
    }
    return `${entry.thisWeekSpacedReviewsPassed} مراجعة متباعدة · ${entry.thisWeekActiveDays} أيام نشطة`;
  };

  const nextActionLabel =
    myStanding?.nextActionTarget === 'spaced_rep'
      ? 'ابدأ مراجعة متباعدة الآن'
      : myStanding?.nextActionTarget === 'sentence_lab'
      ? 'افتح مختبر الإعراب البصري'
      : 'تابع الوحدات والتدريب';

  return (
    <div className="space-y-6">
      {/* Header & Scope Toggle */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
            <Trophy className="w-4 h-4 text-[#C89B3C]" />
            <span>
              سباق الإتقان الأسبوعي العادل · {data?.weekLabelAr ?? 'آخر ٧ أيام'}
            </span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 mt-0.5">
            {scope === 'classroom' && data?.classroomName
              ? `لوحة شرف الفصل: ${data.classroomName}`
              : `لوحة شرف المدرسة: ${data?.organizationName ?? ''}`}
          </h2>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
            ثلاث فئات متوازنة تحتفي بتطوّر كل طالب ومواظبته وإتقانه الحقيقي، بحيث يملك المبتدئ
            المجتهد والمتقن المتقدم فرصًا عادلة للتصدّر كل أسبوع.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="نطاق التنافس"
            className="inline-flex items-center p-1 bg-slate-50 border border-slate-200 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setScope('school')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                scope === 'school'
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>على مستوى المدرسة</span>
            </button>
            <button
              type="button"
              onClick={() => setScope('classroom')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                scope === 'classroom'
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>فصلي الدراسي</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadChallenge()}
            disabled={loading}
            className="p-2 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg cursor-pointer disabled:opacity-50"
            aria-label="تحديث الترتيب"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs"
        >
          {error}
        </div>
      )}

      {/* Personal Standing & Next Step Card (shown for student accounts) */}
      {myStanding?.entry && (
        <section className="bg-white border border-teal-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C5C]">
                <Flame className="w-4 h-4 text-[#C89B3C]" />
                <span>موقفك الشخصي هذا الأسبوع · {myStanding.entry.badgeTitleAr}</span>
              </div>
              <h3 className="font-display text-base font-bold text-slate-900 mt-1">
                {myStanding.entry.displayName} — إجمالي {myStanding.entry.totalPoints} نقطة أسبوعية
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {myStanding.nextStepHintAr}
              </p>
            </div>

            {onNavigatePracticeTab && (
              <button
                type="button"
                onClick={() => onNavigatePracticeTab(myStanding.nextActionTarget)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg whitespace-nowrap shrink-0 cursor-pointer self-start md:self-center"
              >
                <span>{nextActionLabel}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100 tabular-nums">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-500">ترتيبك في التطوّر</div>
              <div className="font-display text-lg font-bold text-slate-900 mt-0.5">
                #{myStanding.improvementRank ?? '—'}
                <span className="text-xs font-normal text-slate-500 mr-1.5">
                  ({myStanding.entry.improvementScore} نقطة)
                </span>
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-500">ترتيبك في الإتقان</div>
              <div className="font-display text-lg font-bold text-slate-900 mt-0.5">
                #{myStanding.masteryRank ?? '—'}
                <span className="text-xs font-normal text-slate-500 mr-1.5">
                  ({myStanding.entry.verifiedMasteryScore} نقطة)
                </span>
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-500">ترتيبك في تثبيت الذاكرة</div>
              <div className="font-display text-lg font-bold text-slate-900 mt-0.5">
                #{myStanding.retentionRank ?? '—'}
                <span className="text-xs font-normal text-slate-500 mr-1.5">
                  ({myStanding.entry.retentionScore} نقطة)
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3 Balanced Category Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {CATEGORY_META.map((cat) => {
          const Icon = cat.icon;
          const isSelected = activeCategory === cat.key;
          const leader =
            !data
              ? null
              : cat.key === 'most_improved'
              ? data.challenge.mostImproved[0]
              : cat.key === 'top_mastery'
              ? data.challenge.topVerifiedMastery[0]
              : data.challenge.retentionChampions[0];

          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => setActiveCategory(cat.key)}
              className={`text-right p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                isSelected
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-bold">{cat.titleAr}</span>
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isSelected ? 'text-[#E7C675]' : 'text-[#0F5C5C]'
                  }`}
                />
              </div>
              <p
                className={`text-[11px] leading-relaxed ${
                  isSelected ? 'text-teal-100' : 'text-slate-500'
                }`}
              >
                {cat.subtitleAr}
              </p>
              {leader && (
                <div
                  className={`pt-2 border-t text-[11px] flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'border-teal-700 text-teal-50'
                      : 'border-slate-100 text-slate-600'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 truncate">
                    <Crown className="w-3 h-3 text-[#C89B3C] shrink-0" />
                    <span className="truncate font-semibold">{leader.displayName}</span>
                  </span>
                  <span className="tabular-nums shrink-0 font-bold">
                    {cat.key === 'most_improved'
                      ? leader.improvementScore
                      : cat.key === 'top_mastery'
                      ? leader.verifiedMasteryScore
                      : leader.retentionScore}{' '}
                    ن
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Category Leaderboard Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              {activeCategoryMeta.titleAr}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{activeCategoryMeta.subtitleAr}</p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            إجمالي المشاركين: {data?.challenge.allEntriesCount ?? 0} طالبًا
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-50 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : activeList.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            لم تُسجّل نقاط في هذا النطاق بعد — ابدأ أول تدريب هذا الأسبوع لتتصدّر القائمة!
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {activeList.map((entry, idx) => {
              const rank = idx + 1;
              const isMe = myStudentId === entry.studentId;
              const score = getScoreForCategory(entry);

              return (
                <div
                  key={entry.studentId}
                  className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isMe ? 'bg-teal-50/60' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center font-display text-xs font-bold tabular-nums shrink-0 ${
                        rank === 1
                          ? 'bg-[#C89B3C] text-white'
                          : rank === 2
                          ? 'bg-slate-700 text-white'
                          : rank === 3
                          ? 'bg-[#0F5C5C] text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {rank}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <span className="truncate">{entry.displayName}</span>
                        {isMe && (
                          <span className="text-[11px] font-bold text-[#0F5C5C]">(أنت)</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        الصف {entry.gradeLevel}
                        {entry.classroomName ? ` · ${entry.classroomName}` : ''} ·{' '}
                        {entry.badgeTitleAr}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 text-xs">
                    <span className="text-slate-600 tabular-nums">
                      {getEvidenceForCategory(entry)}
                    </span>
                    <div className="text-left shrink-0 tabular-nums">
                      <div className="font-display text-base font-bold text-[#0F5C5C]">
                        {score}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {activeCategoryMeta.metricHeaderAr}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
