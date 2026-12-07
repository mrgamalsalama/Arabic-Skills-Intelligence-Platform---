import { useCallback, useEffect, useState } from 'react';
import { BookOpen, GitBranch, Layers, Plus, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import { hasPermission } from '../../shared/rbac.ts';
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
import type {
  SkillDetailDto,
  SkillSummaryDto,
  SkillsDomainSummaryDto,
} from '../../shared/types.ts';
import { SkillDetailDrawer } from '../skills/SkillDetailDrawer.tsx';
import { SkillEditorModal } from '../skills/SkillEditorModal.tsx';

interface SkillsMapViewProps {
  initialSubjectFilter?: string;
  onOpenSkillQuestions?: (skillId: number) => void;
  onStartSkillPractice?: (skillId: number) => void;
}

export function SkillsMapView({
  initialSubjectFilter = 'all',
  onOpenSkillQuestions,
  onStartSkillPractice,
}: SkillsMapViewProps) {
  const { activeRole, subjects } = useAuth();

  const canManageSkills = hasPermission(activeRole, 'platform:manage_central_content');
  const canReviewSkills =
    canManageSkills || hasPermission(activeRole, 'academic:review_content');

  // Filters
  const [subjectFilter, setSubjectFilter] = useState(initialSubjectFilter);
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [trackFilter, setTrackFilter] = useState<string>('all');
  const [grammarTierFilter, setGrammarTierFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Data state
  const [summary, setSummary] = useState<SkillsDomainSummaryDto | null>(null);
  const [skills, setSkills] = useState<SkillSummaryDto[]>([]);
  const [allSkillsForLinking, setAllSkillsForLinking] = useState<SkillSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals / Drawer
  const [activeSkillDetail, setActiveSkillDetail] = useState<SkillDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editorSkill, setEditorSkill] = useState<SkillDetailDto | null | undefined>(undefined);

  useEffect(() => {
    setSubjectFilter(initialSubjectFilter);
  }, [initialSubjectFilter]);

  const loadSummaryAndAll = useCallback(async () => {
    try {
      const [sumRes, allRes] = await Promise.all([
        apiClient.getSkillsSummary(),
        apiClient.listSkills(),
      ]);
      setSummary(sumRes.summary);
      setAllSkillsForLinking(allRes.skills);
    } catch (err) {
      console.error('Failed to load skills summary:', err);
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
    void loadSummaryAndAll();
  }, [loadSummaryAndAll]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadFilteredSkills();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadFilteredSkills]);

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
    setActiveSkillDetail(updated);
    setEditorSkill(undefined);
    void loadSummaryAndAll();
    void loadFilteredSkills();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#0F5C5C] mb-1">
            النظام المركزي للمهارات اللغوية · الصفوف ١–١٢
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            خريطة المهارات العربية
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            مهارات لغوية دقيقة قابلة للقياس، مرتبطة بمتطلبات سابقة ومعايير إتقان واضحة، وموزعة عبر
            المجالات الثمانية والمسارات التعليمية الثلاثة.
          </p>
        </div>

        {canManageSkills && (
          <button
            type="button"
            onClick={() => setEditorSkill(null)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مهارة جديدة</span>
          </button>
        )}
      </div>

      {/* Live Summary Strip */}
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
              موزعة على ٨ مجالات لغوية
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>منشورة ومعتمدة</span>
              <span className="text-xs font-medium text-emerald-700">جاهزة للتدريب</span>
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.published}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {canReviewSkills
                ? `قيد المراجعة: ${summary.totals.inReview} · مسودة: ${summary.totals.draft}`
                : 'معتمدة تربويًا للصفوف ١–١٢'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>روابط المهارات السابقة</span>
              <GitBranch className="w-4 h-4 text-[#0369A1]" />
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totals.prerequisiteLinks}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              شجرة متطلبات خالية من الحلقات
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

      {/* Multi-Dimensional Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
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

      {/* Skills Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جاري تحميل خريطة المهارات...</div>
        ) : skills.length === 0 ? (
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
                  <th className="px-5 py-3 font-medium">الرمز</th>
                  <th className="px-5 py-3 font-medium">المهارة والمجال</th>
                  <th className="px-5 py-3 font-medium">الصفوف</th>
                  <th className="px-5 py-3 font-medium">المسار والمستوى</th>
                  <th className="px-5 py-3 font-medium">المتطلبات</th>
                  <th className="px-5 py-3 font-medium">الحالة والإصدار</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {skills.map((skill) => {
                  const statusTone =
                    skill.publishStatus === 'published'
                      ? 'text-emerald-700'
                      : skill.publishStatus === 'in_review'
                      ? 'text-[#0369A1]'
                      : 'text-amber-700';

                  return (
                    <tr
                      key={skill.id}
                      onClick={() => void handleInspectSkill(skill.id)}
                      className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#0F5C5C] whitespace-nowrap tabular-nums">
                        {skill.skillCode}
                      </td>
                      <td className="px-5 py-3.5 min-w-[260px]">
                        <div className="font-medium text-slate-900">{skill.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                          {skill.subjectNameAr} · {skill.description}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700 whitespace-nowrap tabular-nums">
                        {skill.minGrade}–{skill.maxGrade}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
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
                      <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        {skill.prerequisiteCount > 0
                          ? `${skill.prerequisiteCount} سابقة`
                          : 'تأسيسية'}
                        {skill.dependentCount > 0 ? ` · ${skill.dependentCount} لاحقة` : ''}
                      </td>
                      <td className="px-5 py-3.5 text-xs whitespace-nowrap">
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
          canEdit={canManageSkills}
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
          onClose={() => setEditorSkill(undefined)}
          onSaved={handleSkillMutated}
        />
      )}
    </div>
  );
}
