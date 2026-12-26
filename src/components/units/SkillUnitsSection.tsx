import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Eye,
  Layers,
  Lock,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import type { SessionType } from '../../shared/mastery.ts';
import {
  UNIT_MICRO_STATUS_LABELS,
  type SkillUnitDto,
  type SkillUnitMicroSkillDto,
} from '../../shared/skillUnits.ts';
import { GRAMMAR_TIER_LABELS, TRACK_LABELS } from '../../shared/skills.ts';
import { CreateSkillUnitModal } from './CreateSkillUnitModal.tsx';

interface SkillUnitsSectionProps {
  trackTypeFilter?: string;
  totalPublishedSkills?: number;
  onLaunchMicroSkill?: (skillId: number, sessionType: SessionType) => void;
  onOpenSkillsMap?: (subjectCode?: string) => void;
  onOpenUnitQuestions?: (unitId: number) => void;
}

const STATUS_TEXT_CLASS: Record<SkillUnitMicroSkillDto['verificationStatus'], string> = {
  verified: 'text-[#15803D] font-semibold',
  candidate: 'text-[#0369A1] font-semibold',
  in_progress: 'text-[#0F5C5C] font-medium',
  foundation_needed: 'text-[#B45309] font-medium',
  unverified: 'text-slate-500',
};

function formatStepIndex(n: number): string {
  return String(n).padStart(2, '0');
}

export function SkillUnitsSection({
  trackTypeFilter,
  totalPublishedSkills,
  onLaunchMicroSkill,
  onOpenSkillsMap,
  onOpenUnitQuestions,
}: SkillUnitsSectionProps) {
  const { activeOrgId, subjects, hasEffectiveActivePermission } = useAuth();
  const [units, setUnits] = useState<SkillUnitDto[]>([]);
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [publishingUnitId, setPublishingUnitId] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const canPublishUnits = hasEffectiveActivePermission('academic:publish_units');
  const canCreateUnits =
    canPublishUnits || hasEffectiveActivePermission('teacher:propose_units');

  const pickPreferredUnitId = useCallback((list: SkillUnitDto[]): number | null => {
    if (list.length === 0) return null;
    // Prefer the first unlocked, non-mastered published unit (student's current milestone)
    const currentMilestone = list.find(
      (u) => u.publishStatus === 'published' && !u.isLocked && !u.isMastered
    );
    if (currentMilestone) return currentMilestone.id;
    const firstUnlocked = list.find((u) => !u.isLocked);
    return firstUnlocked?.id ?? list[0].id;
  }, []);

  const loadUnits = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listSkillUnits({
        organizationId: activeOrgId,
        trackType: trackTypeFilter,
        includeDrafts: canCreateUnits,
      });
      setUnits(res.units);
      setSelectedUnitId((curr) => {
        if (curr && res.units.some((u) => u.id === curr)) return curr;
        return pickPreferredUnitId(res.units);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الوحدات المهارية.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, trackTypeFilter, canCreateUnits, pickPreferredUnitId]);

  useEffect(() => {
    void loadUnits();
  }, [loadUnits]);

  const subjectTabs = useMemo(() => {
    const map = new Map<
      string,
      { code: string; nameAr: string; count: number; masteredCount: number }
    >();
    for (const u of units) {
      const existing = map.get(u.subjectCode);
      const masteredInc = u.isMastered ? 1 : 0;
      if (existing) {
        existing.count += 1;
        existing.masteredCount += masteredInc;
      } else {
        map.set(u.subjectCode, {
          code: u.subjectCode,
          nameAr: u.subjectNameAr,
          count: 1,
          masteredCount: masteredInc,
        });
      }
    }
    return Array.from(map.values());
  }, [units]);

  const filteredUnits = useMemo(() => {
    if (subjectFilter === 'all') return units;
    return units.filter((u) => u.subjectCode === subjectFilter);
  }, [units, subjectFilter]);

  const handleSelectSubject = (code: string) => {
    setSubjectFilter(code);
    const nextList = code === 'all' ? units : units.filter((u) => u.subjectCode === code);
    setSelectedUnitId(pickPreferredUnitId(nextList));
  };

  // Identify the current active milestone unit id per subject (first unlocked & non-mastered published unit)
  const currentMilestoneIdBySubject = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of units) {
      if (u.publishStatus !== 'published') continue;
      if (!u.isLocked && !u.isMastered && !map.has(u.subjectCode)) {
        map.set(u.subjectCode, u.id);
      }
    }
    return map;
  }, [units]);

  const hasStaffBypassPreview = useMemo(
    () => units.some((u) => u.staffBypassUnlocked),
    [units]
  );

  const totalMicroSkillsAcrossUnits = useMemo(
    () => units.reduce((acc, u) => acc + u.totalMicroSkillsCount, 0),
    [units]
  );

  const totalMasteredUnits = useMemo(
    () => units.filter((u) => u.publishStatus === 'published' && u.isMastered).length,
    [units]
  );

  const handleApproveAndPublish = async (unitId: number) => {
    setPublishingUnitId(unitId);
    setStatusMessage(null);
    setError(null);
    try {
      await apiClient.publishSkillUnit(unitId, activeOrgId);
      setStatusMessage('تم اعتماد الوحدة ونشرها بنجاح لتصبح متاحة للطلاب.');
      await loadUnits();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر اعتماد ونشر الوحدة.');
    } finally {
      setPublishingUnitId(null);
    }
  };

  const handleJumpToPrerequisite = (requiredUnitId: number) => {
    const target = units.find((u) => u.id === requiredUnitId);
    if (!target) return;
    if (subjectFilter !== 'all' && subjectFilter !== target.subjectCode) {
      setSubjectFilter(target.subjectCode);
    }
    setSelectedUnitId(target.id);
  };

  const activeUnit =
    filteredUnits.find((u) => u.id === selectedUnitId) ??
    filteredUnits[0] ??
    units[0] ??
    null;

  if (loading) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-6 animate-pulse space-y-4">
        <div className="h-6 w-48 bg-slate-200 rounded" />
        <div className="h-3 w-full bg-slate-100 rounded" />
        <div className="grid md:grid-cols-2 gap-4 pt-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-50 border border-slate-200 rounded-xl" />
          ))}
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
      >
        {error}
      </div>
    );
  }

  if (units.length === 0 && !canCreateUnits) {
    return null;
  }

  return (
    <section className="space-y-4">
      {statusMessage && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium"
        >
          {statusMessage}
        </div>
      )}

      {/* Section Header + Domain Filter + Create Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-slate-900">
            <Layers className="w-4 h-4 text-[#0F5C5C] shrink-0" />
            <h2 className="font-display text-lg font-bold">
              السلم المنهجي المتدرّج للوحدات المهارية
            </h2>
          </div>
          {units.length > 0 && (
            <p className="text-xs text-slate-500 tabular-nums">
              {units.length} وحدة منهجية متسلسلة ·{' '}
              {!trackTypeFilter &&
              typeof totalPublishedSkills === 'number' &&
              totalPublishedSkills > 0
                ? `${totalPublishedSkills} مهارة`
                : `${totalMicroSkillsAcrossUnits} مهارة مصغّرة`}{' '}
              · {totalMasteredUnits} من {units.length} وحدات متقنة
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {subjectTabs.length > 1 && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg flex-wrap">
              <button
                type="button"
                onClick={() => handleSelectSubject('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  subjectFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                الكل ({units.length})
              </button>
              {subjectTabs.map((st) => (
                <button
                  key={st.code}
                  type="button"
                  onClick={() => handleSelectSubject(st.code)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                    subjectFilter === st.code
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st.nameAr} ({st.masteredCount}/{st.count})
                </button>
              ))}
            </div>
          )}

          {canCreateUnits && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F5C5C] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{canPublishUnits ? 'إنشاء وحدة جديدة' : 'اقتراح وحدة جديدة'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Quiet Staff Preview Notice (Educators see all units unlocked) */}
      {hasStaffBypassPreview && (
        <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5">
          <Eye className="w-4 h-4 text-[#0F5C5C] shrink-0" />
          <span>
            وضع المعاينة التربوية: جميع الوحدات مفتوحة لك للاستعراض والتدريس بحرية، بينما يتقدّم
            الطلاب وفق نظام الفتح التسلسلي الصارم داخل كل فرع.
          </span>
        </div>
      )}

      {/* Numbered Sequential Ladder Grid */}
      {filteredUnits.length > 1 && (
        <div
          className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
          role="tablist"
          aria-label="السلم التسلسلي للوحدات المهارية"
        >
          {filteredUnits.map((u) => {
            const isSelected = activeUnit?.id === u.id;
            const isCurrentMilestone =
              !u.isLocked &&
              !u.isMastered &&
              currentMilestoneIdBySubject.get(u.subjectCode) === u.id;

            return (
              <button
                key={u.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedUnitId(u.id)}
                className={`text-right rounded-xl border px-4 py-3 transition-colors cursor-pointer space-y-2 ${
                  isSelected
                    ? u.isLocked
                      ? 'bg-slate-50 border-slate-400'
                      : 'bg-[#0F5C5C]/[0.04] border-[#0F5C5C]'
                    : u.isLocked
                    ? 'bg-slate-50/70 border-slate-200/90 hover:border-slate-300'
                    : isCurrentMilestone
                    ? 'bg-white border-[#0F5C5C]/50 hover:border-[#0F5C5C]'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="truncate flex items-center gap-1.5">
                    {u.sequenceIndexInSubject > 0 && (
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          u.isLocked
                            ? 'text-slate-400'
                            : u.isMastered
                            ? 'text-[#15803D]'
                            : 'text-[#0F5C5C]'
                        }`}
                      >
                        {formatStepIndex(u.sequenceIndexInSubject)}
                      </span>
                    )}
                    <span className="truncate">
                      {u.subjectNameAr}
                      {u.grammarTier ? ` · ${GRAMMAR_TIER_LABELS[u.grammarTier]}` : ''}
                      {u.publishStatus === 'draft' ? ' · مسوّدة' : ''}
                    </span>
                  </span>

                  {/* Dual-coded state indicator: icon + text + color */}
                  <span
                    className={`inline-flex items-center gap-1 font-semibold tabular-nums shrink-0 ${
                      u.isLocked
                        ? 'text-slate-500'
                        : u.isMastered
                        ? 'text-[#15803D]'
                        : isCurrentMilestone
                        ? 'text-[#0F5C5C]'
                        : 'text-slate-600'
                    }`}
                  >
                    {u.isLocked ? (
                      <>
                        <Lock className="w-3 h-3" />
                        <span>مغلقة</span>
                      </>
                    ) : u.isMastered ? (
                      <>
                        <CheckCircle2 className="w-3 h-3" />
                        <span>مكتمل</span>
                      </>
                    ) : isCurrentMilestone ? (
                      <span>محطتك الحالية · {u.overallMasteryPercent}%</span>
                    ) : (
                      <span>{u.overallMasteryPercent}%</span>
                    )}
                  </span>
                </div>

                <div
                  className={`font-display text-sm font-bold truncate ${
                    u.isLocked ? 'text-slate-600' : 'text-slate-900'
                  }`}
                >
                  {u.title}
                </div>

                <div className="space-y-1">
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        u.isLocked
                          ? 'bg-slate-300'
                          : u.isMastered
                          ? 'bg-[#15803D]'
                          : 'bg-[#0F5C5C]'
                      }`}
                      style={{ width: `${u.overallMasteryPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                    <span className="truncate">
                      {u.isLocked && u.unlockRequirementUnitTitle
                        ? `المتطلب: ${u.unlockRequirementUnitTitle}`
                        : `${u.completedMicroSkillsCount} / ${u.totalMicroSkillsCount} مهارات متقنة`}
                    </span>
                    <span className="shrink-0">
                      الصفوف {u.minGrade}–{u.maxGrade}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {activeUnit ? (
        <div className="space-y-4">
          {activeUnit.publishStatus === 'draft' && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
              <span>
                هذه الوحدة حاليًا في حالة <strong>مسوّدة بانتظار اعتماد المشرف الأكاديمي</strong> ولن
                تظهر للطلاب قبل اعتمادها ونشرها.
              </span>
              {canPublishUnits && (
                <button
                  type="button"
                  disabled={publishingUnitId === activeUnit.id}
                  onClick={() => void handleApproveAndPublish(activeUnit.id)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {publishingUnitId === activeUnit.id
                    ? 'جاري الاعتماد...'
                    : 'اعتماد ونشر الوحدة'}
                </button>
              )}
            </div>
          )}

          {/* Sequential Lock Banner with Direct Jump to Prerequisite Unit */}
          {activeUnit.isLocked && (
            <div
              role="status"
              className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-amber-950">
                    هذه الوحدة مغلقة حاليًا ضمن المسار التسلسلي الصارم
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    {activeUnit.unlockReasonAr ||
                      'أتقن الوحدة السابقة أولًا لفتح التدريب على مهارات هذه الوحدة تلقائيًا.'}
                  </p>
                </div>
              </div>

              {activeUnit.unlockRequirementUnitId && activeUnit.unlockRequirementUnitTitle && (
                <button
                  type="button"
                  onClick={() => handleJumpToPrerequisite(activeUnit.unlockRequirementUnitId!)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap cursor-pointer shrink-0"
                >
                  <span>انتقل لإتقان «{activeUnit.unlockRequirementUnitTitle}»</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Unit Header & Overall Mastery Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  {activeUnit.sequenceIndexInSubject > 0 && (
                    <>
                      <span className="font-mono font-bold text-[#0F5C5C] tabular-nums">
                        الوحدة {formatStepIndex(activeUnit.sequenceIndexInSubject)}
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span className="font-medium text-[#0F5C5C]">
                    {TRACK_LABELS[activeUnit.trackType].labelAr}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeUnit.subjectNameAr}</span>
                  {activeUnit.grammarTier && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{GRAMMAR_TIER_LABELS[activeUnit.grammarTier]}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    الصفوف {activeUnit.minGrade}–{activeUnit.maxGrade}
                  </span>
                </div>

                <h3 className="font-display text-2xl font-bold text-slate-900">
                  {activeUnit.title}
                </h3>
                <p className="text-sm text-slate-600">{activeUnit.subtitle}</p>
              </div>

              <div className="flex flex-wrap items-center gap-4 shrink-0 md:text-left">
                {onOpenUnitQuestions && (
                  <button
                    type="button"
                    onClick={() => onOpenUnitQuestions(activeUnit.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F5C5C] bg-teal-50/70 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة أسئلة للوحدة</span>
                  </button>
                )}
                <div className="tabular-nums">
                  <div className="text-xs text-slate-500">الإتقان العام</div>
                  <div className="font-display text-2xl font-bold text-slate-900">
                    {activeUnit.overallMasteryPercent}%
                  </div>
                </div>
                <div className="h-9 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />
                <div className="tabular-nums">
                  <div className="text-xs text-slate-500">المهارات المتقنة</div>
                  <div className="font-display text-lg font-bold text-[#0F5C5C]">
                    {activeUnit.completedMicroSkillsCount} / {activeUnit.totalMicroSkillsCount}
                  </div>
                </div>
              </div>
            </div>

            {/* Overall Mastery Progress Bar */}
            <div className="space-y-2">
              <div
                className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden"
                role="progressbar"
                aria-valuenow={activeUnit.overallMasteryPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`الإتقان العام في ${activeUnit.title}`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    activeUnit.isMastered ? 'bg-[#15803D]' : 'bg-[#0F5C5C]'
                  }`}
                  style={{ width: `${activeUnit.overallMasteryPercent}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  {activeUnit.isLocked
                    ? 'استعرض خطة المهارات الثماني أدناه، وأكمل الوحدة السابقة لبدء التدريب.'
                    : 'يُحفظ تقدمك سحابيًا على حسابك المدرسي وتُفتح الوحدة التالية تلقائيًا فور إتقان هذه الوحدة.'}
                </span>
                {activeUnit.isMastered && (
                  <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                    <Award className="w-3.5 h-3.5" />
                    <span>وحدة متقنة وموثّقة — يمكنك إصدار الشهادة أو الانتقال للتالية</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Ordered Micro-Skills Grid (2 Columns on Desktop matching 1..8 flow) */}
          <div className="grid md:grid-cols-2 gap-4">
            {activeUnit.microSkills.map((ms) => {
              const isVerified = ms.verificationStatus === 'verified';
              const isExam = ms.isUnitMasteryExam;
              const targetSessionType: SessionType = isExam
                ? 'verification'
                : ms.verificationStatus === 'candidate'
                ? 'verification'
                : 'practice';

              return (
                <div
                  key={ms.skillId}
                  className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                    activeUnit.isLocked
                      ? 'border-slate-200 bg-slate-50/40'
                      : ms.recommendedNext
                      ? 'border-[#0F5C5C]/70'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-1.5 text-slate-500">
                        <span
                          className={`font-mono font-semibold ${
                            activeUnit.isLocked ? 'text-slate-400' : 'text-[#0F5C5C]'
                          }`}
                        >
                          {ms.microSkillTag}
                        </span>
                        {!activeUnit.isLocked && ms.recommendedNext && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#0F5C5C] font-medium">المحطة التالية</span>
                          </>
                        )}
                      </div>

                      <div
                        className={`flex items-center gap-1.5 tabular-nums ${
                          activeUnit.isLocked
                            ? 'text-slate-400'
                            : STATUS_TEXT_CLASS[ms.verificationStatus]
                        }`}
                      >
                        {activeUnit.isLocked ? (
                          <>
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>مغلق تسلسليًا</span>
                          </>
                        ) : (
                          <>
                            {isVerified && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                            {isExam && !isVerified && (
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#0F5C5C]" />
                            )}
                            <span>{UNIT_MICRO_STATUS_LABELS[ms.verificationStatus]}</span>
                            {ms.attemptsCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{ms.masteryScore}%</span>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <h4
                      className={`font-display text-base font-bold ${
                        activeUnit.isLocked ? 'text-slate-700' : 'text-slate-900'
                      }`}
                    >
                      {ms.microSkillTag}: {ms.title}
                    </h4>

                    <p className="text-xs text-slate-600 leading-relaxed">{ms.description}</p>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 tabular-nums">
                      {isExam
                        ? `اختبار مختلط بلا تلميحات · ${ms.publishedQuestionCount} سؤالًا في البنك`
                        : `${ms.publishedQuestionCount} أسئلة تدريبية`}
                    </span>

                    {activeUnit.isLocked ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 whitespace-nowrap">
                        <Lock className="w-3.5 h-3.5" />
                        <span>بانتظار الوحدة السابقة</span>
                      </span>
                    ) : onLaunchMicroSkill && ms.publishedQuestionCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => onLaunchMicroSkill(ms.skillId, targetSessionType)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C5C] hover:text-[#0B4747] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>
                          {isExam
                            ? 'بدء اختبار الإتقان'
                            : ms.verificationStatus === 'candidate'
                            ? 'اختبار التحقق'
                            : 'فتح المهارة'}
                        </span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    ) : onOpenSkillsMap ? (
                      <button
                        type="button"
                        onClick={() => onOpenSkillsMap(activeUnit.subjectCode)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>عرض في خريطة المهارات</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-600">
          لا توجد وحدات مهارية منشورة حاليًا. يمكنك إنشاء أول وحدة من الزر أعلاه.
        </div>
      )}

      {createOpen && canCreateUnits && (
        <CreateSkillUnitModal
          organizationId={activeOrgId}
          canPublishDirectly={canPublishUnits}
          subjects={subjects.map((s) => ({ code: s.code, nameAr: s.nameAr }))}
          onClose={() => setCreateOpen(false)}
          onCreated={(published) => {
            setStatusMessage(
              published
                ? 'تم إنشاء الوحدة واعتمادها ونشرها للطلاب بنجاح.'
                : 'تم حفظ الوحدة كمسوّدة وإرسالها للمشرف الأكاديمي للاعتماد.'
            );
            void loadUnits();
          }}
        />
      )}
    </section>
  );
}
