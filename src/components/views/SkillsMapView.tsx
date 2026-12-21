import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Plus,
  Search,
  Table2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import {
  COGNITIVE_LEVEL_LABELS,
  GRAMMAR_TIERS,
  GRAMMAR_TIER_LABELS,
  PUBLISH_STATUSES,
  PUBLISH_STATUS_LABELS,
  TRACK_LABELS,
  TRACK_TYPES,
  type CognitiveLevel,
  type GrammarTier,
  type PublishStatus,
  type TrackType,
} from '../../shared/skills.ts';
import {
  SKILL_READINESS_LABELS,
  SKILL_READY_MIN_QUESTIONS,
  classifySkillReadiness,
  sanitizeSpreadsheetCell,
  type SkillReadinessStatus,
} from '../../shared/skillsGraph.ts';
import type {
  SkillDetailDto,
  SkillGraphEdgeDto,
  SkillsDomainSummaryDto,
  SkillsGraphReadinessSummaryDto,
  SkillSummaryDto,
} from '../../shared/types.ts';
import { SkillDetailDrawer } from '../skills/SkillDetailDrawer.tsx';
import { SkillEditorModal } from '../skills/SkillEditorModal.tsx';
import { SkillsDependencyGraph } from '../skills/SkillsDependencyGraph.tsx';
import { SkillsExcelImportModal } from '../skills/SkillsExcelImportModal.tsx';

interface SkillsMapViewProps {
  initialSubjectFilter?: string;
  onOpenSkillQuestions?: (skillId: number) => void;
  onStartSkillPractice?: (skillId: number) => void;
}

type ViewMode = 'graph' | 'table';
type ReadinessFilter = 'all' | SkillReadinessStatus;

const READINESS_TEXT_TONE: Record<SkillReadinessStatus, string> = {
  ready: 'text-emerald-700',
  needs_questions: 'text-amber-700',
  empty: 'text-slate-500',
};

export function SkillsMapView({
  initialSubjectFilter = 'all',
  onOpenSkillQuestions,
  onStartSkillPractice,
}: SkillsMapViewProps) {
  const { subjects, hasEffectiveActivePermission } = useAuth();

  const canManageSkills = hasEffectiveActivePermission('platform:manage_central_content');
  const canReviewSkills =
    canManageSkills || hasEffectiveActivePermission('academic:review_content');
  // Academic Supervisors & Platform Super Admin can author/propose skills, edit, link prerequisites, and import/export Excel
  const canAuthorSkills = canManageSkills || canReviewSkills;

  // View mode & Filters
  const [viewMode, setViewMode] = useState<ViewMode>('graph');
  const [subjectFilter, setSubjectFilter] = useState(initialSubjectFilter);
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [trackFilter, setTrackFilter] = useState<string>('all');
  const [grammarTierFilter, setGrammarTierFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [readinessFilter, setReadinessFilter] = useState<ReadinessFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Data state
  const [summary, setSummary] = useState<SkillsDomainSummaryDto | null>(null);
  const [readinessSummary, setReadinessSummary] =
    useState<SkillsGraphReadinessSummaryDto | null>(null);
  const [skills, setSkills] = useState<SkillSummaryDto[]>([]);
  const [allSkillsForLinking, setAllSkillsForLinking] = useState<SkillSummaryDto[]>([]);
  const [graphEdges, setGraphEdges] = useState<SkillGraphEdgeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals / Drawer
  const [activeSkillDetail, setActiveSkillDetail] = useState<SkillDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editorSkill, setEditorSkill] = useState<SkillDetailDto | null | undefined>(undefined);
  const [showImportModal, setShowImportModal] = useState(false);

  useEffect(() => {
    setSubjectFilter(initialSubjectFilter);
  }, [initialSubjectFilter]);

  const loadSummaryAndGraph = useCallback(async () => {
    try {
      const [sumRes, graphRes] = await Promise.all([
        apiClient.getSkillsSummary(),
        apiClient.getSkillsGraph(),
      ]);
      setSummary(sumRes.summary);
      setAllSkillsForLinking(graphRes.skills);
      setGraphEdges(graphRes.edges);
      setReadinessSummary(graphRes.readinessSummary);
    } catch (err) {
      console.error('Failed to load skills summary/graph:', err);
    }
  }, []);

  const loadFilteredSkills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listSkills({
        subject: subjectFilter,
        grade: gradeFilter === 'all' ? undefined : Number(gradeFilter),
        track: trackFilter,
        grammarTier: trackFilter === 'graded_grammar' ? grammarTierFilter : undefined,
        status: canReviewSkills ? statusFilter : undefined,
        q: searchQuery,
      });
      setSkills(res.skills);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل خريطة المهارات.');
    } finally {
      setLoading(false);
    }
  }, [
    subjectFilter,
    gradeFilter,
    trackFilter,
    grammarTierFilter,
    statusFilter,
    searchQuery,
    canReviewSkills,
  ]);

  useEffect(() => {
    void loadSummaryAndGraph();
  }, [loadSummaryAndGraph]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadFilteredSkills();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadFilteredSkills]);

  const displayedSkills = useMemo(() => {
    if (readinessFilter === 'all') return skills;
    return skills.filter((s) => {
      const status =
        s.readinessStatus ?? classifySkillReadiness(s.publishedQuestionCount ?? s.questionCount);
      return status === readinessFilter;
    });
  }, [skills, readinessFilter]);

  const handleInspectSkill = async (skillId: number) => {
    setLoadingDetail(true);
    try {
      const res = await apiClient.getSkillDetail(skillId);
      setActiveSkillDetail(res.skill);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر فتح تفاصيل المهارة.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSkillMutated = (updated: SkillDetailDto) => {
    if (activeSkillDetail && activeSkillDetail.id === updated.id) {
      setActiveSkillDetail(updated);
    }
    setEditorSkill(undefined);
    void loadSummaryAndGraph();
    void loadFilteredSkills();
  };

  const handleExportExcel = () => {
    const codeById = new Map(allSkillsForLinking.map((s) => [s.id, s.skillCode]));
    const prereqsBySkillId = new Map<number, string[]>();
    for (const e of graphEdges) {
      const pCode = codeById.get(e.prerequisiteSkillId);
      if (!pCode) continue;
      const list = prereqsBySkillId.get(e.skillId) ?? [];
      list.push(pCode);
      prereqsBySkillId.set(e.skillId, list);
    }

    const exportRows = displayedSkills.map((sk) => {
      const published = sk.publishedQuestionCount ?? sk.questionCount ?? 0;
      const readiness = sk.readinessStatus ?? classifySkillReadiness(published);
      return {
        'رمز المجال': sanitizeSpreadsheetCell(sk.subjectCode),
        المجال: sanitizeSpreadsheetCell(sk.subjectNameAr),
        'رمز المهارة': sanitizeSpreadsheetCell(sk.skillCode),
        'اسم المهارة': sanitizeSpreadsheetCell(sk.title),
        الوحدة: sanitizeSpreadsheetCell(sk.unitTitle ?? ''),
        الوصف: sanitizeSpreadsheetCell(sk.description),
        'الصف الأدنى': sk.minGrade,
        'الصف الأعلى': sk.maxGrade,
        'المستوى المعرفي': sanitizeSpreadsheetCell(
          COGNITIVE_LEVEL_LABELS[sk.cognitiveLevel as CognitiveLevel] ?? sk.cognitiveLevel
        ),
        المسار: sanitizeSpreadsheetCell(
          TRACK_LABELS[sk.trackType as TrackType]?.shortAr ?? sk.trackType
        ),
        'مستوى النحو': sanitizeSpreadsheetCell(
          sk.grammarTier ? (GRAMMAR_TIER_LABELS[sk.grammarTier as GrammarTier] ?? sk.grammarTier) : ''
        ),
        'حالة النشر': sanitizeSpreadsheetCell(
          PUBLISH_STATUS_LABELS[sk.publishStatus as PublishStatus] ?? sk.publishStatus
        ),
        'الأسئلة المعتمدة': published,
        'إجمالي الأسئلة': sk.questionCount,
        'جاهزية المهارة': sanitizeSpreadsheetCell(SKILL_READINESS_LABELS[readiness].labelAr),
        'المتطلبات السابقة': sanitizeSpreadsheetCell((prereqsBySkillId.get(sk.id) ?? []).join(' | ')),
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'خريطة_المهارات');

    const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([arrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const scopeSuffix = subjectFilter === 'all' ? 'الكل' : subjectFilter;
    link.download = `خريطة_المهارات_العربية_${scopeSuffix}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            النظام المركزي للمهارات اللغوية · الصفوف ١–١٢
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            خريطة المهارات العربية
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            مهارات لغوية دقيقة قابلة للقياس، مرتبطة بشجرة متطلبات سابقة ولاحقة وجاهزية فورية لبنك
            الأسئلة عبر المجالات الثمانية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {displayedSkills.length > 0 && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0F5C5C]" />
              <span>تصدير إكسل</span>
            </button>
          )}

          {canAuthorSkills && (
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>استيراد إكسل</span>
            </button>
          )}

          {canAuthorSkills && (
            <button
              type="button"
              onClick={() => setEditorSkill(null)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{canManageSkills ? 'إضافة مهارة جديدة' : 'اقتراح مهارة جديدة'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Summary & Readiness Strip */}
      {summary && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>إجمالي المهارات</span>
              <BookOpen className="w-4 h-4 text-[#0F5C5C]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.total}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              منشورة: {summary.totals.published}
              {canReviewSkills ? ` · مراجعة: ${summary.totals.inReview}` : ' · ٨ مجالات لغوية'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>الجاهزية التدريبية للأسئلة</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {readinessSummary ? readinessSummary.readyCount : summary.totals.published}
              <span className="text-xs font-normal text-slate-500 mr-1.5">مهارة جاهزة (≥٥)</span>
            </div>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {readinessSummary
                ? `تحتاج تعزيزًا: ${readinessSummary.needsQuestionsCount} · فارغة: ${readinessSummary.emptyCount}`
                : 'جاري احتساب تغطية الأسئلة...'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>روابط شجرة المتطلبات</span>
              <GitBranch className="w-4 h-4 text-[#0369A1]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.prerequisiteLinks}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {readinessSummary
                ? `شجرة خالية من الحلقات · مستقلة: ${readinessSummary.orphanCount}`
                : 'شجرة متطلبات خالية من الحلقات'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>تغطية المسارات الثلاثة</span>
              <Layers className="w-4 h-4 text-slate-600" />
            </div>
            <div className="text-xs text-slate-700 space-y-1 tabular-nums">
              {summary.byTrack.map((tr) => (
                <div key={tr.trackType} className="flex items-center justify-between">
                  <span>{TRACK_LABELS[tr.trackType as TrackType]?.shortAr ?? tr.trackType}</span>
                  <span className="font-mono font-semibold text-slate-900">{tr.total}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Interactive 8-Domain Selector */}
      <section aria-label="تصفية حسب المجال اللغوي">
        <div className="flex items-center gap-1.5 p-1.5 bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubjectFilter('all')}
            className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subjectFilter === 'all'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            جميع المجالات ({summary?.totals.total ?? skills.length})
          </button>

          {(summary?.bySubject ?? subjects.map((s) => ({ ...s, total: 0 }))).map((dom) => (
            <button
              key={dom.code}
              type="button"
              onClick={() => setSubjectFilter(dom.code)}
              className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subjectFilter === dom.code
                  ? 'bg-[#0F5C5C] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="font-mono ml-1.5 opacity-80">{dom.code}</span>
              <span>{dom.nameAr}</span>
              {summary && (
                <span className="mr-1.5 font-mono opacity-75 tabular-nums">({dom.total})</span>
              )}
            </button>
          ))}
        </div>
      </section>

      {/* Multi-Dimensional Filter Bar + View Switcher */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        {/* Segmented View Mode Switcher */}
        <div
          role="tablist"
          aria-label="نمط عرض خريطة المهارات"
          className="inline-flex items-center p-1 bg-[#F7F9FA] border border-slate-200 rounded-lg shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'graph'}
            onClick={() => setViewMode('graph')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              viewMode === 'graph'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>الشجرة التفاعلية</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'table'}
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              viewMode === 'table'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>عرض الجدول</span>
          </button>
        </div>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث برمز المهارة (RD-01-02) أو اسم المهارة..."
            className="w-full pr-9 pl-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>

        <select
          aria-label="تصفية حسب الصف"
          value={gradeFilter}
          onChange={(e) => setGradeFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">جميع الصفوف (١–١٢)</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
            <option key={g} value={String(g)}>
              الصف {g}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب المسار"
          value={trackFilter}
          onChange={(e) => {
            setTrackFilter(e.target.value);
            if (e.target.value !== 'graded_grammar') setGrammarTierFilter('all');
          }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">جميع المسارات</option>
          {TRACK_TYPES.map((t) => (
            <option key={t} value={t}>
              {TRACK_LABELS[t].shortAr}
            </option>
          ))}
        </select>

        {trackFilter === 'graded_grammar' && (
          <select
            aria-label="تصفية حسب مستوى النحو"
            value={grammarTierFilter}
            onChange={(e) => setGrammarTierFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">كل مستويات النحو</option>
            {GRAMMAR_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {GRAMMAR_TIER_LABELS[tier]}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="تصفية حسب جاهزية الأسئلة"
          value={readinessFilter}
          onChange={(e) => setReadinessFilter(e.target.value as ReadinessFilter)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">كل مستويات الجاهزية</option>
          <option value="ready">جاهزة للتدريب (≥٥ أسئلة)</option>
          <option value="needs_questions">تحتاج تعزيزًا (١–٤ أسئلة)</option>
          <option value="empty">بدون أسئلة (٠)</option>
        </select>

        {canReviewSkills && (
          <select
            aria-label="تصفية حسب حالة النشر"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">كل حالات النشر</option>
            {PUBLISH_STATUSES.map((st) => (
              <option key={st} value={st}>
                {PUBLISH_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        )}
      </section>

      {/* Main Content: Interactive DAG Tree OR Clean Structured Table */}
      {error ? (
        <div className="p-6 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl">
          {error}
        </div>
      ) : loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          جاري تحميل خريطة المهارات العربية...
        </div>
      ) : viewMode === 'graph' ? (
        <SkillsDependencyGraph
          skills={displayedSkills}
          allSkillsForLinking={allSkillsForLinking}
          edges={graphEdges}
          canEdit={canAuthorSkills}
          onInspectFullDetail={(id) => void handleInspectSkill(id)}
          onEditSkill={(sk) => setEditorSkill(sk)}
          onMutated={handleSkillMutated}
          onOpenSkillQuestions={onOpenSkillQuestions}
          onStartSkillPractice={onStartSkillPractice}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {displayedSkills.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                لا توجد مهارات مطابقة لمعايير التصفية الحالية.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubjectFilter('all');
                  setGradeFilter('all');
                  setTrackFilter('all');
                  setStatusFilter('all');
                  setReadinessFilter('all');
                  setSearchQuery('');
                }}
                className="text-xs font-medium text-[#0F5C5C] hover:underline cursor-pointer"
              >
                إعادة ضبط جميع المرشحات
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-medium">الرمز</th>
                    <th className="px-4 py-3 font-medium">المهارة والمجال</th>
                    <th className="px-4 py-3 font-medium">الصفوف</th>
                    <th className="px-4 py-3 font-medium">المسار والمستوى</th>
                    <th className="px-4 py-3 font-medium">الجاهزية والأسئلة</th>
                    <th className="px-4 py-3 font-medium">المتطلبات</th>
                    <th className="px-4 py-3 font-medium">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedSkills.map((skill) => {
                    const statusTone =
                      skill.publishStatus === 'published'
                        ? 'text-emerald-700'
                        : skill.publishStatus === 'in_review'
                          ? 'text-[#0369A1]'
                          : 'text-amber-700';

                    const published = skill.publishedQuestionCount ?? skill.questionCount ?? 0;
                    const readiness = skill.readinessStatus ?? classifySkillReadiness(published);

                    return (
                      <tr
                        key={skill.id}
                        onClick={() => void handleInspectSkill(skill.id)}
                        className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                      >
                        <td className="px-4 py-3.5 font-mono text-xs font-semibold text-[#0F5C5C] whitespace-nowrap tabular-nums">
                          {skill.skillCode}
                        </td>
                        <td className="px-4 py-3.5 min-w-[240px]">
                          <div className="font-medium text-slate-900">{skill.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                            {skill.subjectNameAr}
                            {skill.unitTitle ? ` · ${skill.unitTitle}` : ''} · {skill.description}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap tabular-nums">
                          {skill.minGrade}–{skill.maxGrade}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                          <div>
                            {TRACK_LABELS[skill.trackType as TrackType]?.shortAr ?? skill.trackType}
                            {skill.grammarTier
                              ? ` · ${GRAMMAR_TIER_LABELS[skill.grammarTier as GrammarTier] ?? skill.grammarTier}`
                              : ''}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {COGNITIVE_LEVEL_LABELS[skill.cognitiveLevel as CognitiveLevel] ??
                              skill.cognitiveLevel}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap tabular-nums">
                          <div className={`font-medium ${READINESS_TEXT_TONE[readiness]}`}>
                            {SKILL_READINESS_LABELS[readiness].shortAr} ({published}/
                            {SKILL_READY_MIN_QUESTIONS})
                          </div>
                          {onOpenSkillQuestions && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenSkillQuestions(skill.id);
                              }}
                              className="text-[11px] text-[#0F5C5C] hover:underline cursor-pointer mt-0.5"
                            >
                              فتح الأسئلة ({skill.questionCount})
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {skill.prerequisiteCount > 0
                            ? `${skill.prerequisiteCount} سابقة`
                            : 'تأسيسية'}
                          {skill.dependentCount > 0 ? ` · ${skill.dependentCount} لاحقة` : ''}
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span className={`font-medium ${statusTone}`}>
                            {PUBLISH_STATUS_LABELS[skill.publishStatus as PublishStatus] ??
                              skill.publishStatus}
                          </span>
                          <span className="text-slate-400 font-mono mr-1.5 tabular-nums">
                            v{skill.version}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Loading Indicator for Drawer */}
      {loadingDetail && (
        <div className="fixed bottom-5 left-5 z-50 px-4 py-2 bg-slate-900 text-white text-xs rounded-lg shadow-lg">
          جاري فتح بطاقة المهارة...
        </div>
      )}

      {/* Skill Detail Drawer */}
      {activeSkillDetail && (
        <SkillDetailDrawer
          skill={activeSkillDetail}
          allSkills={allSkillsForLinking}
          canEdit={canAuthorSkills}
          canReview={canReviewSkills}
          onClose={() => setActiveSkillDetail(null)}
          onSelectSkill={(id) => void handleInspectSkill(id)}
          onEdit={(sk) => setEditorSkill(sk)}
          onUpdated={handleSkillMutated}
          onOpenSkillQuestions={onOpenSkillQuestions}
          onStartSkillPractice={onStartSkillPractice}
        />
      )}

      {/* Create / Edit Modal */}
      {editorSkill !== undefined && (
        <SkillEditorModal
          subjects={subjects}
          existingSkill={editorSkill}
          canDirectPublish={canManageSkills}
          onClose={() => setEditorSkill(undefined)}
          onSaved={handleSkillMutated}
        />
      )}

      {/* Bulk Excel Import Modal */}
      {showImportModal && (
        <SkillsExcelImportModal
          canDirectPublish={canManageSkills}
          onClose={() => setShowImportModal(false)}
          onImported={() => {
            void loadSummaryAndGraph();
            void loadFilteredSkills();
          }}
        />
      )}
    </div>
  );
}
