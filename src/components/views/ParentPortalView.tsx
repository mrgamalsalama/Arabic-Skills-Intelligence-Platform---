import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Copy,
  FileBarChart2,
  HeartHandshake,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  MASAR_NORMS_DISCLAIMER_AR,
  type MasarParentChildReportDto,
  type MasarPrintableStudentReportDto,
} from '../../shared/masar.ts';
import { ROLE_METADATA } from '../../shared/rbac.ts';
import type {
  ParentChildSummaryDto,
  ParentPortalDashboardDto,
  StudentHolisticImpactDto,
} from '../../shared/types.ts';
import { MasarStudentA4ReportModal } from '../masar/MasarPrintableReportModal.tsx';
import { MasarGrowthGoalCard } from '../masar/MasarGrowthGoalCard.tsx';
import { ParentWeeklyDigestCard } from '../parent/ParentWeeklyDigestCard.tsx';
import { ParentHomeMicroActivitiesCard } from '../parent/ParentHomeMicroActivitiesCard.tsx';
import { IndividualInterventionImpactModal } from '../shared/IndividualInterventionImpactModal.tsx';
import { StudentFluencyAndWritingSection } from '../shared/StudentFluencyAndWritingSection.tsx';
import type { NavSection } from './OverviewView.tsx';

interface ParentPortalViewProps {
  onNavigate?: (section: NavSection) => void;
}

const SUBMISSION_STATUS_AR: Record<string, string> = {
  not_started: 'لم يبدأ بعد',
  in_progress: 'قيد التنفيذ',
  submitted: 'مُنجز ومُسلَّم',
  reviewed: 'تمت مراجعته من المعلم',
};

function formatDateAr(iso: string | null): string {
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

export function ParentPortalView({ onNavigate }: ParentPortalViewProps) {
  const { activeOrgId, activeOrgName, realRole, hasEffectiveActivePermission } = useAuth();
  const [dashboard, setDashboard] = useState<ParentPortalDashboardDto | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [masarChildren, setMasarChildren] = useState<MasarParentChildReportDto[]>([]);
  const [printableMasar, setPrintableMasar] = useState<MasarPrintableStudentReportDto | null>(null);
  const [loadingPrint, setLoadingPrint] = useState(false);
  const [holisticImpact, setHolisticImpact] = useState<StudentHolisticImpactDto | null>(null);
  const [showImpactModal, setShowImpactModal] = useState(false);

  const handleCopyCode = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((curr) => (curr === code ? null : curr)), 2000);
    }
  };

  const loadDashboard = useCallback(async () => {
    if (!activeOrgId) return;
    setLoading(true);
    setError(null);
    try {
      const [{ dashboard: data }, masarRes] = await Promise.all([
        apiClient.getParentPortalDashboard(activeOrgId),
        apiClient.getMasarParentReports(activeOrgId).catch(() => ({ children: [] })),
      ]);
      setDashboard(data);
      setMasarChildren(masarRes.children);
      setSelectedStudentId((prev) => {
        if (prev && data.children.some((c) => c.studentId === prev)) {
          return prev;
        }
        return data.children[0]?.studentId ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات بوابة ولي الأمر.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId]);

  const handlePrintChildMasar = async (attemptId: number) => {
    if (!activeOrgId) return;
    setLoadingPrint(true);
    try {
      const res = await apiClient.getMasarPrintableStudentReport(activeOrgId, attemptId);
      setPrintableMasar(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تجهيز تقرير مسار للطباعة.');
    } finally {
      setLoadingPrint(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const activeChild: ParentChildSummaryDto | null =
    dashboard?.children.find((c) => c.studentId === selectedStudentId) ??
    dashboard?.children[0] ??
    null;

  useEffect(() => {
    if (!activeOrgId || !activeChild?.studentId) {
      setHolisticImpact(null);
      return;
    }
    let cancelled = false;
    apiClient
      .getStudentHolisticImpact(activeOrgId, activeChild.studentId)
      .then((res) => {
        if (!cancelled) setHolisticImpact(res.impact);
      })
      .catch(() => {
        if (!cancelled) setHolisticImpact(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrgId, activeChild?.studentId]);

  if (!activeOrgId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
        يرجى اختيار المؤسسة التعليمية أولًا لعرض بوابة ولي الأمر.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            {dashboard?.organizationName ?? activeOrgName}
            {dashboard?.isAdminPreview
              ? ` · وضع معاينة (${ROLE_METADATA[realRole].shortAr})`
              : ' · بوابة ولي الأمر'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            متابعة تقدّم الأبناء وإتقان المهارات العربية
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            ملخص مطمئن وواضح يبرز المهارات التي أتقنها الابن بتحقق مستقل، والمهارات التي تحتاج إلى
            دعم منزلي هادئ، إلى جانب حالة الواجبات المدرسية الحالية.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDashboard()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors self-start md:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث التقرير</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
      ) : !dashboard || dashboard.children.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl">
          <div className="flex items-center gap-2.5 text-[#0F5C5C] mb-3">
            <UserCheck className="w-5 h-5" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              {dashboard?.isAdminPreview
                ? 'لا يوجد طلاب مسجلون في هذه المؤسسة بعد'
                : 'لا يوجد أبناء مرتبطون بحسابك حاليًا'}
            </h2>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed mb-5">
            {dashboard?.isAdminPreview
              ? 'يمكنك إضافة طلاب وأولياء أمور وربط كل طالب بولي أمره من صفحة الأعضاء والصلاحيات لتظهر بياناتهم هنا فورًا.'
              : 'لحماية خصوصية الطلاب، لا تظهر هنا إلا بيانات الأبناء المرتبطين بحسابك مباشرة. يرجى التواصل مع إدارة المدرسة لربط حسابك بأبنائك من قائمة الأعضاء والصلاحيات.'}
          </p>
          {dashboard?.isAdminPreview &&
            hasEffectiveActivePermission('org:manage_members') &&
            onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('members')}
                className="px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors cursor-pointer"
              >
                الانتقال إلى الأعضاء والصلاحيات
              </button>
            )}
        </section>
      ) : (
        <>
          {/* Child Selector Bar */}
          {dashboard.children.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {dashboard.children.map((child) => {
                const isSelected = child.studentId === activeChild?.studentId;
                return (
                  <button
                    key={child.studentId}
                    type="button"
                    onClick={() => setSelectedStudentId(child.studentId)}
                    className={`px-4 py-2.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {child.fullName} · الصف {child.gradeLevel}
                  </button>
                );
              })}
            </div>
          )}

          {activeChild && (
            <div className="space-y-6">
              {/* Student Identity Strip */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    {activeChild.fullName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    الصف {activeChild.gradeLevel}
                    {activeChild.classroomNames.length > 0
                      ? ` · الفصل: ${activeChild.classroomNames.join('، ')}`
                      : ' · غير مسكّن في فصل بعد'}
                    {activeChild.guardianName ? ` · ولي الأمر: ${activeChild.guardianName}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-xs text-slate-500 tabular-nums">
                    آخر نشاط تدريبي: {formatDateAr(activeChild.lastActivityAt)}
                  </div>
                  {holisticImpact && (
                    <button
                      type="button"
                      onClick={() => setShowImpactModal(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors cursor-pointer"
                    >
                      <FileBarChart2 className="w-4 h-4" />
                      <span>بطاقة قياس أثر التدخل الموحّدة (A4)</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Weekly Digest & 10-Minute Printable Home Support Plan */}
              <ParentWeeklyDigestCard
                organizationId={activeOrgId}
                studentId={activeChild.studentId}
              />

              {/* Actionable 10-Min Home Micro-Activities with Parent Check-Ins & Streak */}
              <ParentHomeMicroActivitiesCard
                organizationId={activeOrgId}
                studentId={activeChild.studentId}
              />

              {/* Oral Reading Fluency (WCPM) & Longitudinal Writing Portfolio */}
              {holisticImpact && <StudentFluencyAndWritingSection impact={holisticImpact} />}

              {/* 4 Encouraging KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>مهارات متقنة بتحقق مستقل</span>
                    <Award className="w-4 h-4 text-[#15803D]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
                    {activeChild.summary.verifiedCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    جاهزة للتحقق: {activeChild.summary.candidateCount} · قيد التقدم:{' '}
                    {activeChild.summary.inProgressCount}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>متوسط الإتقان العام</span>
                    <Sparkles className="w-4 h-4 text-[#0F5C5C]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {activeChild.summary.averageMasteryScore}%
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    دقة الإجابات: {activeChild.summary.overallAccuracy}% ({activeChild.summary.totalAttempts}{' '}
                    محاولة)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>الواجبات المدرسية المنجزة</span>
                    <ClipboardCheck className="w-4 h-4 text-[#0369A1]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {activeChild.summary.completedAssignmentsCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    بانتظار الإكمال: {activeChild.summary.pendingAssignmentsCount}
                    {activeChild.summary.overdueAssignmentsCount > 0
                      ? ` · متأخر: ${activeChild.summary.overdueAssignmentsCount}`
                      : ''}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs mb-3">
                    <span>مهارات تحتاج دعمًا وتأسيسًا</span>
                    <HeartHandshake className="w-4 h-4 text-[#B45309]" />
                  </div>
                  <div className="font-display text-2xl font-bold text-[#B45309] tabular-nums">
                    {activeChild.summary.foundationNeededCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    خطط دعم نشطة: {activeChild.summary.activeRemediationCount}
                  </div>
                </div>
              </div>

              {/* Verified Mastery Certificates & 5-Minute Diagnostic Summary */}
              <div className="grid lg:grid-cols-2 gap-6">
                {/* Latest Diagnostic Summary */}
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Target className="w-4 h-4 text-[#0369A1]" />
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        نتيجة الاختبار التشخيصي الأولي (٥ دقائق)
                      </h3>
                    </div>
                    {activeChild.latestDiagnostic && (
                      <span className="font-display text-lg font-bold text-[#0F5C5C] tabular-nums">
                        {activeChild.latestDiagnostic.overallScore}%
                      </span>
                    )}
                  </div>

                  {activeChild.latestDiagnostic ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                        <span className="text-[#15803D] font-semibold">
                          نقاط قوة: {activeChild.latestDiagnostic.strengthsCount}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#B45309] font-semibold">
                          فجوات ذات أولوية: {activeChild.latestDiagnostic.gapsCount}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>تاريخ التقييم: {formatDateAr(activeChild.latestDiagnostic.completedAt)}</span>
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200/80">
                        {activeChild.latestDiagnostic.summaryAr}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500 leading-relaxed">
                      لم يُكمل الابن الاختبار التشخيصي الأولي بعد. عند إتمامه خلال ٥ دقائق من مساحة
                      التدريب التكيفي ستظهر هنا خريطة نقاط القوة والفجوات اللغوية تلقائيًا.
                    </p>
                  )}
                </section>

                {/* Verified Unit Mastery Certificates */}
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        شهادات الإتقان الموثّقة ({activeChild.certificates?.length ?? 0})
                      </h3>
                    </div>
                  </div>

                  {activeChild.certificates && activeChild.certificates.length > 0 ? (
                    <div className="divide-y divide-slate-100">
                      {activeChild.certificates.map((cert) => (
                        <div
                          key={cert.certificateCode}
                          className="py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {cert.unitTitle}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              الإتقان: <strong className="text-[#15803D]">{cert.masteryScore}%</strong> ·
                              صدرت في {formatDateAr(cert.issuedAt)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(cert.certificateCode)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-medium text-[#0F5C5C] bg-teal-50/70 hover:bg-teal-100 border border-teal-200/80 rounded-lg shrink-0 cursor-pointer"
                            title="نسخ رمز التحقق"
                          >
                            {copiedCode === cert.certificateCode ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>تم النسخ</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{cert.certificateCode}</span>
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500 leading-relaxed">
                      بمجرد إتمام الابن لاختبار إتقان أي وحدة مهارية كاملة، ستصدر شهادة موثّقة برمز
                      تحقق فريد وتظهر هنا فورًا لإثبات الأثر التعليمي.
                    </p>
                  )}
                </section>
              </div>

              {/* Actionable Home Support Guidance */}
              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <div className="flex items-center gap-2 mb-3">
                  <HeartHandshake className="w-4 h-4 text-[#0F5C5C]" />
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    توصيات الدعم والتشجيع المنزلي
                  </h3>
                </div>
                <ul className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
                  {activeChild.homeSupportTips.map((tip, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80"
                    >
                      <span className="font-display font-bold text-[#0F5C5C] text-xs mt-0.5 tabular-nums">
                        {idx + 1}.
                      </span>
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Two-Column Breakdown: Verified Strengths vs Support Needed */}
              <div className="grid lg:grid-cols-2 gap-6">
                {/* Strengths & Verified Skills */}
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        نقاط القوة والإتقان المتحقق ({activeChild.verifiedSkills.length})
                      </h3>
                    </div>
                  </div>

                  {activeChild.verifiedSkills.length === 0 ? (
                    <p className="text-sm text-slate-500 leading-relaxed">
                      بمجرد إتمام الابن لاختبار التحقق المستقل دون تلميحات في أي مهارة، ستظهر هنا
                      كإنجاز موثّق.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activeChild.verifiedSkills.map((sk) => (
                        <div key={sk.skillId} className="py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {sk.skillTitle}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {sk.subjectNameAr} · تم التحقق في {formatDateAr(sk.verifiedAt)}
                            </div>
                          </div>
                          <div className="text-sm font-bold text-[#15803D] tabular-nums shrink-0">
                            {sk.masteryScore}%
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Skills Needing Foundation / Home Support */}
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#B45309]" />
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        مهارات تحتاج دعمًا وتأسيسًا ({activeChild.supportNeededSkills.length})
                      </h3>
                    </div>
                  </div>

                  {activeChild.supportNeededSkills.length === 0 ? (
                    <p className="text-sm text-slate-500 leading-relaxed">
                      لا توجد مهارات متعثرة حاليًا؛ يسير التقدّم بصورة مطمئنة ومنتظمة.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activeChild.supportNeededSkills.map((sk) => (
                        <div key={sk.skillId} className="py-3 space-y-1">
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-sm font-semibold text-slate-900">
                              {sk.skillTitle}
                            </div>
                            <div className="text-sm font-semibold text-[#B45309] tabular-nums shrink-0">
                              {sk.masteryScore}%
                            </div>
                          </div>
                          <div className="text-xs text-slate-500">
                            {sk.subjectNameAr}
                            {sk.prerequisiteSkillTitle
                              ? ` · يُنصح بمراجعة المهارة السابقة: ${sk.prerequisiteSkillTitle}`
                              : ' · يُنصح بجلسة تأسيس قصيرة وهادئة'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Active Classroom Assignments */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-5 sm:px-6 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-[#0369A1]" />
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      الواجبات المدرسية الحالية ({activeChild.assignments.length})
                    </h3>
                  </div>
                </div>

                {activeChild.assignments.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">
                    لا توجد واجبات مهارية نشطة مسندة لابنك حاليًا.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-right">
                      <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-3 font-medium">الواجب والمهارة</th>
                          <th className="px-6 py-3 font-medium">الفصل والمعلم</th>
                          <th className="px-6 py-3 font-medium">موعد التسليم</th>
                          <th className="px-6 py-3 font-medium">الحالة والدرجة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeChild.assignments.map((asg) => (
                          <tr key={asg.assignmentId} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3.5">
                              <div className="font-medium text-slate-900">{asg.title}</div>
                              <div className="text-xs text-slate-500 mt-0.5">{asg.skillTitle}</div>
                            </td>
                            <td className="px-6 py-3.5 text-xs text-slate-600">
                              {asg.classroomName} · {asg.teacherName}
                            </td>
                            <td className="px-6 py-3.5 text-xs tabular-nums">
                              <span
                                className={
                                  asg.isOverdue ? 'text-[#B45309] font-semibold' : 'text-slate-600'
                                }
                              >
                                {formatDateAr(asg.dueAt)}
                                {asg.isOverdue ? ' (متأخر)' : ''}
                              </span>
                            </td>
                            <td className="px-6 py-3.5 text-xs tabular-nums">
                              <span
                                className={
                                  asg.submissionStatus === 'submitted' ||
                                  asg.submissionStatus === 'reviewed'
                                    ? 'text-[#15803D] font-semibold'
                                    : 'text-slate-700'
                                }
                              >
                                {SUBMISSION_STATUS_AR[asg.submissionStatus] ?? asg.submissionStatus}
                              </span>
                              {asg.achievedScore !== null && (
                                <span className="text-slate-500"> · {asg.achievedScore}%</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* In-Progress Skills */}
              {activeChild.inProgressSkills.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <h3 className="font-display text-base font-semibold text-slate-900 mb-4">
                    مهارات يتدرّب عليها حاليًا ({activeChild.inProgressSkills.length})
                  </h3>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {activeChild.inProgressSkills.map((sk) => (
                      <div
                        key={sk.skillId}
                        className="p-4 rounded-lg bg-[#F7F9FA] border border-slate-200/80 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm font-semibold text-slate-900">{sk.skillTitle}</div>
                          <span className="text-xs font-bold text-[#0369A1] tabular-nums">
                            {sk.masteryScore}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0369A1] rounded-full"
                            style={{ width: `${Math.min(100, Math.max(0, sk.masteryScore))}%` }}
                          />
                        </div>
                        <div className="text-xs text-slate-500">
                          {sk.subjectNameAr} ·{' '}
                          {sk.verificationStatus === 'candidate'
                            ? 'جاهز لاختبار التحقق المستقل'
                            : `${sk.attemptsCount} محاولة تدريبية`}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Phase 2: Masar Adaptive Growth Report for Guardian + Official A4 Print */}
              {(() => {
                const childMasar = masarChildren.find(
                  (mc) => mc.studentProfileId === activeChild.studentId
                );
                const latest = childMasar?.latestCompletedAttempt ?? null;
                if (!latest) return null;
                return (
                  <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                      <div>
                        <div className="text-xs font-semibold text-[#0F5C5C] flex items-center gap-1.5">
                          <Compass className="w-4 h-4" />
                          <span>اختبارات مسار للنمو التكيفي (مقياس 140 – 260)</span>
                        </div>
                        <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">
                          بطاقة النمو المعياري — {latest.windowTitleAr}
                        </h3>
                      </div>
                      <button
                        type="button"
                        disabled={loadingPrint}
                        onClick={() => void handlePrintChildMasar(latest.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] disabled:bg-slate-300 text-white rounded-lg transition-colors"
                      >
                        <Printer className="w-4 h-4" />
                        <span>
                          {loadingPrint ? 'جاري التجهيز...' : 'طباعة تقرير مسار الرسمي (A4)'}
                        </span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="bg-[#F7F9FA] border border-slate-200 rounded-lg p-3.5">
                        <div className="text-slate-500">درجة مقياس مسار</div>
                        <div className="text-2xl font-extrabold text-[#0F5C5C] mt-1 tabular-nums">
                          {latest.finalScaleScore ?? latest.currentScaleScore}
                          <span className="text-xs font-normal text-slate-500 mr-1">
                            ± {latest.sem}
                          </span>
                        </div>
                      </div>
                      <div className="bg-[#F7F9FA] border border-slate-200 rounded-lg p-3.5">
                        <div className="text-slate-500">الرتبة المئينية للصف</div>
                        <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                          {latest.percentileRank !== null ? `${latest.percentileRank}%` : '—'}
                        </div>
                      </div>
                      <div className="bg-[#F7F9FA] border border-slate-200 rounded-lg p-3.5">
                        <div className="text-slate-500">النمو الملحوظ</div>
                        <div className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                          {latest.observedGrowth !== null
                            ? `${latest.observedGrowth >= 0 ? '+' : ''}${latest.observedGrowth}`
                            : 'قياس أول'}
                        </div>
                      </div>
                      <div className="bg-[#F7F9FA] border border-slate-200 rounded-lg p-3.5">
                        <div className="text-slate-500">التصنيف المعياري</div>
                        <div className="text-sm font-bold text-slate-900 mt-2">
                          {latest.achievementBandLabelAr || 'ضمن المتوسط'}
                        </div>
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                      {latest.domainScores.map((ds) => (
                        <div
                          key={ds.domainCode}
                          className="border border-slate-200 rounded-lg p-3 space-y-1"
                        >
                          <div className="font-semibold text-slate-800">{ds.labelAr}</div>
                          <div className="text-lg font-bold text-[#0F5C5C] tabular-nums">
                            {ds.score}
                          </div>
                        </div>
                      ))}
                    </div>

                    {latest.readySkills.length > 0 && (
                      <div className="pt-2 border-t border-slate-100">
                        <div className="text-xs font-bold text-slate-800 mb-2">
                          أهم المهارات المقترحة للدعم المنزلي الآن:
                        </div>
                        <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                          {latest.readySkills.slice(0, 4).map((sk) => (
                            <div
                              key={sk.skillId}
                              className="p-3 rounded-lg bg-[#F7F9FA] border border-slate-200/80"
                            >
                              <div className="font-bold text-slate-900">{sk.skillTitle}</div>
                              <div className="text-slate-600 mt-0.5">{sk.reasonAr}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Stage B: Growth Goal Projection & Home Support Commitment Card */}
                    <div className="pt-2">
                      <MasarGrowthGoalCard
                        organizationId={activeOrgId}
                        attemptId={latest.id}
                        viewerRole={dashboard.isAdminPreview ? 'staff' : 'parent'}
                        initialGoal={childMasar?.latestGoalPlan ?? null}
                        onGoalSaved={(updatedGoal) => {
                          setMasarChildren((prev) =>
                            prev.map((mc) =>
                              mc.studentProfileId === activeChild.studentId
                                ? { ...mc, latestGoalPlan: updatedGoal }
                                : mc
                            )
                          );
                        }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
                      {MASAR_NORMS_DISCLAIMER_AR}
                    </p>
                  </section>
                );
              })()}
            </div>
          )}
        </>
      )}

      {printableMasar && (
        <MasarStudentA4ReportModal
          report={printableMasar}
          onClose={() => setPrintableMasar(null)}
        />
      )}

      {showImpactModal && holisticImpact && (
        <IndividualInterventionImpactModal
          impact={holisticImpact}
          viewerRoleLabelAr="بوابة ولي الأمر"
          onClose={() => setShowImpactModal(false)}
        />
      )}
    </div>
  );
}
