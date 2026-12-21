import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Edit3,
  ExternalLink,
  Focus,
  GitBranch,
  Link2,
  Maximize2,
  Play,
  RotateCcw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  COGNITIVE_LEVEL_LABELS,
  PUBLISH_STATUS_LABELS,
  TRACK_LABELS,
  type CognitiveLevel,
  type PublishStatus,
  type TrackType,
} from '../../shared/skills.ts';
import {
  SKILL_READINESS_LABELS,
  SKILL_READY_MIN_QUESTIONS,
  classifySkillReadiness,
  computeSkillsDagLayout,
  getSkillDependencyChain,
  type SkillGraphNodeInput,
  type SkillReadinessStatus,
} from '../../shared/skillsGraph.ts';
import type {
  SkillDetailDto,
  SkillGraphEdgeDto,
  SkillSummaryDto,
} from '../../shared/types.ts';

interface SkillsDependencyGraphProps {
  skills: SkillSummaryDto[];
  allSkillsForLinking: SkillSummaryDto[];
  edges: SkillGraphEdgeDto[];
  canEdit: boolean;
  onInspectFullDetail: (skillId: number) => void;
  onEditSkill: (skill: SkillDetailDto) => void;
  onMutated: (updated: SkillDetailDto) => void;
  onOpenSkillQuestions?: (skillId: number) => void;
  onStartSkillPractice?: (skillId: number) => void;
}

const READINESS_DOT_COLOR: Record<SkillReadinessStatus, string> = {
  ready: '#15803D',
  needs_questions: '#B45309',
  empty: '#94A3B8',
};

const READINESS_TEXT_CLASS: Record<SkillReadinessStatus, string> = {
  ready: 'text-emerald-700',
  needs_questions: 'text-amber-700',
  empty: 'text-slate-500',
};

export function SkillsDependencyGraph({
  skills,
  allSkillsForLinking,
  edges,
  canEdit,
  onInspectFullDetail,
  onEditSkill,
  onMutated,
  onOpenSkillQuestions,
  onStartSkillPractice,
}: SkillsDependencyGraphProps) {
  const [selectedSkillId, setSelectedSkillId] = useState<number | null>(null);
  const [isolateChain, setIsolateChain] = useState(false);
  const [zoom, setZoom] = useState(0.92);
  const [quickPrereqId, setQuickPrereqId] = useState('');
  const [quickStrength, setQuickStrength] = useState<'required' | 'recommended'>('required');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkFeedback, setLinkFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Drag-to-pan container ref
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });

  // Keep selectedSkillId synced when filtered skills change
  useEffect(() => {
    if (skills.length === 0) {
      setSelectedSkillId(null);
      return;
    }
    if (selectedSkillId === null || !skills.some((s) => s.id === selectedSkillId)) {
      // Pick first skill that has at least one edge if possible, else first skill
      const connectedSkill = skills.find((s) => s.prerequisiteCount > 0 || s.dependentCount > 0);
      setSelectedSkillId(connectedSkill?.id ?? skills[0].id);
    }
  }, [skills, selectedSkillId]);

  const skillById = useMemo(() => {
    const map = new Map<number, SkillSummaryDto>();
    for (const s of allSkillsForLinking) map.set(s.id, s);
    for (const s of skills) map.set(s.id, s);
    return map;
  }, [skills, allSkillsForLinking]);

  const fullChain = useMemo(
    () => getSkillDependencyChain(selectedSkillId, edges),
    [selectedSkillId, edges]
  );

  const visibleGraphNodes = useMemo<SkillGraphNodeInput[]>(() => {
    const base = isolateChain && selectedSkillId !== null
      ? skills.filter(
          (s) =>
            s.id === selectedSkillId ||
            fullChain.ancestorIds.has(s.id) ||
            fullChain.descendantIds.has(s.id)
        )
      : skills;

    return base.map((s) => {
      const published = s.publishedQuestionCount ?? s.questionCount ?? 0;
      return {
        id: s.id,
        skillCode: s.skillCode,
        title: s.title,
        subjectCode: s.subjectCode,
        subjectNameAr: s.subjectNameAr,
        unitId: s.unitId ?? null,
        unitTitle: s.unitTitle ?? null,
        unitOrder: s.unitOrder ?? null,
        minGrade: s.minGrade,
        maxGrade: s.maxGrade,
        cognitiveLevel: s.cognitiveLevel,
        publishStatus: s.publishStatus,
        publishedQuestionCount: published,
        draftQuestionCount: s.draftQuestionCount ?? 0,
        readinessStatus: s.readinessStatus ?? classifySkillReadiness(published),
      };
    });
  }, [skills, isolateChain, selectedSkillId, fullChain]);

  const layout = useMemo(
    () => computeSkillsDagLayout(visibleGraphNodes, edges),
    [visibleGraphNodes, edges]
  );

  // Scroll to the rightmost (RTL foundational start) side on first render or filter reset
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // In RTL or LTR overflow containers, scroll towards the foundational layer (right side of SVG)
    const targetX = Math.max(0, layout.width * zoom - el.clientWidth);
    el.scrollTo({ left: targetX, top: 0, behavior: 'auto' });
  }, [layout.width, layout.layerCount, zoom]);

  const selectedSkill = selectedSkillId !== null ? skillById.get(selectedSkillId) ?? null : null;

  const directPrerequisites = useMemo(() => {
    if (selectedSkillId === null) return [];
    return edges
      .filter((e) => e.skillId === selectedSkillId)
      .map((e) => ({
        edge: e,
        skill: skillById.get(e.prerequisiteSkillId),
      }))
      .filter((item): item is { edge: SkillGraphEdgeDto; skill: SkillSummaryDto } =>
        Boolean(item.skill)
      );
  }, [edges, selectedSkillId, skillById]);

  const directDependents = useMemo(() => {
    if (selectedSkillId === null) return [];
    return edges
      .filter((e) => e.prerequisiteSkillId === selectedSkillId)
      .map((e) => ({
        edge: e,
        skill: skillById.get(e.skillId),
      }))
      .filter((item): item is { edge: SkillGraphEdgeDto; skill: SkillSummaryDto } =>
        Boolean(item.skill)
      );
  }, [edges, selectedSkillId, skillById]);

  const candidatePrerequisites = useMemo(() => {
    if (!selectedSkill) return [];
    const existingIds = new Set(directPrerequisites.map((p) => p.skill.id));
    return allSkillsForLinking.filter(
      (s) => s.id !== selectedSkill.id && !existingIds.has(s.id)
    );
  }, [selectedSkill, directPrerequisites, allSkillsForLinking]);

  const handleQuickAddPrerequisite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSkill || !quickPrereqId) return;
    setLinkBusy(true);
    setLinkFeedback(null);
    try {
      const res = await apiClient.addSkillPrerequisite(
        selectedSkill.id,
        Number(quickPrereqId),
        quickStrength
      );
      setQuickPrereqId('');
      onMutated(res.skill);
      setLinkFeedback({ type: 'ok', text: 'تم ربط المتطلب السابق بنجاح دون حلقات دائرية.' });
    } catch (err) {
      setLinkFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذّر ربط المتطلب السابق.',
      });
    } finally {
      setLinkBusy(false);
    }
  };

  const handleQuickRemovePrerequisite = async (prereqId: number) => {
    if (!selectedSkill) return;
    setLinkBusy(true);
    setLinkFeedback(null);
    try {
      const res = await apiClient.removeSkillPrerequisite(selectedSkill.id, prereqId);
      onMutated(res.skill);
      setLinkFeedback({ type: 'ok', text: 'تمت إزالة رابط المتطلب السابق.' });
    } catch (err) {
      setLinkFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذّر إزالة المتطلب السابق.',
      });
    } finally {
      setLinkBusy(false);
    }
  };

  const handleOpenEditFromInspector = async (skillId: number) => {
    try {
      const res = await apiClient.getSkillDetail(skillId);
      onEditSkill(res.skill);
    } catch (err) {
      setLinkFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذّر فتح محرر المهارة.',
      });
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only initiate pan if user clicks on canvas backdrop, not a node button
    if ((e.target as HTMLElement).closest('[data-dag-node="true"]')) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    el.scrollLeft = dragStateRef.current.scrollLeft - dx;
    el.scrollTop = dragStateRef.current.scrollTop - dy;
  };

  const handleMouseUp = () => {
    dragStateRef.current.active = false;
  };

  if (skills.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
        لا توجد مهارات مطابقة للمرشحات الحالية لعرضها في الشجرة التفاعلية.
      </div>
    );
  }

  return (
    <section
      aria-label="الشجرة التفاعلية لمتطلبات المهارات العربية"
      className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start"
    >
      {/* Interactive SVG DAG Canvas (~67% width) */}
      <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        {/* Canvas Toolbar */}
        <div className="px-4 py-3 border-b border-slate-200 bg-[#F7F9FA] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <GitBranch className="w-4 h-4 text-[#0F5C5C]" />
            <span className="font-semibold text-slate-900">شجرة المتطلبات السابقة واللاحقة</span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="tabular-nums text-slate-600">
              {layout.positionedNodes.length} مهارة · {layout.routedEdges.length} رابط ·{' '}
              {layout.layerCount} مستويات
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsolateChain((prev) => !prev)}
              disabled={selectedSkillId === null}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer disabled:opacity-40 ${
                isolateChain
                  ? 'bg-[#0F5C5C] text-white border-[#0F5C5C]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              title="عرض السلسلة المرتبطة بالمهارة المختارة فقط"
            >
              <Focus className="w-3.5 h-3.5" />
              <span>سلسلة المهارة فقط</span>
            </button>

            <div className="inline-flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden">
              <button
                type="button"
                aria-label="تصغير الشجرة"
                onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.12).toFixed(2))))}
                className="p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-[11px] font-mono text-slate-700 tabular-nums border-x border-slate-200">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="تكبير الشجرة"
                onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.12).toFixed(2))))}
                className="p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              aria-label="إعادة ضبط العرض"
              onClick={() => {
                setZoom(0.92);
                setIsolateChain(false);
              }}
              className="p-1.5 text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              title="إعادة ضبط التكبير والعرض"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable & Pannable SVG Viewport */}
        <div
          ref={scrollContainerRef}
          dir="ltr"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className="relative overflow-auto bg-[#F7F9FA] cursor-grab active:cursor-grabbing select-none"
          style={{ height: '560px' }}
        >
          <svg
            width={Math.round(layout.width * zoom)}
            height={Math.round(layout.height * zoom)}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="block"
            role="img"
            aria-label="مخطط تفاعلي لمتطلبات المهارات اللغوية"
          >
            <defs>
              {/* Crisp subtle dot grid background */}
              <pattern id="skills-dag-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" fill="#CBD5E1" opacity="0.55" />
              </pattern>

              {/* Directional Arrowheads */}
              <marker
                id="arrow-neutral"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94A3B8" />
              </marker>
              <marker
                id="arrow-ancestor"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0369A1" />
              </marker>
              <marker
                id="arrow-descendant"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#15803D" />
              </marker>
            </defs>

            <rect width={layout.width} height={layout.height} fill="url(#skills-dag-grid)" />

            {/* Layer Column Guides (Right = Foundational Level 1 -> Left = Advanced) */}
            {Array.from({ length: layout.layerCount }, (_, l) => {
              const rtlColIdx = layout.layerCount - 1 - l;
              const colX = 44 + rtlColIdx * (224 + 78) + 112;
              return (
                <text
                  key={l}
                  x={colX}
                  y={24}
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="11"
                  fontWeight="600"
                >
                  {l === 0 ? 'المستوى التأسيسي (١)' : `المستوى المتدرج (${l + 1})`}
                </text>
              );
            })}

            {/* Edges */}
            <g>
              {layout.routedEdges.map((edge) => {
                const isHighlighted = fullChain.highlightedEdgeKeys.has(edge.key);
                const isAncestorEdge =
                  isHighlighted &&
                  (edge.skillId === selectedSkillId || fullChain.ancestorIds.has(edge.skillId));
                const isDescendantEdge = isHighlighted && !isAncestorEdge;

                const stroke = isAncestorEdge
                  ? '#0369A1'
                  : isDescendantEdge
                    ? '#15803D'
                    : '#94A3B8';
                const strokeWidth = isHighlighted ? 2.4 : 1.3;
                const opacity =
                  selectedSkillId === null ? 0.72 : isHighlighted ? 1 : 0.2;
                const markerEnd = isAncestorEdge
                  ? 'url(#arrow-ancestor)'
                  : isDescendantEdge
                    ? 'url(#arrow-descendant)'
                    : 'url(#arrow-neutral)';

                return (
                  <path
                    key={edge.key}
                    d={edge.pathD}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                    strokeDasharray={edge.strength === 'recommended' ? '5 4' : undefined}
                    opacity={opacity}
                    markerEnd={markerEnd}
                  />
                );
              })}
            </g>

            {/* Skill Nodes */}
            <g>
              {layout.positionedNodes.map((pos) => {
                const { node } = pos;
                const isSelected = node.id === selectedSkillId;
                const isAncestor = fullChain.ancestorIds.has(node.id);
                const isDescendant = fullChain.descendantIds.has(node.id);
                const inActiveChain = isSelected || isAncestor || isDescendant;
                const dimmed = selectedSkillId !== null && !inActiveChain;

                const strokeColor = isSelected
                  ? '#0F5C5C'
                  : isAncestor
                    ? '#0369A1'
                    : isDescendant
                      ? '#15803D'
                      : '#CBD5E1';
                const strokeWidth = isSelected ? 2.4 : isAncestor || isDescendant ? 1.8 : 1.1;
                const fillColor = isSelected
                  ? '#F0FDFA'
                  : isAncestor
                    ? '#F0F9FF'
                    : isDescendant
                      ? '#F0FDF4'
                      : '#FFFFFF';

                const readinessMeta = SKILL_READINESS_LABELS[node.readinessStatus];
                const readinessColor = READINESS_DOT_COLOR[node.readinessStatus];
                const truncatedTitle =
                  node.title.length > 32 ? `${node.title.slice(0, 31)}…` : node.title;

                return (
                  <g
                    key={node.id}
                    data-dag-node="true"
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={dimmed ? 0.34 : 1}
                    onClick={() => {
                      setSelectedSkillId(node.id);
                      setLinkFeedback(null);
                    }}
                    className="cursor-pointer transition-opacity duration-150"
                  >
                    <rect
                      x={0}
                      y={0}
                      width={pos.width}
                      height={pos.height}
                      rx={10}
                      ry={10}
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth={strokeWidth}
                    />

                    {/* Top metadata row: Skill code (left) + Grade/Subject (right) */}
                    <text
                      x={12}
                      y={21}
                      textAnchor="start"
                      fill="#0F5C5C"
                      fontSize="10.5"
                      fontFamily="monospace"
                      fontWeight="700"
                    >
                      {node.skillCode}
                    </text>

                    <text
                      x={pos.width - 12}
                      y={21}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10"
                    >
                      ص {node.minGrade}–{node.maxGrade} · {node.subjectCode}
                    </text>

                    {/* Arabic Title */}
                    <text
                      x={pos.width - 12}
                      y={46}
                      textAnchor="end"
                      fill="#0F172A"
                      fontSize="12.5"
                      fontWeight="700"
                    >
                      {truncatedTitle}
                    </text>

                    {/* Bottom Readiness Row (Dual-coded: Dot + Explicit Arabic Label + Count) */}
                    <circle cx={pos.width - 16} cy={69} r={3.6} fill={readinessColor} />
                    <text
                      x={pos.width - 25}
                      y={73}
                      textAnchor="end"
                      fill="#475569"
                      fontSize="10"
                    >
                      {readinessMeta.shortAr} ({node.publishedQuestionCount}/
                      {SKILL_READY_MIN_QUESTIONS})
                    </text>

                    <text
                      x={12}
                      y={73}
                      textAnchor="start"
                      fill="#64748B"
                      fontSize="10"
                    >
                      {pos.inDegree > 0 ? `← ${pos.inDegree}` : 'تأسيسية'}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {/* Quiet Legend Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0369A1]" />
              متطلب سابق
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0F5C5C]" />
              المهارة المختارة
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#15803D]" />
              مهارة لاحقة
            </span>
            <span className="text-slate-400" aria-hidden="true">|</span>
            <span>السهم المتصل: أساسي · المتقطع: موصى به</span>
          </div>
          <span className="text-slate-500">اتجاه التدرّج: من اليمين (تأسيسي) إلى اليسار (متقدم)</span>
        </div>
      </div>

      {/* Focused Side Inspector Deck (~33% width) */}
      <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        {!selectedSkill ? (
          <div className="py-12 text-center text-xs text-slate-500">
            اختر أي عقدة مهارة من الشجرة التفاعلية لعرض سلسلتها التعليمية وجاهزية أسئلتها.
          </div>
        ) : (
          <>
            {/* Inspector Header */}
            <div className="space-y-1.5 pb-4 border-b border-slate-200">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono font-semibold text-[#0F5C5C] tabular-nums">
                    {selectedSkill.skillCode}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedSkill.subjectNameAr}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-slate-700">
                    {PUBLISH_STATUS_LABELS[selectedSkill.publishStatus as PublishStatus] ??
                      selectedSkill.publishStatus}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectFullDetail(selectedSkill.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C5C] hover:underline cursor-pointer shrink-0"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>التفاصيل</span>
                </button>
              </div>

              <h2 className="font-display text-lg font-bold text-slate-900 leading-snug">
                {selectedSkill.title}
              </h2>

              <p className="text-xs text-slate-600 leading-relaxed">{selectedSkill.description}</p>

              <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                <span>
                  الصفوف {selectedSkill.minGrade}–{selectedSkill.maxGrade}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {COGNITIVE_LEVEL_LABELS[selectedSkill.cognitiveLevel as CognitiveLevel] ??
                    selectedSkill.cognitiveLevel}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {TRACK_LABELS[selectedSkill.trackType as TrackType]?.shortAr ??
                    selectedSkill.trackType}
                </span>
                {selectedSkill.unitTitle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#0F5C5C] font-medium">{selectedSkill.unitTitle}</span>
                  </>
                )}
              </div>
            </div>

            {/* Readiness Gauge */}
            {(() => {
              const published = selectedSkill.publishedQuestionCount ?? selectedSkill.questionCount ?? 0;
              const drafts = selectedSkill.draftQuestionCount ?? 0;
              const readiness = selectedSkill.readinessStatus ?? classifySkillReadiness(published);
              const pct = Math.min(100, Math.round((published / SKILL_READY_MIN_QUESTIONS) * 100));
              const meta = SKILL_READINESS_LABELS[readiness];

              return (
                <div className="space-y-2 pb-4 border-b border-slate-200">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">جاهزية بنك الأسئلة</span>
                    <span className={`font-semibold ${READINESS_TEXT_CLASS[readiness]}`}>
                      {meta.labelAr}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: READINESS_DOT_COLOR[readiness],
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                    <span>
                      معتمدة ومنشورة: <strong className="text-slate-800">{published}</strong> /{' '}
                      {SKILL_READY_MIN_QUESTIONS}
                    </span>
                    <span>مسودات/مراجعة: {drafts}</span>
                  </div>
                </div>
              );
            })()}

            {/* Primary Inspector Actions */}
            <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-slate-200">
              {onOpenSkillQuestions && (
                <button
                  type="button"
                  onClick={() => onOpenSkillQuestions(selectedSkill.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>إدارة الأسئلة</span>
                </button>
              )}

              {onStartSkillPractice &&
                selectedSkill.publishStatus === 'published' &&
                (selectedSkill.publishedQuestionCount ?? selectedSkill.questionCount) > 0 && (
                  <button
                    type="button"
                    onClick={() => onStartSkillPractice(selectedSkill.id)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F5C5C] bg-white border border-[#0F5C5C] hover:bg-teal-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>تدرّب</span>
                  </button>
                )}

              {canEdit && (
                <button
                  type="button"
                  onClick={() => void handleOpenEditFromInspector(selectedSkill.id)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>تعديل</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onInspectFullDetail(selectedSkill.id)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>البطاقة الكاملة</span>
              </button>
            </div>

            {linkFeedback && (
              <div
                role="status"
                className={`p-3 rounded-lg border text-xs ${
                  linkFeedback.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {linkFeedback.text}
              </div>
            )}

            {/* Direct Prerequisites List + Quick Linker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  المتطلبات السابقة ({directPrerequisites.length})
                </span>
                <span className="text-[11px] text-[#0369A1] tabular-nums">
                  السلسلة الكاملة: {fullChain.ancestorIds.size}
                </span>
              </div>

              {directPrerequisites.length === 0 ? (
                <p className="text-xs text-slate-500">
                  مهارة تأسيسية لا تشترط مهارة سابقة قبلها.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {directPrerequisites.map(({ skill: pre, edge }) => (
                    <div
                      key={pre.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSkillId(pre.id)}
                        className="text-right hover:text-[#0369A1] min-w-0 flex items-center gap-1.5 cursor-pointer"
                      >
                        <span className="font-mono font-semibold text-[#0369A1] shrink-0">
                          {pre.skillCode}
                        </span>
                        <span className="text-slate-800 truncate">{pre.title}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          · {edge.strength === 'recommended' ? 'موصى' : 'أساسي'}
                        </span>
                      </button>

                      {canEdit && (
                        <button
                          type="button"
                          disabled={linkBusy}
                          aria-label={`فك ارتباط ${pre.skillCode}`}
                          onClick={() => void handleQuickRemovePrerequisite(pre.id)}
                          className="p-1 text-slate-400 hover:text-amber-700 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {canEdit && (
                <form onSubmit={handleQuickAddPrerequisite} className="space-y-2 pt-1">
                  <select
                    aria-label="اختيار متطلب سابق للربط"
                    value={quickPrereqId}
                    onChange={(e) => setQuickPrereqId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">+ ربط متطلب سابق لهذه المهارة...</option>
                    {candidatePrerequisites.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.skillCode} — {cand.title}
                      </option>
                    ))}
                  </select>
                  {quickPrereqId && (
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="نوع الرابط"
                        value={quickStrength}
                        onChange={(e) =>
                          setQuickStrength(e.target.value as 'required' | 'recommended')
                        }
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="required">متطلب أساسي</option>
                        <option value="recommended">موصى به</option>
                      </select>
                      <button
                        type="submit"
                        disabled={linkBusy}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>ربط</span>
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Direct Dependents List */}
            <div className="space-y-2 pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  المهارات اللاحقة ({directDependents.length})
                </span>
                <span className="text-[11px] text-emerald-700 tabular-nums">
                  المسار اللاحق: {fullChain.descendantIds.size}
                </span>
              </div>

              {directDependents.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد مهارات لاحقة مبنية عليها حاليًا.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {directDependents.map(({ skill: dep }) => (
                    <button
                      key={dep.id}
                      type="button"
                      onClick={() => setSelectedSkillId(dep.id)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 text-right cursor-pointer"
                    >
                      <span className="min-w-0 flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-emerald-700 shrink-0">
                          {dep.skillCode}
                        </span>
                        <span className="text-slate-800 truncate">{dep.title}</span>
                      </span>
                      <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </section>
  );
}
