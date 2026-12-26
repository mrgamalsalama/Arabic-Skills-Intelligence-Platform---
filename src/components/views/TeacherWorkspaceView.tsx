import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ClipboardList,
  Compass,
  Eye,
  GraduationCap,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import { ERROR_TYPE_LABELS, type ErrorType } from '../../shared/questions.ts';
import {
  ASSIGNMENT_STATUS_LABELS,
  ATTENTION_LEVEL_LABELS,
  formatArabicClassroomsCount,
  formatArabicStudentsCount,
  REMEDIATION_STATUS_LABELS,
  type RemediationStatus,
} from '../../shared/teacherAnalytics.ts';
import type {
  AiFeedbackItemDto,
  AssignmentSummaryDto,
  SkillSummaryDto,
  TeacherDashboardDto,
  TeacherRemediationPlanDto,
} from '../../shared/types.ts';
import { AiFeedbackRatingBar } from '../ai/AiFeedbackRatingBar.tsx';
import { AssignmentComposerModal } from '../teacher/AssignmentComposerModal.tsx';
import { AssignmentDetailDrawer } from '../teacher/AssignmentDetailDrawer.tsx';
import { RemediationModal } from '../teacher/RemediationModal.tsx';
import { StudentDiagnosticDrawer } from '../teacher/StudentDiagnosticDrawer.tsx';
import { DifferentiatedGroupingPanel } from '../teacher/DifferentiatedGroupingPanel.tsx';
import { ExamBlueprintBuilderPanel } from '../teacher/ExamBlueprintBuilderPanel.tsx';
import { WritingReviewPanel } from '../teacher/WritingReviewPanel.tsx';
import { EarlyWarningRadarPanel } from '../teacher/EarlyWarningRadarPanel.tsx';
import type { NavSection } from './OverviewView.tsx';

type TeacherTab = 'overview' | 'assignments' | 'intervention' | 'writing_review' | 'exams';
type InterventionSubTab = 'differentiated' | 'plans';

interface TeacherWorkspaceViewProps {
  onNavigate?: (section: NavSection) => void;
}

export function TeacherWorkspaceView({ onNavigate }: TeacherWorkspaceViewProps) {
  const { activeOrgId, activeRole, hasEffectiveActivePermission } = useAuth();

  const [activeTab, setActiveTab] = useState<TeacherTab>('overview');
  const [interventionSubTab, setInterventionSubTab] =
    useState<InterventionSubTab>('differentiated');
  const [selectedClassroomId, setSelectedClassroomId] = useState<number | null>(null);

  const [dashboard, setDashboard] = useState<TeacherDashboardDto | null>(null);
  const [assignments, setAssignments] = useState<AssignmentSummaryDto[]>([]);
  const [remediationPlans, setRemediationPlans] = useState<TeacherRemediationPlanDto[]>([]);
  const [skillsCatalog, setSkillsCatalog] = useState<SkillSummaryDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [studentQuery, setStudentQuery] = useState('');
  const [attentionFilter, setAttentionFilter] = useState<string>('all');
  const [assignmentStatusFilter, setAssignmentStatusFilter] = useState<string>('all');
  const [remediationStatusFilter, setRemediationStatusFilter] = useState<string>('all');

  // Interactive drawers & modals
  const [selectedStudent, setSelectedStudent] = useState<{
    classroomId: number;
    studentId: number;
  } | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerPrefillSkillId, setComposerPrefillSkillId] = useState<number | null>(null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<number | null>(null);
  const [remediationModalOpen, setRemediationModalOpen] = useState(false);
  const [remediationPrefill, setRemediationPrefill] = useState<{
    studentId: number | null;
    skillId: number | null;
  }>({ studentId: null, skillId: null });
  const [busyPlanId, setBusyPlanId] = useState<number | null>(null);

  // Phase 7: AI Classroom Diagnostic Summary
  const [aiSummaryBusy, setAiSummaryBusy] = useState(false);
  const [aiSummaryError, setAiSummaryError] = useState<string | null>(null);
  const [aiSummaryResult, setAiSummaryResult] = useState<{
    classroomName: string;
    feedback: AiFeedbackItemDto;
  } | null>(null);

  const isOrgSupervisoryRole =
    activeRole === 'platform_super_admin' ||
    activeRole === 'organization_admin' ||
    activeRole === 'academic_supervisor';

  const canManageClassrooms = hasEffectiveActivePermission('org:manage_classrooms');

  const canMutateAssignments =
    activeRole === 'platform_super_admin' ||
    activeRole === 'organization_admin' ||
    activeRole === 'teacher';

  const canManageRemediation =
    canMutateAssignments || activeRole === 'academic_supervisor';

  const loadWorkspaceData = useCallback(async () => {
    if (activeOrgId === null) {
      setDashboard(null);
      setAssignments([]);
      setRemediationPlans([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [dashRes, assignRes, remRes, skillsRes] = await Promise.all([
        apiClient.getTeacherDashboard(activeOrgId, selectedClassroomId),
        apiClient.listAssignments(activeOrgId, {
          classroomId: selectedClassroomId,
          status: assignmentStatusFilter,
        }),
        apiClient.listRemediationPlans(activeOrgId, {
          classroomId: selectedClassroomId,
          status: remediationStatusFilter,
        }),
        apiClient.listSkills({ status: 'published' }),
      ]);

      setDashboard(dashRes.dashboard);
      setAssignments(assignRes.assignments);
      setRemediationPlans(remRes.plans);
      setSkillsCatalog(skillsRes.skills);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات لوحة المعلم.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, selectedClassroomId, assignmentStatusFilter, remediationStatusFilter]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Reset classroom filter & AI summary when switching organization
  useEffect(() => {
    setSelectedClassroomId(null);
    setAiSummaryResult(null);
    setAiSummaryError(null);
  }, [activeOrgId]);

  const handleGenerateAiClassroomSummary = async () => {
    if (activeOrgId === null || !dashboard || dashboard.classrooms.length === 0) return;
    const targetClassroomId = selectedClassroomId ?? dashboard.classrooms[0].id;
    setAiSummaryBusy(true);
    setAiSummaryError(null);
    try {
      const res = await apiClient.generateTeacherClassroomSummary({
        organizationId: activeOrgId,
        classroomId: targetClassroomId,
      });
      setAiSummaryResult({
        classroomName: res.classroomName,
        feedback: res.feedback,
      });
    } catch (err) {
      setAiSummaryError(
        err instanceof Error ? err.message : 'تعذّر توليد الملخص الذكي للفصل حاليًا.'
      );
    } finally {
      setAiSummaryBusy(false);
    }
  };

  const handleOpenAssignmentComposer = (prefillSkillId: number | null = null) => {
    setComposerPrefillSkillId(prefillSkillId);
    setComposerOpen(true);
  };

  const handleOpenRemediationModal = (
    studentId: number | null = null,
    skillId: number | null = null
  ) => {
    setRemediationPrefill({ studentId, skillId });
    setRemediationModalOpen(true);
  };

  const handleUpdateRemediationStatus = async (planId: number, status: RemediationStatus) => {
    if (activeOrgId === null) return;
    setBusyPlanId(planId);
    setError(null);
    try {
      await apiClient.updateRemediationPlan(activeOrgId, planId, { status });
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث حالة الخطة العلاجية.');
    } finally {
      setBusyPlanId(null);
    }
  };

  if (activeOrgId === null) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
        <GraduationCap className="w-8 h-8 text-[#0F5C5C] mx-auto" />
        <h1 className="font-display text-lg font-bold text-slate-900">
          يرجى اختيار مؤسسة أو مدرسة نشطة
        </h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          اختر المدرسة من القائمة العلوية لعرض فصولها، ومتابعة إتقان الطلاب، وإدارة الواجبات
          والخطط العلاجية.
        </p>
      </div>
    );
  }

  const filteredStudents = (dashboard?.students ?? []).filter((st) => {
    if (attentionFilter !== 'all' && st.attentionLevel !== attentionFilter) return false;
    if (studentQuery.trim()) {
      const q = studentQuery.trim().toLowerCase();
      return (
        st.fullName.toLowerCase().includes(q) ||
        st.email.toLowerCase().includes(q) ||
        st.classroomName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const hasClassrooms = (dashboard?.classrooms.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Header + Classroom Filter + Primary Action */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {isOrgSupervisoryRole && dashboard?.scopeMode === 'organization_wide'
              ? 'نطاق الإشراف والمتابعة على مستوى المؤسسة'
              : 'مساحة المعلم المعزولة للفصول المسندة'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            لوحة المعلم والواجبات والخطط العلاجية
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            راقب إتقان طلابك على مستوى كل مهارة، واكتشف أنماط الأخطاء المتكررة في الفصل، وأسند
            واجبات مهارية وخططًا علاجية متزامنة تلقائيًا مع تدريب الطالب.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {hasClassrooms && (
            <select
              aria-label="تصفية حسب الفصل الدراسي"
              value={selectedClassroomId ?? ''}
              onChange={(e) =>
                setSelectedClassroomId(e.target.value ? Number(e.target.value) : null)
              }
              className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg"
            >
              <option value="">
                جميع الفصول ({dashboard?.classrooms.length ?? 0})
              </option>
              {dashboard?.classrooms.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} · الصف {cls.gradeLevel} (
                  {cls.studentCount === 0
                    ? 'بلا طلاب'
                    : formatArabicStudentsCount(cls.studentCount)}
                  )
                </option>
              ))}
            </select>
          )}

          {hasClassrooms && (
            <button
              type="button"
              disabled={aiSummaryBusy}
              onClick={() => void handleGenerateAiClassroomSummary()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{aiSummaryBusy ? 'جاري تحليل الفصل...' : 'ملخص ذكي لتوصيات الفصل'}</span>
            </button>
          )}

          {canMutateAssignments && hasClassrooms && (
            <button
              type="button"
              onClick={() => handleOpenAssignmentComposer(null)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إنشاء واجب مهاري</span>
            </button>
          )}
        </div>
      </div>

      {aiSummaryError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed"
        >
          {aiSummaryError}
        </div>
      )}

      {aiSummaryResult && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F5C5C]">
                <Sparkles className="w-4 h-4" />
                <span>توصية المرشد الذكي للفصل</span>
              </div>
              <h2 className="font-display text-base font-bold text-slate-900 mt-0.5">
                ملخص فجوات وخطة التدخل — {aiSummaryResult.classroomName}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setAiSummaryResult(null)}
              className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
              aria-label="إخفاء الملخص الذكي"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm text-slate-800 leading-8 whitespace-pre-wrap">
            {aiSummaryResult.feedback.responseText}
          </p>
          <AiFeedbackRatingBar
            feedback={aiSummaryResult.feedback}
            organizationId={activeOrgId}
            onUpdated={(updated) =>
              setAiSummaryResult((prev) => (prev ? { ...prev, feedback: updated } : null))
            }
          />
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
        >
          {error}
        </div>
      )}

      {/* KPI Strip */}
      {loading && !dashboard ? (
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
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => {
                if (dashboard.summary.studentsNeedingIntervention > 0 && hasClassrooms) {
                  setInterventionSubTab('differentiated');
                  setActiveTab('intervention');
                } else {
                  setActiveTab('overview');
                }
              }}
              className="text-right bg-white border border-slate-200 hover:border-[#0F5C5C] rounded-xl p-4 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>الطلاب والفصول المتابعة</span>
                <Users className="w-4 h-4 text-[#0F5C5C]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.studentsCount}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                في {formatArabicClassroomsCount(dashboard.summary.classroomsCount)} · يحتاج تأسيسًا:{' '}
                <strong className="text-[#B45309]">
                  {dashboard.summary.studentsNeedingIntervention}
                </strong>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="text-right bg-white border border-slate-200 hover:border-[#0F5C5C] rounded-xl p-4 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>متوسط إتقان الفصل</span>
                <Award className="w-4 h-4 text-[#15803D]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.studentsCount > 0 ? (
                  <span dir="ltr" className="inline-block">
                    {dashboard.summary.averageMasteryScore}%
                  </span>
                ) : (
                  '—'
                )}
              </div>
              <div className="text-xs text-emerald-700 mt-0.5 tabular-nums">
                مهارات متحققة مستقلة: {dashboard.summary.verifiedSkillsTotal}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('assignments')}
              className="text-right bg-white border border-slate-200 hover:border-[#0F5C5C] rounded-xl p-4 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>الواجبات النشطة والإنجاز</span>
                <ClipboardList className="w-4 h-4 text-[#0369A1]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.activeAssignmentsCount}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                نسبة تحقيق الهدف:{' '}
                {dashboard.summary.studentsCount > 0 &&
                dashboard.summary.activeAssignmentsCount > 0 ? (
                  <span dir="ltr" className="inline-block">
                    {dashboard.summary.assignmentCompletionRate}%
                  </span>
                ) : (
                  '—'
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setInterventionSubTab('plans');
                setActiveTab('intervention');
              }}
              className="text-right bg-white border border-slate-200 hover:border-[#0F5C5C] rounded-xl p-4 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>التدخل والخطط العلاجية</span>
                <Compass className="w-4 h-4 text-[#B45309]" />
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {dashboard.summary.activeRemediationPlansCount}
              </div>
              <div className="text-xs text-[#0F5C5C] mt-0.5 font-medium">
                افتح التجميع العلاجي والخطط ←
              </div>
            </button>
          </section>

          {/* Empty State if no classrooms exist yet */}
          {!hasClassrooms && (
            <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
              <GraduationCap className="w-9 h-9 text-[#0F5C5C] mx-auto" />
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  لا توجد فصول دراسية مرتبطة بهذا النطاق بعد
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {canManageClassrooms
                    ? 'لبدء متابعة إتقان الطلاب وتوجيه الواجبات المهارية، أنشئ فصلًا دراسيًا وسكّن الطلاب فيه من قسم «الفصول الدراسية»، وستظهر تحليلات الإتقان هنا تلقائيًا.'
                    : 'لم تُسند إليك فصول دراسية بعد. تواصل مع إدارة المدرسة لربطك بفصولك الدراسية وستظهر تحليلات طلابك هنا تلقائيًا.'}
                </p>
              </div>
              {canManageClassrooms && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('classrooms')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
                >
                  <span>الانتقال إلى إدارة الفصول الدراسية</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
            </section>
          )}

          {hasClassrooms && (
            <>
              {/* 5 Balanced Workspace Tabs */}
              <div
                role="tablist"
                aria-label="أقسام لوحة المعلم"
                className="grid grid-cols-2 lg:grid-cols-5 gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'overview'}
                  onClick={() => setActiveTab('overview')}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'overview'
                      ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  الفصول والطلاب ({dashboard.students.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'assignments'}
                  onClick={() => setActiveTab('assignments')}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'assignments'
                      ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  الواجبات المهارية ({assignments.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'intervention'}
                  onClick={() => setActiveTab('intervention')}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'intervention'
                      ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  التدخل والعلاج ({remediationPlans.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'writing_review'}
                  onClick={() => setActiveTab('writing_review')}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'writing_review'
                      ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  اعتماد الكتابة
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'exams'}
                  onClick={() => setActiveTab('exams')}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'exams'
                      ? 'bg-[#0F5C5C] border-[#0F5C5C] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  مولّد الاختبارات
                </button>
              </div>

              {/* TAB 1: CLASSROOM MASTERY & STUDENT RADAR */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Early Warning Radar Panel */}
                  <EarlyWarningRadarPanel
                    organizationId={activeOrgId}
                    classroomId={selectedClassroomId}
                    canManageRemediation={canManageRemediation}
                    onCreateRemediation={(studentProfileId, recommendedSkillId) =>
                      handleOpenRemediationModal(studentProfileId, recommendedSkillId)
                    }
                    onOpenStudent={(clsId, studentProfileId) =>
                      setSelectedStudent({
                        classroomId: clsId,
                        studentId: studentProfileId,
                      })
                    }
                  />

                  {/* Students Mastery Table */}
                  <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-base font-semibold text-slate-900">
                          رادار إتقان الطلاب وأولويات الدعم
                        </h2>
                        <p className="text-xs text-slate-500">
                          اضغط على أي طالب لاستعراض ملفه التشخيصي الكامل ومهاراته وأخطائه المتكررة.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="search"
                            value={studentQuery}
                            onChange={(e) => setStudentQuery(e.target.value)}
                            placeholder="بحث باسم الطالب..."
                            className="pr-8 pl-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white w-48"
                          />
                        </div>
                        <select
                          aria-label="تصفية حسب أولوية الدعم"
                          value={attentionFilter}
                          onChange={(e) => setAttentionFilter(e.target.value)}
                          className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="all">جميع الحالات</option>
                          <option value="needs_intervention">يحتاج تأسيسًا</option>
                          <option value="watch">يحتاج متابعة</option>
                          <option value="on_track">تقدّم متوازن</option>
                          <option value="not_started">لم يبدأ بعد</option>
                        </select>
                      </div>
                    </div>

                    {filteredStudents.length === 0 ? (
                      <div className="p-8 text-center space-y-2 text-xs text-slate-500">
                        <p>
                          {dashboard.students.length === 0
                            ? 'لا يوجد طلاب مسكّنون في الفصول المحددة بعد.'
                            : 'لا توجد نتائج مطابقة لمعايير التصفية الحالية.'}
                        </p>
                        {dashboard.students.length === 0 && canManageClassrooms && onNavigate ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('classrooms')}
                            className="inline-flex items-center gap-1 text-[#0F5C5C] font-semibold hover:underline cursor-pointer"
                          >
                            <span>تسكين طلاب في الفصل</span>
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                        ) : dashboard.students.length === 0 ? (
                          <p className="text-[11px] text-slate-400">
                            تواصل مع إدارة المدرسة لتسكين الطلاب في هذا الفصل.
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right">
                          <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="px-5 py-3 font-medium">الطالب والفصل</th>
                              <th className="px-3 py-3 font-medium">أولوية الدعم</th>
                              <th className="px-3 py-3 font-medium">متوسط الإتقان</th>
                              <th className="px-3 py-3 font-medium">متحققة / محاولات</th>
                              <th className="px-3 py-3 font-medium">الخطأ الأكثر تكرارًا</th>
                              <th className="px-5 py-3 font-medium text-left">إجراءات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredStudents.map((st) => {
                              const att = ATTENTION_LEVEL_LABELS[st.attentionLevel];
                              const attTone =
                                att.tone === 'amber'
                                  ? 'text-[#B45309]'
                                  : att.tone === 'emerald'
                                  ? 'text-[#15803D]'
                                  : att.tone === 'azure'
                                  ? 'text-[#0369A1]'
                                  : 'text-slate-500';
                              return (
                                <tr key={st.studentId} className="hover:bg-slate-50/70">
                                  <td className="px-5 py-3">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSelectedStudent({
                                          classroomId: st.classroomId,
                                          studentId: st.studentId,
                                        })
                                      }
                                      className="text-right cursor-pointer group"
                                    >
                                      <div className="font-semibold text-slate-900 group-hover:text-[#0F5C5C]">
                                        {st.fullName}
                                      </div>
                                      <div className="text-[11px] text-slate-500">
                                        {st.classroomName} · الصف {st.gradeLevel}
                                      </div>
                                    </button>
                                  </td>
                                  <td className={`px-3 py-3 font-semibold ${attTone}`}>
                                    {att.shortAr}
                                    {st.activeRemediationCount > 0 && (
                                      <span className="text-[11px] font-normal text-slate-500 block">
                                        {st.activeRemediationCount} خطة علاجية
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-3 font-mono tabular-nums">
                                    <span className="font-semibold text-slate-900">
                                      {st.averageMasteryScore}%
                                    </span>
                                    <span className="text-slate-400 mr-1.5">
                                      (دقة {st.overallAccuracy}%)
                                    </span>
                                  </td>
                                  <td className="px-3 py-3 font-mono tabular-nums text-slate-700">
                                    <strong className="text-[#15803D]">
                                      {st.verifiedSkillsCount}
                                    </strong>{' '}
                                    / {st.totalAttempts}
                                  </td>
                                  <td className="px-3 py-3 text-slate-600">
                                    {st.dominantErrorType
                                      ? ERROR_TYPE_LABELS[st.dominantErrorType as ErrorType] ??
                                        st.dominantErrorType
                                      : '—'}
                                  </td>
                                  <td className="px-5 py-3 text-left">
                                    <div className="inline-flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSelectedStudent({
                                            classroomId: st.classroomId,
                                            studentId: st.studentId,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 rounded-md cursor-pointer"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>التفاصيل</span>
                                      </button>
                                      {canManageRemediation && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenRemediationModal(st.studentId, null)
                                          }
                                          className="px-2.5 py-1 text-[11px] font-medium text-[#B45309] bg-amber-50 hover:bg-amber-100 rounded-md cursor-pointer"
                                        >
                                          خطة علاجية
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>

                  {/* Classroom Skill Gaps + Error Pattern Distribution */}
                  <div className="grid lg:grid-cols-12 gap-6">
                    {/* Skill Mastery Matrix */}
                    <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                        <div>
                          <h2 className="font-display text-base font-semibold text-slate-900">
                            مصفوفة المهارات والفجوات الجماعية في الفصل
                          </h2>
                          <p className="text-xs text-slate-500">
                            مرتّبة بالأولوية لإبراز المهارات التي تحتاج إلى مراجعة صفية أو واجب موجه
                          </p>
                        </div>
                      </div>

                      {dashboard.skillGaps.length === 0 ? (
                        <div className="p-6 text-xs text-slate-500 text-center">
                          ستظهر مصفوفة المهارات تلقائيًا بمجرد أن يبدأ طلاب الفصل التدريب التكيفي.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {dashboard.skillGaps.map((sk) => (
                            <div
                              key={sk.skillId}
                              className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="font-semibold text-slate-900">
                                  <span className="font-mono text-[#0F5C5C] ml-1.5">
                                    {sk.skillCode}
                                  </span>
                                  {sk.skillTitle}
                                </div>
                                <div className="text-slate-500 tabular-nums">
                                  {sk.subjectNameAr} · تدرّب: {sk.practicedStudentsCount} · متحقق:{' '}
                                  <strong className="text-[#15803D]">{sk.verifiedCount}</strong> ·
                                  تحتاج تأسيسًا:{' '}
                                  <strong className="text-[#B45309]">
                                    {sk.foundationNeededCount}
                                  </strong>
                                  {sk.dominantErrorType &&
                                    ` · الخطأ الغالب: ${
                                      ERROR_TYPE_LABELS[sk.dominantErrorType as ErrorType] ??
                                      sk.dominantErrorType
                                    }`}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-left">
                                  <div className="font-mono font-bold text-slate-900 tabular-nums">
                                    {sk.averageMasteryScore}%
                                  </div>
                                  <div
                                    className={`text-[11px] font-medium ${
                                      sk.needsGroupIntervention
                                        ? 'text-[#B45309]'
                                        : 'text-[#15803D]'
                                    }`}
                                  >
                                    {sk.needsGroupIntervention ? 'تحتاج دعمًا صفيًا' : 'أداء مستقر'}
                                  </div>
                                </div>

                                {canMutateAssignments && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAssignmentComposer(sk.skillId)}
                                    className="px-3 py-1.5 text-[11px] font-medium text-[#0F5C5C] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
                                  >
                                    إسناد واجب
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Recurring Error Pattern Radar */}
                    <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                      <div>
                        <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                          <span>أنماط الأخطاء اللغوية المتكررة</span>
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          تشخيص تجميعي يساعد المعلم على اختيار التمرين العلاجي الأدق.
                        </p>
                      </div>

                      {dashboard.errorPatterns.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4">
                          لا توجد أنماط أخطاء مسجلة في إجابات الفصل حتى الآن.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {dashboard.errorPatterns.slice(0, 6).map((ep) => {
                            const maxOcc = dashboard.errorPatterns[0]?.occurrences || 1;
                            const pct = Math.max(10, Math.round((ep.occurrences / maxOcc) * 100));
                            return (
                              <div key={ep.errorType} className="space-y-1 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-slate-800 truncate">
                                    {ERROR_TYPE_LABELS[ep.errorType as ErrorType] ?? ep.errorType}
                                  </span>
                                  <span className="font-mono text-slate-600 tabular-nums shrink-0">
                                    {ep.occurrences} خطأ · {ep.affectedStudentsCount} طالب
                                  </span>
                                </div>
                                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[#B45309]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                </div>
              )}

              {/* TAB 2: SKILL ASSIGNMENTS */}
              {activeTab === 'assignments' && (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        الواجبات المهارية للفصول
                      </h2>
                      <p className="text-xs text-slate-500">
                        كل واجب يرتبط بمهارة محددة ونسبة إتقان مستهدفة، وتتحدّث درجاته تلقائيًا عند
                        تدريب الطالب.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        aria-label="تصفية حالة الواجبات"
                        value={assignmentStatusFilter}
                        onChange={(e) => setAssignmentStatusFilter(e.target.value)}
                        className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="all">كل الحالات</option>
                        <option value="active">نشط للطلاب</option>
                        <option value="draft">مسودة</option>
                        <option value="closed">مغلق</option>
                      </select>

                      {canMutateAssignments && (
                        <button
                          type="button"
                          onClick={() => handleOpenAssignmentComposer(null)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>واجب جديد</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {assignments.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-800">
                          لا توجد واجبات مهارية مسجلة حاليًا
                        </p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          أنشئ أول واجب مهاري لأحد فصولك، وسيظهر مباشرةً للطلاب في مساحة التدريب
                          التكيفي مع تتبع فوري للإنجاز والإتقان.
                        </p>
                      </div>
                      {canMutateAssignments && (
                        <button
                          type="button"
                          onClick={() => handleOpenAssignmentComposer(null)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>إنشاء أول واجب مهاري</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {assignments.map((a) => {
                        const stMeta = ASSIGNMENT_STATUS_LABELS[a.status];
                        const stTone =
                          stMeta.tone === 'teal'
                            ? 'text-[#0F5C5C]'
                            : stMeta.tone === 'emerald'
                            ? 'text-[#15803D]'
                            : 'text-slate-500';
                        const completedCount = a.counts.submitted + a.counts.reviewed;

                        return (
                          <div
                            key={a.id}
                            className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/50"
                          >
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span className="font-mono font-semibold text-[#0F5C5C]">
                                  {a.skillCode}
                                </span>
                                <span>·</span>
                                <span>{a.classroomName}</span>
                                <span>·</span>
                                <span className={`font-semibold ${stTone}`}>{stMeta.labelAr}</span>
                                {a.dueAt && (
                                  <>
                                    <span>·</span>
                                    <span className="tabular-nums">
                                      الاستحقاق:{' '}
                                      {new Date(a.dueAt).toLocaleDateString('ar-SA')}
                                    </span>
                                  </>
                                )}
                              </div>

                              <h3 className="font-display text-base font-semibold text-slate-900">
                                {a.title}
                              </h3>
                              <p className="text-xs text-slate-600">
                                المهارة: {a.skillTitle} · الهدف المطلوب:{' '}
                                <strong className="font-mono tabular-nums text-slate-900">
                                  {a.targetMasteryScore}%
                                </strong>
                                {' · '}المعلم: {a.teacherName}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-5 shrink-0">
                              <div className="w-44 space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                                  <span>
                                    الإنجاز: <strong>{completedCount}</strong> /{' '}
                                    {a.counts.totalStudents}
                                  </span>
                                  <span className="font-mono font-semibold text-slate-900">
                                    {a.counts.completionRate}%
                                  </span>
                                </div>
                                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[#15803D]"
                                    style={{ width: `${a.counts.completionRate}%` }}
                                  />
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => setSelectedAssignmentId(a.id)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F5C5C] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>متابعة التسليمات</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* TAB 3: UNIFIED INTERVENTION (SMART DIFFERENTIATED GROUPING + INDIVIDUAL PLANS) */}
              {activeTab === 'intervention' && (
                <div className="space-y-5">
                  <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setInterventionSubTab('differentiated')}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        interventionSubTab === 'differentiated'
                          ? 'bg-[#0F5C5C] text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      التجميع العلاجي الذكي للمجموعات
                    </button>
                    <button
                      type="button"
                      onClick={() => setInterventionSubTab('plans')}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        interventionSubTab === 'plans'
                          ? 'bg-[#0F5C5C] text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      الخطط العلاجية الفردية ({remediationPlans.length})
                    </button>
                  </div>

                  {interventionSubTab === 'differentiated' ? (
                    <DifferentiatedGroupingPanel
                      organizationId={activeOrgId}
                      classrooms={dashboard.classrooms}
                      defaultClassroomId={selectedClassroomId}
                      skillsCatalog={skillsCatalog}
                      canDispatch={canManageRemediation}
                      onDispatched={() => void loadWorkspaceData()}
                    />
                  ) : (
                    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        الخطط العلاجية والتدخل التأسيسي
                      </h2>
                      <p className="text-xs text-slate-500">
                        تشمل الخطط التي يكتشفها النظام تلقائيًا من تكرار الأخطاء والخطط التي يضيفها
                        المعلم أو المشرف الأكاديمي.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        aria-label="تصفية حالة الخطط العلاجية"
                        value={remediationStatusFilter}
                        onChange={(e) => setRemediationStatusFilter(e.target.value)}
                        className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="all">كل الحالات</option>
                        <option value="active">مقترحة / نشطة</option>
                        <option value="in_progress">قيد التنفيذ</option>
                        <option value="completed">مكتملة بنجاح</option>
                        <option value="dismissed">مؤرشفة</option>
                      </select>

                      {canManageRemediation && dashboard.students.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenRemediationModal(null, null)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#B45309] hover:bg-amber-800 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>خطة علاجية جديدة</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {remediationPlans.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <Compass className="w-8 h-8 text-slate-400 mx-auto" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-800">
                          لا توجد خطط علاجية مطابقة للتصفية الحالية
                        </p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          عند تكرار نمط خطأ لدى أي طالب يُنشئ المحرك خطة تأسيسية تلقائيًا، ويمكنك
                          أيضًا إضافة خطة موجهة يدويًا لأي طالب في فصولك.
                        </p>
                      </div>
                      {canManageRemediation && dashboard.students.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenRemediationModal(null, null)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#B45309] hover:bg-amber-800 rounded-lg cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>إضافة خطة علاجية موجهة</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {remediationPlans.map((plan) => {
                        const rMeta = REMEDIATION_STATUS_LABELS[plan.status];
                        const rTone =
                          rMeta.tone === 'amber'
                            ? 'text-[#B45309]'
                            : rMeta.tone === 'azure'
                            ? 'text-[#0369A1]'
                            : rMeta.tone === 'emerald'
                            ? 'text-[#15803D]'
                            : 'text-slate-500';

                        return (
                          <div
                            key={plan.id}
                            className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                          >
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-slate-500">
                                <strong className="text-sm text-slate-900">
                                  {plan.studentName}
                                </strong>
                                {plan.classroomName && (
                                  <>
                                    <span>·</span>
                                    <span>{plan.classroomName}</span>
                                  </>
                                )}
                                <span>·</span>
                                <span className={`font-semibold ${rTone}`}>{rMeta.labelAr}</span>
                                <span>·</span>
                                <span>المصدر: {plan.assignedByName}</span>
                              </div>

                              <div className="text-slate-800">
                                <span className="font-mono font-semibold text-[#0F5C5C] ml-1.5">
                                  {plan.skillCode}
                                </span>
                                <span className="font-medium">{plan.skillTitle}</span>
                                {' · '}
                                <span className="text-[#B45309] font-medium">
                                  {ERROR_TYPE_LABELS[plan.triggerErrorType as ErrorType] ??
                                    plan.triggerErrorType}
                                </span>
                                {plan.prerequisiteSkillCode && (
                                  <span className="text-slate-600">
                                    {' '}
                                    · المهارة السابقة: {plan.prerequisiteSkillCode} (
                                    {plan.prerequisiteSkillTitle})
                                  </span>
                                )}
                              </div>

                              {plan.interventionNotes && (
                                <p className="text-slate-600 leading-relaxed">
                                  {plan.interventionNotes}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-4 shrink-0">
                              <div className="text-left font-mono tabular-nums text-[11px] text-slate-600">
                                <div>
                                  قبل التدخل: <strong>{plan.preScore ?? 0}%</strong>
                                </div>
                                <div>
                                  الإتقان الحالي:{' '}
                                  <strong className="text-slate-900">
                                    {plan.currentMasteryScore}%
                                  </strong>
                                </div>
                              </div>

                              {canManageRemediation && (
                                <div className="flex items-center gap-1.5">
                                  {plan.status === 'active' && (
                                    <button
                                      type="button"
                                      disabled={busyPlanId === plan.id}
                                      onClick={() =>
                                        void handleUpdateRemediationStatus(plan.id, 'in_progress')
                                      }
                                      className="px-2.5 py-1.5 font-medium text-[#0369A1] bg-sky-50 hover:bg-sky-100 rounded-md cursor-pointer disabled:opacity-50"
                                    >
                                      بدء التنفيذ
                                    </button>
                                  )}
                                  {(plan.status === 'active' || plan.status === 'in_progress') && (
                                    <button
                                      type="button"
                                      disabled={busyPlanId === plan.id}
                                      onClick={() =>
                                        void handleUpdateRemediationStatus(plan.id, 'completed')
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-white bg-[#15803D] hover:bg-emerald-800 rounded-md cursor-pointer disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>إكمال</span>
                                    </button>
                                  )}
                                  {plan.status !== 'dismissed' && plan.status !== 'completed' && (
                                    <button
                                      type="button"
                                      disabled={busyPlanId === plan.id}
                                      onClick={() =>
                                        void handleUpdateRemediationStatus(plan.id, 'dismissed')
                                      }
                                      className="px-2.5 py-1.5 font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50"
                                    >
                                      أرشفة
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                    </section>
                  )}
                </div>
              )}

              {/* TAB 4: WRITING RUBRIC REVIEW & TEACHER APPROVAL */}
              {activeTab === 'writing_review' && (
                <WritingReviewPanel organizationId={activeOrgId} />
              )}

              {/* TAB 5: TABLE-OF-SPECIFICATIONS EXAM BLUEPRINT BUILDER */}
              {activeTab === 'exams' && (
                <ExamBlueprintBuilderPanel
                  organizationId={activeOrgId}
                  classrooms={dashboard.classrooms}
                  defaultClassroomId={selectedClassroomId}
                  canAssignDigitally={canMutateAssignments}
                  onAssigned={() => void loadWorkspaceData()}
                />
              )}
            </>
          )}
        </>
      ) : null}

      {/* Drawers & Modals */}
      {selectedStudent && activeOrgId !== null && (
        <StudentDiagnosticDrawer
          organizationId={activeOrgId}
          classroomId={selectedStudent.classroomId}
          studentId={selectedStudent.studentId}
          canManageRemediation={canManageRemediation}
          onClose={() => setSelectedStudent(null)}
          onCreateRemediation={(studentId, skillId) => {
            setSelectedStudent(null);
            handleOpenRemediationModal(studentId, skillId ?? null);
          }}
        />
      )}

      {composerOpen && activeOrgId !== null && dashboard && (
        <AssignmentComposerModal
          organizationId={activeOrgId}
          classrooms={dashboard.classrooms}
          skills={skillsCatalog}
          defaultClassroomId={selectedClassroomId ?? dashboard.classrooms[0]?.id ?? null}
          defaultSkillId={composerPrefillSkillId}
          onClose={() => setComposerOpen(false)}
          onCreated={() => {
            setComposerOpen(false);
            setActiveTab('assignments');
            void loadWorkspaceData();
          }}
        />
      )}

      {selectedAssignmentId !== null && activeOrgId !== null && (
        <AssignmentDetailDrawer
          organizationId={activeOrgId}
          assignmentId={selectedAssignmentId}
          canMutate={canMutateAssignments}
          onClose={() => setSelectedAssignmentId(null)}
          onUpdated={() => void loadWorkspaceData()}
        />
      )}

      {remediationModalOpen && activeOrgId !== null && dashboard && (
        <RemediationModal
          organizationId={activeOrgId}
          students={dashboard.students}
          skills={skillsCatalog}
          defaultStudentId={remediationPrefill.studentId}
          defaultSkillId={remediationPrefill.skillId}
          onClose={() => setRemediationModalOpen(false)}
          onCreated={() => {
            setRemediationModalOpen(false);
            setInterventionSubTab('plans');
            setActiveTab('intervention');
            void loadWorkspaceData();
          }}
        />
      )}
    </div>
  );
}
