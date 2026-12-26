import { useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  GitBranch,
  HeartHandshake,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { MASAR_NORMS_DISCLAIMER_AR } from '../../shared/masar.ts';
import { ERROR_TYPE_LABELS, type ErrorType } from '../../shared/questions.ts';
import type {
  IndividualInterventionImpactCardDto,
  StudentHolisticImpactDto,
} from '../../shared/types.ts';

interface IndividualInterventionImpactModalProps {
  impact: StudentHolisticImpactDto;
  viewerRoleLabelAr: string;
  onClose: () => void;
}

const PLAN_TYPE_LABELS_AR: Record<string, string> = {
  remediation: 'خطة علاجية',
  reinforcement: 'خطة تعزيزية',
  enrichment: 'خطة إثرائية',
};

const ENGAGEMENT_LABELS_AR: Record<string, string> = {
  easy: 'مناسب جدًا (سهل)',
  just_right: 'تحدٍّ متوازن',
  challenging: 'احتاج مساندة إضافية',
};

function formatDateAr(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function formatSignedDelta(delta: number | null): string {
  if (delta === null) return '—';
  return `${delta >= 0 ? '+' : ''}${delta} نقطة`;
}

function InterventionCardBlock({ card }: { card: IndividualInterventionImpactCardDto }) {
  const { measurement, schoolIntervention, homeActivities, spacedRepetition } = card;
  const activeStage = spacedRepetition.review?.intervalStage ?? 0;

  return (
    <article className="border border-slate-200 rounded-xl p-5 space-y-4 bg-white break-inside-avoid">
      {/* Row 1: Struggling Skill + Prerequisite */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="space-y-1 min-w-0">
          <div className="text-xs font-semibold text-[#0F5C5C]">
            {PLAN_TYPE_LABELS_AR[card.planType] ?? card.planType} · {card.skill.subjectNameAr} ·{' '}
            <span className="font-mono">{card.skill.skillCode}</span>
          </div>
          <h3 className="font-display text-base font-bold text-slate-900">{card.skill.title}</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span>
              نمط التعثر:{' '}
              <strong className="text-[#B45309]">
                {ERROR_TYPE_LABELS[card.triggerErrorType as ErrorType] ?? card.triggerErrorType}
              </strong>
            </span>
            {card.prerequisiteSkill && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-slate-700">
                  <GitBranch className="w-3.5 h-3.5 text-[#0F5C5C]" />
                  <span>
                    المتطلب السابق:{' '}
                    <strong>
                      {card.prerequisiteSkill.skillCode} — {card.prerequisiteSkill.title}
                    </strong>
                  </span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="text-left text-xs shrink-0 tabular-nums">
          <div className="font-semibold text-slate-800">{measurement.closureLabelAr}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            أُنشئت: {formatDateAr(card.createdAt)}
            {card.completedAt ? ` · أُغلقت: ${formatDateAr(card.completedAt)}` : ''}
          </div>
        </div>
      </div>

      {/* Row 2: Intervention (School + Logged Parent Home Activities) */}
      <div className="grid sm:grid-cols-2 gap-3.5 text-xs">
        <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <ClipboardList className="w-3.5 h-3.5 text-[#0F5C5C]" />
            <span>التدخل المدرسي المنفّذ</span>
          </div>
          <div className="text-slate-600 space-y-1 tabular-nums">
            <div>
              دفعة التدخل:{' '}
              <strong className="text-slate-900">
                {schoolIntervention.batchTitle ?? 'خطة فردية مباشرة من المعلم'}
              </strong>
            </div>
            <div>
              جلسات العلاج المكتملة: <strong>{schoolIntervention.completedRemediationSessionsCount}</strong>{' '}
              من {schoolIntervention.linkedSessionsCount} · الواجبات المنجزة:{' '}
              <strong>{schoolIntervention.completedAssignmentsCount}</strong> من{' '}
              {schoolIntervention.relatedAssignmentsCount}
            </div>
            {card.interventionNotes && (
              <p className="text-slate-600 pt-1 leading-relaxed">{card.interventionNotes}</p>
            )}
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <HeartHandshake className="w-3.5 h-3.5 text-[#0F5C5C]" />
            <span>الأنشطة المنزلية المسجّلة من ولي الأمر</span>
          </div>
          {homeActivities.recentMatchedLogs.length === 0 ? (
            <p className="text-slate-500 leading-relaxed">
              لم تُسجَّل أنشطة منزلية مكتملة بعد. يمكن لولي الأمر توثيق أنشطة الـ ١٠ دقائق المنزلية
              لتظهر هنا مباشرة ضمن سلسلة قياس الأثر.
            </p>
          ) : (
            <ul className="space-y-1.5 text-slate-700">
              {homeActivities.recentMatchedLogs.slice(0, 3).map((log) => (
                <li key={log.id} className="leading-snug">
                  <span className="font-semibold text-slate-900">{log.activityTitleAr}</span>
                  <span className="text-[11px] text-slate-500">
                    {' '}
                    · {formatDateAr(log.completedAt)}
                    {log.engagementRating
                      ? ` · ${ENGAGEMENT_LABELS_AR[log.engagementRating] ?? log.engagementRating}`
                      : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Row 3: Separated Measurement Pipeline (Pre -> Remediation Post -> Independent Verification) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded-lg border border-slate-200 bg-white">
          <div className="text-[11px] text-slate-500">١. القياس القبلي (preScore)</div>
          <div className="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">
            {measurement.preScore !== null ? `${Math.round(measurement.preScore)}%` : 'غير متوفر'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {measurement.preScore !== null
              ? 'مثبّت قبل بدء التدخل العلاجي'
              : 'لم يتوفر قياس قبلي مسجّل عند الإنشاء'}
          </div>
        </div>

        <div className="p-3.5 rounded-lg border border-teal-200/90 bg-teal-50/35">
          <div className="text-[11px] text-[#0F5C5C] font-medium">
            ٢. القياس البعدي لإغلاق العلاج (postScore)
          </div>
          <div className="font-display text-xl font-bold text-[#0F5C5C] tabular-nums mt-1">
            {measurement.postScore !== null ? `${Math.round(measurement.postScore)}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
            {measurement.remediationGain !== null
              ? `أثر العلاج: ${formatSignedDelta(measurement.remediationGain)}`
              : measurement.closureType === 'manual_teacher_completed'
              ? 'إغلاق يدوي — مستبعد من متوسط أثر العلاج'
              : 'بانتظار إكمال الجلسة العلاجية'}
          </div>
        </div>

        <div className="p-3.5 rounded-lg border border-emerald-200/90 bg-emerald-50/35">
          <div className="text-[11px] text-[#15803D] font-medium flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>٣. التحقق المستقل المنفصل (verificationScore)</span>
          </div>
          <div className="font-display text-xl font-bold text-[#15803D] tabular-nums mt-1">
            {measurement.verificationScore !== null
              ? `${Math.round(measurement.verificationScore)}%`
              : '—'}
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
            {measurement.verificationGain !== null
              ? `تحسن التحقق: ${formatSignedDelta(measurement.verificationGain)} · ${formatDateAr(
                  measurement.verifiedAt
                )}`
              : 'يُحتسب منفصلًا عن إغلاق العلاج عند اجتياز اختبار التحقق'}
          </div>
        </div>
      </div>

      {/* Row 4: Actual Spaced Repetition Schedule (3 / 10 / 30 / 60 days) */}
      <div className="pt-2 border-t border-slate-100 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <CalendarClock className="w-3.5 h-3.5 text-[#0369A1]" />
            <span>جدول المراجعة المتباعدة الفعلي (٣ / ١٠ / ٣٠ / ٦٠ يومًا)</span>
          </div>
          {spacedRepetition.review ? (
            <span className="text-[11px] text-slate-600 tabular-nums">
              المرحلة الحالية: {spacedRepetition.review.intervalStage}/4 ({spacedRepetition.review.intervalDays}{' '}
              أيام) · الموعد القادم: <strong>{formatDateAr(spacedRepetition.review.dueAt)}</strong> ·
              مؤشر الاحتفاظ: {spacedRepetition.review.retentionScore}%
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">
              يُجدول تلقائيًا فور تحقيق الإتقان أو إتمام جلسة المراجعة للمهارة
            </span>
          )}
        </div>

        <div className="grid grid-cols-4 gap-2 text-center text-[11px] tabular-nums">
          {spacedRepetition.scheduleLadderDays.map((days, idx) => {
            const stageNum = idx + 1;
            const isCompletedStage = activeStage > stageNum;
            const isCurrentStage = activeStage === stageNum;
            return (
              <div
                key={days}
                className={`py-2 px-2 rounded-lg border ${
                  isCurrentStage
                    ? 'border-[#0F5C5C] bg-teal-50/70 text-[#0F5C5C] font-bold'
                    : isCompletedStage
                    ? 'border-emerald-200 bg-emerald-50/50 text-[#15803D] font-semibold'
                    : 'border-slate-200 bg-[#F7F9FA] text-slate-500'
                }`}
              >
                <div>المرحلة {stageNum}</div>
                <div className="mt-0.5">{days} يومًا</div>
              </div>
            );
          })}
        </div>
      </div>
    </article>
  );
}

export function IndividualInterventionImpactModal({
  impact,
  viewerRoleLabelAr,
  onClose,
}: IndividualInterventionImpactModalProps) {
  const [selectedPlanId, setSelectedPlanId] = useState<number | 'all'>('all');

  const visibleCards =
    selectedPlanId === 'all'
      ? impact.interventionCards
      : impact.interventionCards.filter((c) => c.planId === selectedPlanId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/50 overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Action Bar (hidden when printing) */}
        <div className="no-print px-6 py-4 border-b border-slate-200 bg-[#F7F9FA] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              بطاقة قياس أثر التدخل الفردي الموحّدة
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              سلسلة الأثر الكاملة: التعثر ← التدخل المدرسي والمنزلي ← القياس البعدي ← التحقق المستقل
              ← المراجعة المتباعدة
            </p>
          </div>
          <div className="flex items-center gap-2">
            {impact.interventionCards.length > 1 && (
              <select
                aria-label="تصفية خطط التدخل"
                value={selectedPlanId === 'all' ? 'all' : String(selectedPlanId)}
                onChange={(e) =>
                  setSelectedPlanId(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800"
              >
                <option value="all">جميع الخطط ({impact.interventionCards.length})</option>
                {impact.interventionCards.map((c) => (
                  <option key={c.planId} value={c.planId}>
                    {c.skill.skillCode} — {c.skill.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة A4</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق البطاقة"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet Target */}
        <div className="print-sheet-target flex-1 overflow-y-auto p-6 space-y-6 bg-white">
          {/* Official Print Header */}
          <header className="border-b-2 border-[#0F5C5C] pb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[#0F5C5C]">
                {impact.student.organizationName} · {viewerRoleLabelAr}
              </div>
              <h1 className="font-display text-xl font-bold text-slate-900 mt-1">
                بطاقة قياس أثر التدخل الفردي الموحّدة
              </h1>
              <p className="text-xs text-slate-600 mt-1">
                الطالب: <strong className="text-slate-900">{impact.student.fullName}</strong> · الصف{' '}
                {impact.student.gradeLevel}
                {impact.student.classroomName ? ` · الفصل: ${impact.student.classroomName}` : ''}
              </p>
            </div>
            <div className="text-left text-xs text-slate-500 tabular-nums">
              <div>تاريخ الإصدار: {formatDateAr(impact.student.generatedAt)}</div>
              <div className="mt-0.5">البريد: {impact.student.email}</div>
            </div>
          </header>

          {/* Compact Holistic Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
              <div className="text-[11px] text-slate-500">خطط التدخل الموثّقة</div>
              <div className="font-display text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {impact.interventionCards.length}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
              <div className="text-[11px] text-slate-500">الطلاقة القرائية (WCPM)</div>
              <div className="font-display text-lg font-bold text-[#0F5C5C] tabular-nums mt-0.5">
                {impact.oralFluency.latestWcpm !== null
                  ? `${impact.oralFluency.latestWcpm} كلمة/د`
                  : '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
              <div className="text-[11px] text-slate-500">ملف التطور الكتابي</div>
              <div className="font-display text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {impact.writingPortfolio.latestScore !== null
                  ? `${impact.writingPortfolio.latestScore}/100`
                  : '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200">
              <div className="text-[11px] text-slate-500">أنشطة منزلية مكتملة</div>
              <div className="font-display text-lg font-bold text-[#15803D] tabular-nums mt-0.5">
                {impact.homeActivitiesSummary.totalCompletedCount}
              </div>
            </div>
          </section>

          {/* Intervention Cards */}
          {visibleCards.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#F7F9FA] border border-slate-200 text-sm text-slate-600 leading-relaxed">
              لا توجد خطط تدخل فردية مسجّلة لهذا الطالب حتى الآن. عند إصدار خطة علاجية أو تعزيزية من
              المعلم ستظهر هنا بطاقة قياس الأثر الكاملة (المهارة والمتطلب السابق ← التدخل المدرسي
              والمنزلي ← القياس القبلي والبعدي والتحقق المستقل ← جدول المراجعة المتباعدة ٣ / ١٠ / ٣٠
              / ٦٠ يومًا).
            </div>
          ) : (
            <div className="space-y-4">
              {visibleCards.map((card) => (
                <InterventionCardBlock key={card.planId} card={card} />
              ))}
            </div>
          )}

          {/* Active Spaced Repetition Schedule Overview */}
          {impact.spacedRepetitionSchedule.length > 0 && (
            <section className="border border-slate-200 rounded-xl p-4 space-y-2.5 break-inside-avoid">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <CheckCircle2 className="w-4 h-4 text-[#0F5C5C]" />
                <span>جدول المراجعات المتباعدة النشط للطالب (٣ / ١٠ / ٣٠ / ٦٠ يومًا)</span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {impact.spacedRepetitionSchedule.slice(0, 6).map((sr) => (
                  <div
                    key={sr.id}
                    className="py-2 flex flex-wrap items-center justify-between gap-2 tabular-nums"
                  >
                    <div>
                      <span className="font-mono text-[#0F5C5C] ml-1.5">{sr.skillCode}</span>
                      <span className="font-semibold text-slate-800">{sr.skillTitle}</span>
                    </div>
                    <div className="text-slate-600">
                      المرحلة {sr.intervalStage}/4 ({sr.intervalDays} يومًا) · الموعد:{' '}
                      <strong>{formatDateAr(sr.dueAt)}</strong> · الاحتفاظ: {sr.retentionScore}%
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Footer Norm Calibration Transparency Note */}
          <footer className="pt-3 border-t border-slate-200 text-[11px] text-slate-500 space-y-1 leading-relaxed">
            <p>{impact.oralFluency.disclaimerAr}</p>
            <p>{MASAR_NORMS_DISCLAIMER_AR}</p>
          </footer>
        </div>
      </div>
    </div>
  );
}
