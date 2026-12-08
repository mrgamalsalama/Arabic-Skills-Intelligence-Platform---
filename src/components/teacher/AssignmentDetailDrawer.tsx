import { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Lock, Play, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import { MASTERY_STATUS_LABELS } from '../../shared/mastery.ts';
import {
  ASSIGNMENT_STATUS_LABELS,
  SUBMISSION_STATUS_LABELS,
} from '../../shared/teacherAnalytics.ts';
import type { AssignmentDetailDto } from '../../shared/types.ts';

interface AssignmentDetailDrawerProps {
  organizationId: number;
  assignmentId: number;
  canMutate: boolean;
  onClose: () => void;
  onUpdated: () => void;
}

export function AssignmentDetailDrawer({
  organizationId,
  assignmentId,
  canMutate,
  onClose,
  onUpdated,
}: AssignmentDetailDrawerProps) {
  const [detail, setDetail] = useState<AssignmentDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getAssignmentDetail(organizationId, assignmentId);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل تسليمات الواجب.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, assignmentId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleMarkReviewed = async (submissionId: number) => {
    setBusyId(submissionId);
    setError(null);
    try {
      await apiClient.markAssignmentSubmissionReviewed(organizationId, assignmentId, submissionId);
      await loadDetail();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر اعتماد مراجعة التسليم.');
    } finally {
      setBusyId(null);
    }
  };

  const handleChangeAssignmentStatus = async (nextStatus: 'active' | 'closed') => {
    setUpdatingStatus(true);
    setError(null);
    try {
      await apiClient.updateAssignment(organizationId, assignmentId, { status: nextStatus });
      await loadDetail();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث حالة الواجب.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/35" onClick={onClose} />
      <aside className="relative z-10 w-full max-w-2xl bg-white h-full flex flex-col border-r border-slate-200 shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            {detail && (
              <p className="text-xs text-slate-500">
                {detail.assignment.classroomName} · {detail.assignment.skillCode} ·{' '}
                {ASSIGNMENT_STATUS_LABELS[detail.assignment.status]?.labelAr}
              </p>
            )}
            <h2 className="font-display text-lg font-bold text-slate-900 truncate mt-0.5">
              {detail ? detail.assignment.title : 'تفاصيل الواجب والتسليمات'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {detail && canMutate && detail.assignment.status !== 'active' && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => void handleChangeAssignmentStatus('active')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>تفعيل للطلاب</span>
              </button>
            )}
            {detail && canMutate && detail.assignment.status === 'active' && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => void handleChangeAssignmentStatus('closed')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>إغلاق الواجب</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : detail ? (
            <>
              {/* Assignment Metadata */}
              <div className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 tabular-nums">
                  <span>
                    المهارة: <strong className="text-slate-900">{detail.assignment.skillTitle}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    الهدف: <strong className="text-[#0F5C5C]">{detail.assignment.targetMasteryScore}%</strong>
                  </span>
                  <span>·</span>
                  <span>
                    نسبة الإنجاز: <strong>{detail.assignment.counts.completionRate}%</strong>
                  </span>
                  <span>·</span>
                  <span>
                    متوسط الدرجة: <strong>{detail.assignment.counts.averageScore}%</strong>
                  </span>
                </div>
                {detail.assignment.instructions && (
                  <p className="text-slate-600 leading-relaxed pt-1 border-t border-slate-200/70">
                    {detail.assignment.instructions}
                  </p>
                )}
              </div>

              {/* Submissions Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-[#F7F9FA] border-b border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">
                    متابعة طلاب الفصل ({detail.submissions.length})
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    أتمّوا الهدف: {detail.assignment.counts.submitted + detail.assignment.counts.reviewed} /{' '}
                    {detail.assignment.counts.totalStudents}
                  </span>
                </div>

                {detail.submissions.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    لا يوجد طلاب مسكّنون في هذا الفصل حتى الآن. أضف طلابًا من قسم «الفصول الدراسية».
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">الطالب</th>
                          <th className="px-3 py-2.5 font-medium">الحالة</th>
                          <th className="px-3 py-2.5 font-medium">درجة الواجب</th>
                          <th className="px-3 py-2.5 font-medium">إتقان المهارة</th>
                          {canMutate && <th className="px-4 py-2.5 font-medium text-left">إجراء</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.submissions.map((sub) => {
                          const subMeta = SUBMISSION_STATUS_LABELS[sub.status];
                          const statusTone =
                            subMeta.tone === 'emerald'
                              ? 'text-[#15803D]'
                              : subMeta.tone === 'teal'
                              ? 'text-[#0F5C5C]'
                              : subMeta.tone === 'azure'
                              ? 'text-[#0369A1]'
                              : 'text-slate-500';
                          const masteryMeta = MASTERY_STATUS_LABELS[sub.verificationStatus];

                          return (
                            <tr key={sub.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3">
                                <div className="font-medium text-slate-900">{sub.studentName}</div>
                                <div className="text-[11px] text-slate-500">{sub.studentEmail}</div>
                              </td>
                              <td className={`px-3 py-3 font-medium ${statusTone}`}>
                                {subMeta.labelAr}
                              </td>
                              <td className="px-3 py-3 font-mono tabular-nums text-slate-900">
                                {sub.achievedScore !== null ? `${sub.achievedScore}%` : '—'}
                              </td>
                              <td className="px-3 py-3 tabular-nums">
                                <span className="font-mono text-slate-900">
                                  {sub.currentSkillMasteryScore}%
                                </span>
                                <span className="text-slate-400 mr-1.5">
                                  ({masteryMeta.shortAr})
                                </span>
                              </td>
                              {canMutate && (
                                <td className="px-4 py-3 text-left">
                                  {sub.status !== 'reviewed' ? (
                                    <button
                                      type="button"
                                      disabled={busyId === sub.id}
                                      onClick={() => void handleMarkReviewed(sub.id)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 rounded-md cursor-pointer disabled:opacity-50"
                                    >
                                      <CheckCheck className="w-3.5 h-3.5" />
                                      <span>اعتماد</span>
                                    </button>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">معتمد</span>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
