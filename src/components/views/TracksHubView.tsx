import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  Compass,
  GitBranch,
  Layers,
  Play,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import { COGNITIVE_LEVEL_LABELS, type CognitiveLevel, type TrackType } from '../../shared/skills.ts';
import type { TrackRoadmapItemDto, TrackSkillNodeDto, TracksWorkspaceDto } from '../../shared/types.ts';
import { SkillUnitsSection } from '../units/SkillUnitsSection.tsx';

interface TracksHubViewProps {
  initialTrack?: TrackType;
  onStartSkillPractice?: (skillId: number) => void;
  onOpenSkillsMap?: (subjectCode?: string) => void;
  onOpenUnitQuestions?: (unitId: number) => void;
}

const VERIFICATION_LABEL_AR: Record<TrackSkillNodeDto['verificationStatus'], string> = {
  verified: 'إتقان متحقق',
  candidate: 'جاهز للتحقق المستقل',
  in_progress: 'قيد التدريب',
  foundation_needed: 'يحتاج تأسيسًا',
  unverified: 'لم يبدأ بعد',
};

const VERIFICATION_COLOR: Record<TrackSkillNodeDto['verificationStatus'], string> = {
  verified: 'text-[#15803D] font-semibold',
  candidate: 'text-[#0369A1] font-semibold',
  in_progress: 'text-slate-700',
  foundation_needed: 'text-[#B45309] font-semibold',
  unverified: 'text-slate-500',
};

export function TracksHubView({
  initialTrack,
  onStartSkillPractice,
  onOpenSkillsMap,
  onOpenUnitQuestions,
}: TracksHubViewProps) {
  const { activeOrgId, activeOrgName } = useAuth();
  const [workspace, setWorkspace] = useState<TracksWorkspaceDto | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<TrackType>(initialTrack ?? 'graded_grammar');
  const [loading, setLoading] = useState(true);
  const [savingTrack, setSavingTrack] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (initialTrack) {
      setSelectedTrack(initialTrack);
    }
  }, [initialTrack]);

  const loadTracks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { workspace: data } = await apiClient.getTracksOverview(activeOrgId);
      setWorkspace(data);
      if (!initialTrack && data.primaryTrack) {
        setSelectedTrack(data.primaryTrack);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل المسارات التعليمية.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, initialTrack]);

  useEffect(() => {
    void loadTracks();
  }, [loadTracks]);

  const handleSelectPrimaryTrack = async (trackType: TrackType) => {
    if (!activeOrgId) return;
    setSavingTrack(true);
    setFeedback(null);
    try {
      await apiClient.updateMyPrimaryTrack({
        organizationId: activeOrgId,
        primaryTrack: trackType,
      });
      await loadTracks();
      setFeedback({
        type: 'success',
        text: 'تم اعتماد المسار التعليمي الرئيسي وحفظه في ملفك الدراسي بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حفظ المسار التعليمي الرئيسي.',
      });
    } finally {
      setSavingTrack(false);
    }
  };

  const activeTrackData: TrackRoadmapItemDto | undefined = workspace?.tracks.find(
    (t) => t.trackType === selectedTrack
  );

  const renderSkillRow = (skill: TrackSkillNodeDto) => (
    <div
      key={skill.skillId}
      className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-mono font-semibold text-[#0F5C5C]">{skill.skillCode}</span>
          <span aria-hidden="true">·</span>
          <span>{skill.subjectNameAr}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            الصفوف {skill.minGrade}–{skill.maxGrade}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {COGNITIVE_LEVEL_LABELS[skill.cognitiveLevel as CognitiveLevel] ?? skill.cognitiveLevel}
          </span>
        </div>

        <h4 className="font-display font-semibold text-sm text-slate-900">{skill.title}</h4>
        <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">{skill.description}</p>

        {skill.prerequisites.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 pt-1">
            <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>المتطلبات السابقة:</span>
            <span className="text-slate-700">
              {skill.prerequisites.map((p) => `${p.title} (${p.skillCode})`).join('، ')}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between lg:justify-end gap-5 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
        {workspace?.hasStudentProgress && (
          <div className="text-right lg:text-left tabular-nums">
            <div className="text-sm font-bold text-slate-900">{skill.masteryScore}%</div>
            <div className={`text-xs ${VERIFICATION_COLOR[skill.verificationStatus]}`}>
              {VERIFICATION_LABEL_AR[skill.verificationStatus]}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          {onStartSkillPractice && skill.publishedQuestionCount > 0 ? (
            <button
              type="button"
              onClick={() => onStartSkillPractice(skill.skillId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>ابدأ التدريب</span>
            </button>
          ) : onOpenSkillsMap ? (
            <button
              type="button"
              onClick={() => onOpenSkillsMap(skill.subjectCode)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>استعراض المهارة</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {activeOrgName ? `${activeOrgName} · ` : ''}المنهج التراكمي المتكامل (الصفوف 1–12)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            المسارات التعليمية العربية الثلاثة
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            ثلاثة مسارات تعليمية مترابطة برموز المهارات المركزية دون تداخل: التدريب على المهارات
            المصغّرة، وبناء الملكات اللغوية (شبيهات المتون)، والنحو المتدرّج (3 مستويات: تأسيسي،
            متوسط، متقدم).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadTracks()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors self-start md:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث المسارات</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-44 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
      ) : workspace ? (
        <>
          {/* 3 Track Selector Cards */}
          <section className="grid md:grid-cols-3 gap-4">
            {workspace.tracks.map((track, idx) => {
              const isSelected = track.trackType === selectedTrack;
              const isPrimary = workspace.primaryTrack === track.trackType;
              return (
                <button
                  key={track.trackType}
                  type="button"
                  onClick={() => setSelectedTrack(track.trackType)}
                  className={`p-5 rounded-xl border text-right transition-colors flex flex-col justify-between gap-4 cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/40 border-[#0F5C5C]'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0F5C5C] tabular-nums">
                        المسار {idx + 1}
                      </span>
                      {isPrimary && workspace.canSelectPrimaryTrack && (
                        <span className="text-[#15803D] font-semibold">المسار الرئيسي النشط</span>
                      )}
                    </div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      {track.labelAr}
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">{track.subtitleAr}</p>
                  </div>

                  <div className="space-y-2 pt-3 border-t border-slate-200/70">
                    <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                      <span>{track.totalSkills} مهارة منشورة</span>
                      <span>
                        {workspace.hasStudentProgress
                          ? `متحقق: ${track.verifiedSkills} (${track.completionPercent}%)`
                          : track.trackType === 'graded_grammar'
                          ? '3 مستويات: تأسيسي، متوسط، متقدم'
                          : 'مرتبط بخريطة المهارات'}
                      </span>
                    </div>
                    {workspace.hasStudentProgress && (
                      <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#0F5C5C] rounded-full"
                          style={{ width: `${Math.min(100, track.completionPercent)}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </section>

          {/* Active Track Detailed Workspace */}
          {activeTrackData && (
            <section className="space-y-6">
              {/* Track Orientation & Action Bar */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-2 max-w-3xl">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#0F5C5C]">
                    <Layers className="w-4 h-4" />
                    <span>{activeTrackData.shortAr}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{activeTrackData.totalSkills} مهارة منشورة</span>
                  </div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    {activeTrackData.labelAr}
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {activeTrackData.pedagogyAr}
                  </p>
                  <p className="text-xs text-slate-500">
                    <strong>الأثر التعليمي المستهدف:</strong> {activeTrackData.outcomeAr}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {workspace.canSelectPrimaryTrack && (
                    <button
                      type="button"
                      disabled={savingTrack || workspace.primaryTrack === activeTrackData.trackType}
                      onClick={() => void handleSelectPrimaryTrack(activeTrackData.trackType)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        workspace.primaryTrack === activeTrackData.trackType
                          ? 'bg-emerald-50 text-[#15803D] border border-emerald-200 cursor-default'
                          : 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {workspace.primaryTrack === activeTrackData.trackType
                          ? 'مسارك الرئيسي الحالي'
                          : savingTrack
                          ? 'جاري الحفظ...'
                          : 'تعيين كمسار رئيسي'}
                      </span>
                    </button>
                  )}

                  {onStartSkillPractice && activeTrackData.recommendedSkillId && (
                    <button
                      type="button"
                      onClick={() => onStartSkillPractice(activeTrackData.recommendedSkillId!)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Compass className="w-4 h-4" />
                      <span>التدريب على المهارة المقترحة</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Structured Skill Units & Micro-Skills belonging to this Track */}
              <SkillUnitsSection
                trackTypeFilter={activeTrackData.trackType}
                onLaunchMicroSkill={
                  onStartSkillPractice ? (skillId) => onStartSkillPractice(skillId) : undefined
                }
                onOpenSkillsMap={onOpenSkillsMap}
                onOpenUnitQuestions={onOpenUnitQuestions}
              />

              {/* Track-Specific View: 3-Tier Graded Grammar Ladder OR Cumulative Skill List */}
              {activeTrackData.trackType === 'graded_grammar' ? (
                <div className="space-y-5">
                  {activeTrackData.grammarTiers.map((tier) => (
                    <div
                      key={tier.tier}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                    >
                      <div className="p-5 sm:px-6 border-b border-slate-200 bg-[#F7F9FA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-semibold text-[#0F5C5C]">
                              المستوى {tier.orderIndex} من 3
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{tier.totalSkills} مهارة نحوية</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                tier.isRecommendedUnlocked
                                  ? 'text-[#15803D] font-medium'
                                  : 'text-[#B45309] font-medium'
                              }
                            >
                              {tier.isRecommendedUnlocked
                                ? 'موصى ببدء التدريب الآن'
                                : 'يُنصح بإتقان المستوى السابق أولًا'}
                            </span>
                          </div>
                          <h3 className="font-display text-base font-bold text-slate-900">
                            النحو المتدرّج — المستوى {tier.labelAr}
                          </h3>
                        </div>

                        {workspace.hasStudentProgress && (
                          <div className="flex items-center gap-4 text-xs tabular-nums">
                            <div className="text-slate-600">
                              متحقق:{' '}
                              <strong className="text-[#15803D]">
                                {tier.verifiedSkills}/{tier.totalSkills}
                              </strong>
                            </div>
                            <div className="text-slate-600">
                              متوسط الإتقان:{' '}
                              <strong className="text-slate-900">{tier.averageMasteryScore}%</strong>
                            </div>
                          </div>
                        )}
                      </div>

                      {tier.skills.length === 0 ? (
                        <div className="p-6 text-sm text-slate-500">
                          لا توجد مهارات منشورة في هذا المستوى حاليًا. يمكن لمدير المنصة إضافة مهارات
                          جديدة من خريطة المهارات المركزية.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {tier.skills.map(renderSkillRow)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-5 sm:px-6 border-b border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {activeTrackData.trackType === 'linguistic_foundations' ? (
                        <Award className="w-4 h-4 text-[#0F5C5C]" />
                      ) : (
                        <BookOpen className="w-4 h-4 text-[#0369A1]" />
                      )}
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        المهارات المندرجة في {activeTrackData.shortAr} ({activeTrackData.skills.length})
                      </h3>
                    </div>
                    {onOpenSkillsMap && (
                      <button
                        type="button"
                        onClick={() => onOpenSkillsMap('all')}
                        className="text-xs font-medium text-[#0F5C5C] hover:text-[#0B4747] cursor-pointer"
                      >
                        فتح خريطة المهارات الكاملة
                      </button>
                    )}
                  </div>

                  {activeTrackData.skills.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      لا توجد مهارات منشورة في هذا المسار حتى الآن.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activeTrackData.skills.map(renderSkillRow)}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
