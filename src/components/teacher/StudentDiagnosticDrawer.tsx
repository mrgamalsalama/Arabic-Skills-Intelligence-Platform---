import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileBarChart2,
  GitBranch,
  Plus,
  X,
  XCircle,
} from 'lucide-react';
import { apiClient, type AdaptiveDiagnosticHistoryItemClientDto } from '../../lib/apiClient.ts';
import { MASTERY_STATUS_LABELS } from '../../shared/mastery.ts';
import { ERROR_TYPE_LABELS, type ErrorType } from '../../shared/questions.ts';
import {
  ATTENTION_LEVEL_LABELS,
  REMEDIATION_STATUS_LABELS,
  SUBMISSION_STATUS_LABELS,
} from '../../shared/teacherAnalytics.ts';
import type { StudentHolisticImpactDto, TeacherStudentDetailDto } from '../../shared/types.ts';
import { IndividualInterventionImpactModal } from '../shared/IndividualInterventionImpactModal.tsx';
import { StudentFluencyAndWritingSection } from '../shared/StudentFluencyAndWritingSection.tsx';

interface StudentDiagnosticDrawerProps {
  organizationId: number;
  classroomId: number;
  studentId: number;
  canManageRemediation: boolean;
  onClose: () => void;
  onCreateRemediation: (studentId: number, prefillSkillId?: number) => void;
}

export function StudentDiagnosticDrawer({
  organizationId,
  classroomId,
  studentId,
  canManageRemediation,
  onClose,
  onCreateRemediation,
}: StudentDiagnosticDrawerProps) {
  const [detail, setDetail] = useState<TeacherStudentDetailDto | null>(null);
  const [holisticImpact, setHolisticImpact] = useState<StudentHolisticImpactDto | null>(null);
  const [showImpactModal, setShowImpactModal] = useState(false);
  const [adaptiveSessions, setAdaptiveSessions] = useState<
    AdaptiveDiagnosticHistoryItemClientDto[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setHolisticImpact(null);
    setShowImpactModal(false);
    Promise.all([
      apiClient.getTeacherStudentDetail(organizationId, classroomId, studentId),
      apiClient
        .getAdaptiveDiagnosticHistory({
          organizationId,
          studentProfileId: studentId,
        })
        .catch(() => ({ sessions: [] })),
      apiClient
        .getStudentHolisticImpact(organizationId, studentId)
        .catch(() => ({ impact: null })),
    ])
      .then(([res, adaptiveRes, holisticRes]) => {
        if (cancelled) return;
        setDetail(res.detail);
        setAdaptiveSessions(adaptiveRes.sessions);
        setHolisticImpact(holisticRes.impact);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذّر تحميل الملف التشخيصي للطالب.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [organizationId, classroomId, studentId]);

  const attentionMeta = detail
    ? ATTENTION_LEVEL_LABELS[detail.student.attentionLevel]
    : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/35" onClick={onClose} />
      <aside className="relative z-10 w-full max-w-2xl bg-white h-full flex flex-col border-r border-slate-200 shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              ملف التشخيص والإتقان الفردي
              {detail ? ` · ${detail.student.classroomName} · الصف ${detail.student.gradeLevel}` : ''}
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 truncate mt-0.5">
              {detail ? detail.student.fullName : 'جاري التحميل...'}
            </h2>
            {detail && attentionMeta && (
              <p
                className={`text-xs font-medium mt-1 ${
                  attentionMeta.tone === 'amber'
                    ? 'text-[#B45309]'
                    : attentionMeta.tone === 'emerald'
                    ? 'text-[#15803D]'
                    : attentionMeta.tone === 'azure'
                    ? 'text-[#0369A1]'
                    : 'text-slate-500'
                }`}
              >
                {attentionMeta.labelAr} · {detail.student.email}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {holisticImpact && (
              <button
                type="button"
                onClick={() => setShowImpactModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileBarChart2 className="w-3.5 h-3.5" />
                <span>بطاقة الأثر (A4)</span>
              </button>
            )}
            {detail && canManageRemediation && (
              <button
                type="button"
                onClick={() => onCreateRemediation(detail.student.studentId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#B45309] hover:bg-amber-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>خطة علاجية</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق الملف"
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-24 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
              {error}
            </div>
          ) : detail ? (
            <>
              {/* Student Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-[11px] text-slate-500">متوسط الإتقان</div>
                  <div className="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">
                    {detail.student.averageMasteryScore}%
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-[11px] text-slate-500">مهارات متحققة</div>
                  <div className="font-display text-xl font-bold text-[#15803D] tabular-nums mt-1">
                    {detail.student.verifiedSkillsCount}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-[11px] text-slate-500">إجمالي المحاولات</div>
                  <div className="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">
                    {detail.student.totalAttempts}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F7F9FA] border border-slate-200">
                  <div className="text-[11px] text-slate-500">دقة الإجابات</div>
                  <div className="font-display text-xl font-bold text-[#0369A1] tabular-nums mt-1">
                    {detail.student.overallAccuracy}%
                  </div>
                </div>
              </div>

              {/* Skills Mastery Breakdown */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-[#0F5C5C]" />
                    <span>سجل إتقان المهارات ({detail.masteryRecords.length})</span>
                  </h3>
                </div>

                {detail.masteryRecords.length === 0 ? (
                  <p className="text-xs text-slate-500 p-4 rounded-xl bg-[#F7F9FA] border border-slate-200">
                    لم يبدأ الطالب أي جلسات تدريبية بعد. يمكنك توجيه واجب مهاري للفصل لبدء القياس.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {detail.masteryRecords.map((m) => {
                      const st = MASTERY_STATUS_LABELS[m.verificationStatus];
                      const toneCls =
                        st.tone === 'emerald'
                          ? 'text-[#15803D]'
                          : st.tone === 'teal'
                          ? 'text-[#0F5C5C]'
                          : st.tone === 'amber'
                          ? 'text-[#B45309]'
                          : st.tone === 'azure'
                          ? 'text-[#0369A1]'
                          : 'text-slate-500';
                      return (
                        <div
                          key={m.skillId}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900">
                              <span className="font-mono text-[#0F5C5C] ml-1.5">{m.skillCode}</span>
                              {m.skillTitle}
                            </div>
                            <div className="text-slate-500 mt-0.5 tabular-nums">
                              {m.subjectNameAr} · {m.correctCount}/{m.attemptsCount} إجابة صحيحة ·
                              الثقة {m.confidenceLevel}%
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-left">
                              <div className="font-mono font-bold text-slate-900 tabular-nums">
                                {m.masteryScore}%
                              </div>
                              <div className={`text-[11px] font-medium ${toneCls}`}>
                                {st.shortAr}
                              </div>
                            </div>
                            {canManageRemediation && m.verificationStatus !== 'verified' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onCreateRemediation(detail.student.studentId, m.skillId)
                                }
                                className="px-2.5 py-1 text-[11px] font-medium text-[#B45309] bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md cursor-pointer"
                              >
                                علاج
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Remediation Plans */}
              <section className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-[#B45309]" />
                  <span>الخطط العلاجية ({detail.remediationPlans.length})</span>
                </h3>
                {detail.remediationPlans.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد خطط علاجية مسجلة لهذا الطالب.</p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {detail.remediationPlans.map((plan) => (
                      <div key={plan.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            <span className="font-mono text-[#0F5C5C] ml-1.5">
                              {plan.skillCode}
                            </span>
                            {plan.skillTitle}
                          </span>
                          <span className="font-medium text-slate-600">
                            {REMEDIATION_STATUS_LABELS[plan.status]?.labelAr ?? plan.status}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          نمط الخطأ:{' '}
                          <strong className="text-[#B45309]">
                            {ERROR_TYPE_LABELS[plan.triggerErrorType as ErrorType] ??
                              plan.triggerErrorType}
                          </strong>
                          {' · '}
                          بواسطة: {plan.assignedByName}
                          {plan.prerequisiteSkillCode &&
                            ` · المهارة السابقة: ${plan.prerequisiteSkillCode}`}
                        </div>
                        {plan.interventionNotes && (
                          <p className="text-slate-600 leading-relaxed pt-1">
                            {plan.interventionNotes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Oral Reading Fluency (WCPM) & Longitudinal Writing Portfolio */}
              {holisticImpact && (
                <StudentFluencyAndWritingSection impact={holisticImpact} compact />
              )}

              {/* Adaptive Diagnostic Root-Cause Map */}
              {adaptiveSessions[0]?.report && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <GitBranch className="w-4 h-4 text-[#0F5C5C]" />
                      <span>خريطة الفجوات الجذرية (التشخيص التكيفي)</span>
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      الدقة {adaptiveSessions[0].overallAccuracyPercent}%
                    </span>
                  </div>

                  {adaptiveSessions[0].report.rootCauseGaps.length === 0 ? (
                    <p className="text-xs text-[#15803D] bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
                      لم يرصد أحدث تشخيص تكيفي أي فجوات جذرية في المتطلبات السابقة.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {adaptiveSessions[0].report.rootCauseGaps.map((gap) => (
                        <div
                          key={`${gap.rootSkillId}-${gap.targetSkillId}`}
                          className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/50 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1 font-semibold text-slate-900">
                              <span className="text-[#BE123C]">الجذر: {gap.rootSkillTitle}</span>
                              {gap.rootSkillId !== gap.targetSkillId && (
                                <>
                                  <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
                                  <span>{gap.targetSkillTitle}</span>
                                </>
                              )}
                            </div>
                            {canManageRemediation && (
                              <button
                                type="button"
                                onClick={() =>
                                  onCreateRemediation(detail.student.studentId, gap.rootSkillId)
                                }
                                className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#B45309] hover:bg-amber-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                إسناد علاج للجذر
                              </button>
                            )}
                          </div>
                          <p className="text-slate-600 leading-relaxed">{gap.rationaleAr}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Assignments */}
              <section className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <ClipboardCheck className="w-4 h-4 text-[#0369A1]" />
                  <span>واجبات الفصل ({detail.assignments.length})</span>
                </h3>
                {detail.assignments.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد واجبات مسندة لهذا الفصل بعد.</p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {detail.assignments.map((a) => (
                      <div
                        key={a.assignmentId}
                        className="p-3.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{a.title}</div>
                          <div className="text-slate-500 tabular-nums">
                            {a.skillCode} · الهدف {a.targetMasteryScore}%
                          </div>
                        </div>
                        <div className="text-left shrink-0 tabular-nums">
                          <div className="font-semibold text-slate-900">
                            {a.achievedScore !== null ? `${a.achievedScore}%` : '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {SUBMISSION_STATUS_LABELS[a.submissionStatus]?.labelAr ??
                              a.submissionStatus}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Recent Student Responses */}
              <section className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  أحدث الإجابات وتشخيص الأخطاء ({detail.recentResponses.length})
                </h3>
                {detail.recentResponses.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد إجابات مسجلة بعد.</p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {detail.recentResponses.map((r) => (
                      <div key={r.id} className="p-3.5 text-xs flex items-start gap-2.5">
                        {r.isCorrect ? (
                          <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#0F5C5C] font-semibold">
                              {r.skillCode}
                            </span>
                            <span className="font-mono tabular-nums text-slate-600">
                              {r.scoreAwarded}% · تلميحات: {r.hintsUsedCount}
                            </span>
                          </div>
                          <p className="text-slate-800 line-clamp-2">{r.questionText}</p>
                          {r.errorType && (
                            <div className="text-[#B45309]">
                              الخطأ المشخّص:{' '}
                              {ERROR_TYPE_LABELS[r.errorType as ErrorType] ?? r.errorType}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>
      </aside>

      {showImpactModal && holisticImpact && (
        <IndividualInterventionImpactModal
          impact={holisticImpact}
          viewerRoleLabelAr="بوابة المعلم والإشراف"
          onClose={() => setShowImpactModal(false)}
        />
      )}
    </div>
  );
}
