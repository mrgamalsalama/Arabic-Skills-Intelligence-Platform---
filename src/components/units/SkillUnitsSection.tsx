import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Layers,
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
  onLaunchMicroSkill?: (skillId: number, sessionType: SessionType) => void;
  onOpenSkillsMap?: (subjectCode?: string) => void;
}

const STATUS_TEXT_CLASS: Record<SkillUnitMicroSkillDto['verificationStatus'], string> = {
  verified: 'text-[#15803D] font-semibold',
  candidate: 'text-[#0369A1] font-semibold',
  in_progress: 'text-[#0F5C5C] font-medium',
  foundation_needed: 'text-[#B45309] font-medium',
  unverified: 'text-slate-500',
};

export function SkillUnitsSection({
  trackTypeFilter,
  onLaunchMicroSkill,
  onOpenSkillsMap,
}: SkillUnitsSectionProps) {
  const { activeOrgId, subjects, hasEffectiveActivePermission } = useAuth();
  const [units, setUnits] = useState<SkillUnitDto[]>([]);
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [publishingUnitId, setPublishingUnitId] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const canPublishUnits = hasEffectiveActivePermission('academic:publish_units');
  const canCreateUnits =
    canPublishUnits || hasEffectiveActivePermission('teacher:propose_units');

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
        return res.units[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الوحدات المهارية.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, trackTypeFilter, canCreateUnits]);

  useEffect(() => {
    void loadUnits();
  }, [loadUnits]);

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

  const activeUnit = units.find((u) => u.id === selectedUnitId) ?? units[0] ?? null;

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

      {/* Section Header + Unit Tabs (if multiple units exist) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-slate-900">
          <Layers className="w-4 h-4 text-[#0F5C5C] shrink-0" />
          <h2 className="font-display text-lg font-bold">
            الوحدات المهارية التفاعلية (تقسيم المهارة إلى مهارات مصغّرة)
          </h2>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {units.length > 1 && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {units.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setSelectedUnitId(u.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeUnit?.id === u.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {u.title}
                  {u.publishStatus === 'draft' ? ' (مسوّدة)' : ''}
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

          {/* Unit Header & Overall Mastery Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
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

              <div className="flex items-center gap-5 shrink-0 md:text-left">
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
                  className="h-full bg-[#0F5C5C] rounded-full transition-all duration-300"
                  style={{ width: `${activeUnit.overallMasteryPercent}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  يُحفظ تقدمك سحابيًا على حسابك المدرسي ويظهر فورًا للمعلم وولي الأمر مع تشخيص
                  أنماط الأخطاء.
                </span>
                {activeUnit.examVerified && (
                  <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                    <Award className="w-3.5 h-3.5" />
                    <span>تم اجتياز اختبار إتقان الوحدة بنجاح</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Ordered Micro-Skills Grid (2 Columns on Desktop matching ف-1 .. ف-8 flow) */}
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
                    ms.recommendedNext
                      ? 'border-[#0F5C5C]/70'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-1.5 text-slate-500">
                        <span className="font-mono font-semibold text-[#0F5C5C]">
                          {ms.microSkillTag}
                        </span>
                        {ms.recommendedNext && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#0F5C5C] font-medium">المحطة التالية</span>
                          </>
                        )}
                      </div>

                      <div className={`flex items-center gap-1.5 tabular-nums ${STATUS_TEXT_CLASS[ms.verificationStatus]}`}>
                        {isVerified && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        {isExam && !isVerified && <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#0F5C5C]" />}
                        <span>{UNIT_MICRO_STATUS_LABELS[ms.verificationStatus]}</span>
                        {ms.attemptsCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{ms.masteryScore}%</span>
                          </>
                        )}
                      </div>
                    </div>

                    <h4 className="font-display text-base font-bold text-slate-900">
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

                    {onLaunchMicroSkill && ms.publishedQuestionCount > 0 ? (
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
