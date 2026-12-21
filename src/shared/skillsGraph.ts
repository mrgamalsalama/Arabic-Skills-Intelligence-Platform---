import {
  COGNITIVE_LEVELS,
  GRAMMAR_TIERS,
  TRACK_TYPES,
  isValidGradeRange,
  isValidSkillCode,
  type CognitiveLevel,
  type GrammarTier,
  type PrerequisiteStrength,
  type TrackType,
} from './skills.ts';

export type SkillReadinessStatus = 'ready' | 'needs_questions' | 'empty';

export const SKILL_READY_MIN_QUESTIONS = 5;
export const SKILL_IMPORT_MAX_ROWS = 200;

export const VALID_SUBJECT_CODES = ['RD', 'VC', 'GR', 'MO', 'SP', 'WR', 'RH', 'LC'] as const;
export type ValidSubjectCode = (typeof VALID_SUBJECT_CODES)[number];

export const SKILL_READINESS_LABELS: Record<
  SkillReadinessStatus,
  { labelAr: string; shortAr: string; hintAr: string }
> = {
  ready: {
    labelAr: 'جاهزة للتدريب',
    shortAr: 'جاهزة',
    hintAr: 'تحتوي على 5 أسئلة معتمدة فأكثر',
  },
  needs_questions: {
    labelAr: 'تحتاج تعزيزًا',
    shortAr: 'تحتاج أسئلة',
    hintAr: 'تحتوي على 1–4 أسئلة معتمدة وتحتاج استكمالًا',
  },
  empty: {
    labelAr: 'بدون أسئلة',
    shortAr: 'فارغة',
    hintAr: 'لا توجد أسئلة معتمدة ومنشورة حتى الآن',
  },
};

export function classifySkillReadiness(publishedQuestionCount: number): SkillReadinessStatus {
  const count = Number.isFinite(publishedQuestionCount) ? Math.max(0, Math.floor(publishedQuestionCount)) : 0;
  if (count >= SKILL_READY_MIN_QUESTIONS) return 'ready';
  if (count > 0) return 'needs_questions';
  return 'empty';
}

// ============================================================================
// Pure Layered RTL DAG Layout Engine & Chain Traversal
// ============================================================================

export interface SkillGraphNodeInput {
  id: number;
  skillCode: string;
  title: string;
  subjectCode: string;
  subjectNameAr: string;
  unitId?: number | null;
  unitTitle?: string | null;
  unitOrder?: number | null;
  minGrade: number;
  maxGrade: number;
  cognitiveLevel: string;
  publishStatus: string;
  publishedQuestionCount: number;
  draftQuestionCount: number;
  readinessStatus: SkillReadinessStatus;
}

export interface SkillGraphEdgeInput {
  skillId: number; // Dependent skill (target)
  prerequisiteSkillId: number; // Prerequisite skill (source)
  strength: PrerequisiteStrength;
}

export interface PositionedSkillNode {
  node: SkillGraphNodeInput;
  layer: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
  inDegree: number;
  outDegree: number;
  isOrphan: boolean;
}

export interface RoutedSkillEdge {
  key: string;
  skillId: number;
  prerequisiteSkillId: number;
  strength: PrerequisiteStrength;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  pathD: string;
}

export interface SkillsDagLayoutResult {
  positionedNodes: PositionedSkillNode[];
  routedEdges: RoutedSkillEdge[];
  width: number;
  height: number;
  layerCount: number;
  orphanCount: number;
}

export interface DagLayoutOptions {
  nodeWidth?: number;
  nodeHeight?: number;
  colGap?: number;
  rowGap?: number;
  paddingX?: number;
  paddingY?: number;
}

export function edgeKey(prerequisiteSkillId: number, skillId: number): string {
  return `${prerequisiteSkillId}->${skillId}`;
}

/**
 * Deterministic RTL layered topological layout for the Arabic Skills Map DAG.
 * - Layer 0 (foundational prerequisites) is positioned on the RIGHT.
 * - Advanced dependent skills flow smoothly LEFTWARD (natural Arabic reading direction).
 * - Gracefully handles disconnected components and guards against unexpected cycles.
 */
export function computeSkillsDagLayout(
  nodes: readonly SkillGraphNodeInput[],
  edges: readonly SkillGraphEdgeInput[],
  options: DagLayoutOptions = {}
): SkillsDagLayoutResult {
  const nodeWidth = options.nodeWidth ?? 224;
  const nodeHeight = options.nodeHeight ?? 88;
  const colGap = options.colGap ?? 78;
  const rowGap = options.rowGap ?? 22;
  const paddingX = options.paddingX ?? 44;
  const paddingY = options.paddingY ?? 44;

  if (nodes.length === 0) {
    return {
      positionedNodes: [],
      routedEdges: [],
      width: 640,
      height: 320,
      layerCount: 0,
      orphanCount: 0,
    };
  }

  const nodeMap = new Map<number, SkillGraphNodeInput>();
  for (const n of nodes) {
    nodeMap.set(n.id, n);
  }

  // Filter edges to active view nodes & deduplicate
  const prereqsBySkill = new Map<number, number[]>();
  const dependentsByPrereq = new Map<number, number[]>();
  const activeEdges: SkillGraphEdgeInput[] = [];
  const seenEdgeKeys = new Set<string>();

  for (const e of edges) {
    if (e.skillId === e.prerequisiteSkillId) continue;
    if (!nodeMap.has(e.skillId) || !nodeMap.has(e.prerequisiteSkillId)) continue;
    const key = edgeKey(e.prerequisiteSkillId, e.skillId);
    if (seenEdgeKeys.has(key)) continue;
    seenEdgeKeys.add(key);
    activeEdges.push(e);

    const pList = prereqsBySkill.get(e.skillId);
    if (pList) pList.push(e.prerequisiteSkillId);
    else prereqsBySkill.set(e.skillId, [e.prerequisiteSkillId]);

    const dList = dependentsByPrereq.get(e.prerequisiteSkillId);
    if (dList) dList.push(e.skillId);
    else dependentsByPrereq.set(e.prerequisiteSkillId, [e.skillId]);
  }

  // Compute longest-path topological layer with memoization + cycle guard
  const layerMemo = new Map<number, number>();
  const visiting = new Set<number>();

  const computeLayer = (id: number): number => {
    const cached = layerMemo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0; // Safety break for corrupted cyclic data

    visiting.add(id);
    const prereqs = prereqsBySkill.get(id) ?? [];
    let maxPrereqLayer = -1;
    for (const prereqId of prereqs) {
      const pLayer = computeLayer(prereqId);
      if (pLayer > maxPrereqLayer) {
        maxPrereqLayer = pLayer;
      }
    }
    visiting.delete(id);

    const layer = maxPrereqLayer + 1;
    layerMemo.set(id, layer);
    return layer;
  };

  let maxLayer = 0;
  for (const n of nodes) {
    const l = computeLayer(n.id);
    if (l > maxLayer) maxLayer = l;
  }

  // Group nodes by layer
  const layers = new Map<number, SkillGraphNodeInput[]>();
  for (const n of nodes) {
    const l = layerMemo.get(n.id) ?? 0;
    const bucket = layers.get(l);
    if (bucket) bucket.push(n);
    else layers.set(l, [n]);
  }

  const compareNodes = (a: SkillGraphNodeInput, b: SkillGraphNodeInput): number => {
    if (a.subjectCode !== b.subjectCode) return a.subjectCode.localeCompare(b.subjectCode);
    const unitA = a.unitId ?? Number.MAX_SAFE_INTEGER;
    const unitB = b.unitId ?? Number.MAX_SAFE_INTEGER;
    if (unitA !== unitB) return unitA - unitB;
    const ordA = a.unitOrder ?? Number.MAX_SAFE_INTEGER;
    const ordB = b.unitOrder ?? Number.MAX_SAFE_INTEGER;
    if (ordA !== ordB) return ordA - ordB;
    if (a.minGrade !== b.minGrade) return a.minGrade - b.minGrade;
    return a.skillCode.localeCompare(b.skillCode);
  };

  const positionedById = new Map<number, PositionedSkillNode>();
  const positionedNodes: PositionedSkillNode[] = [];
  let maxRowsInAnyLayer = 1;
  let orphanCount = 0;

  for (let l = 0; l <= maxLayer; l += 1) {
    const bucket = layers.get(l) ?? [];
    bucket.sort(compareNodes);
    if (bucket.length > maxRowsInAnyLayer) {
      maxRowsInAnyLayer = bucket.length;
    }

    // RTL horizontal placement: layer 0 sits on the far RIGHT, maxLayer on the LEFT
    const rtlColIndex = maxLayer - l;
    const x = paddingX + rtlColIndex * (nodeWidth + colGap);

    bucket.forEach((node, rowIdx) => {
      const y = paddingY + rowIdx * (nodeHeight + rowGap);
      const inDegree = prereqsBySkill.get(node.id)?.length ?? 0;
      const outDegree = dependentsByPrereq.get(node.id)?.length ?? 0;
      const isOrphan = inDegree === 0 && outDegree === 0;
      if (isOrphan) orphanCount += 1;

      const positioned: PositionedSkillNode = {
        node,
        layer: l,
        row: rowIdx,
        x,
        y,
        width: nodeWidth,
        height: nodeHeight,
        inDegree,
        outDegree,
        isOrphan,
      };
      positionedNodes.push(positioned);
      positionedById.set(node.id, positioned);
    });
  }

  // Route smooth cubic Bézier edges from prerequisite (right) -> dependent (left)
  const routedEdges: RoutedSkillEdge[] = [];
  for (const e of activeEdges) {
    const fromNode = positionedById.get(e.prerequisiteSkillId);
    const toNode = positionedById.get(e.skillId);
    if (!fromNode || !toNode) continue;

    // Prerequisite sits to the right of dependent in RTL, so exit its left edge and enter dependent's right edge
    const flowsRightToLeft = fromNode.x > toNode.x;
    const fromX = flowsRightToLeft ? fromNode.x : fromNode.x + fromNode.width;
    const fromY = fromNode.y + fromNode.height / 2;
    const toX = flowsRightToLeft ? toNode.x + toNode.width : toNode.x;
    const toY = toNode.y + toNode.height / 2;

    const dx = Math.abs(toX - fromX);
    const curveOffset = Math.max(36, dx * 0.45);
    const cp1X = flowsRightToLeft ? fromX - curveOffset : fromX + curveOffset;
    const cp2X = flowsRightToLeft ? toX + curveOffset : toX - curveOffset;

    const pathD = `M ${fromX} ${fromY} C ${cp1X} ${fromY}, ${cp2X} ${toY}, ${toX} ${toY}`;

    routedEdges.push({
      key: edgeKey(e.prerequisiteSkillId, e.skillId),
      skillId: e.skillId,
      prerequisiteSkillId: e.prerequisiteSkillId,
      strength: e.strength,
      fromX,
      fromY,
      toX,
      toY,
      pathD,
    });
  }

  const layerCount = maxLayer + 1;
  const width = Math.max(640, paddingX * 2 + layerCount * nodeWidth + Math.max(0, layerCount - 1) * colGap);
  const height = Math.max(
    360,
    paddingY * 2 + maxRowsInAnyLayer * nodeHeight + Math.max(0, maxRowsInAnyLayer - 1) * rowGap
  );

  return {
    positionedNodes,
    routedEdges,
    width,
    height,
    layerCount,
    orphanCount,
  };
}

export interface SkillDependencyChain {
  ancestorIds: Set<number>;
  descendantIds: Set<number>;
  directPrerequisiteIds: Set<number>;
  directDependentIds: Set<number>;
  highlightedEdgeKeys: Set<string>;
}

/**
 * Extracts the complete upstream (prerequisite ancestors) and downstream (dependent descendants)
 * chain for a selected skill node so the interactive DAG can spotlight its full pedagogical lineage.
 */
export function getSkillDependencyChain(
  selectedSkillId: number | null,
  edges: readonly SkillGraphEdgeInput[]
): SkillDependencyChain {
  const ancestorIds = new Set<number>();
  const descendantIds = new Set<number>();
  const directPrerequisiteIds = new Set<number>();
  const directDependentIds = new Set<number>();
  const highlightedEdgeKeys = new Set<string>();

  if (selectedSkillId === null) {
    return {
      ancestorIds,
      descendantIds,
      directPrerequisiteIds,
      directDependentIds,
      highlightedEdgeKeys,
    };
  }

  const prereqMap = new Map<number, number[]>();
  const depMap = new Map<number, number[]>();

  for (const e of edges) {
    const p = prereqMap.get(e.skillId);
    if (p) p.push(e.prerequisiteSkillId);
    else prereqMap.set(e.skillId, [e.prerequisiteSkillId]);

    const d = depMap.get(e.prerequisiteSkillId);
    if (d) d.push(e.skillId);
    else depMap.set(e.prerequisiteSkillId, [e.skillId]);
  }

  for (const pid of prereqMap.get(selectedSkillId) ?? []) {
    directPrerequisiteIds.add(pid);
  }
  for (const did of depMap.get(selectedSkillId) ?? []) {
    directDependentIds.add(did);
  }

  // Walk upstream (ancestors)
  const upQueue: number[] = [selectedSkillId];
  const upVisited = new Set<number>([selectedSkillId]);
  while (upQueue.length > 0) {
    const curr = upQueue.shift()!;
    for (const prereqId of prereqMap.get(curr) ?? []) {
      highlightedEdgeKeys.add(edgeKey(prereqId, curr));
      if (!upVisited.has(prereqId)) {
        upVisited.add(prereqId);
        ancestorIds.add(prereqId);
        upQueue.push(prereqId);
      }
    }
  }

  // Walk downstream (descendants)
  const downQueue: number[] = [selectedSkillId];
  const downVisited = new Set<number>([selectedSkillId]);
  while (downQueue.length > 0) {
    const curr = downQueue.shift()!;
    for (const depId of depMap.get(curr) ?? []) {
      highlightedEdgeKeys.add(edgeKey(curr, depId));
      if (!downVisited.has(depId)) {
        downVisited.add(depId);
        descendantIds.add(depId);
        downQueue.push(depId);
      }
    }
  }

  return {
    ancestorIds,
    descendantIds,
    directPrerequisiteIds,
    directDependentIds,
    highlightedEdgeKeys,
  };
}

// ============================================================================
// Secure Spreadsheet Formula Neutralization & Excel Bulk Import Validator
// ============================================================================

const FORMULA_DANGEROUS_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX injection) by prefixing
 * values starting with =, +, -, @, tab, or CR with a single apostrophe (').
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).replace(/\u0000/g, '').trim();
  if (text.length === 0) return '';
  if (FORMULA_DANGEROUS_PREFIX.test(text)) {
    return `'${text}`;
  }
  return text;
}

export interface SkillExcelColumnDef {
  key: keyof RawSkillImportRow;
  headerAr: string;
  headerEn: string;
  sample: string;
}

export const SKILL_EXCEL_COLUMNS: readonly SkillExcelColumnDef[] = [
  { key: 'subjectCode', headerAr: 'رمز المجال', headerEn: 'subjectCode', sample: 'RD' },
  { key: 'skillCode', headerAr: 'رمز المهارة', headerEn: 'skillCode', sample: 'RD-09-01' },
  {
    key: 'title',
    headerAr: 'اسم المهارة',
    headerEn: 'title',
    sample: 'تمييز الفكرة الرئيسة من التفاصيل الداعمة',
  },
  {
    key: 'description',
    headerAr: 'الوصف',
    headerEn: 'description',
    sample: 'يستخلص المتعلم الفكرة المحورية في الفقرة ويميزها عن الأمثلة والتفاصيل المساندة.',
  },
  { key: 'minGrade', headerAr: 'الصف الأدنى', headerEn: 'minGrade', sample: '4' },
  { key: 'maxGrade', headerAr: 'الصف الأعلى', headerEn: 'maxGrade', sample: '6' },
  { key: 'cognitiveLevel', headerAr: 'المستوى المعرفي', headerEn: 'cognitiveLevel', sample: 'analysis' },
  { key: 'trackType', headerAr: 'المسار', headerEn: 'trackType', sample: 'micro_skills' },
  { key: 'grammarTier', headerAr: 'مستوى النحو', headerEn: 'grammarTier', sample: '' },
  {
    key: 'learningObjectives',
    headerAr: 'أهداف التعلم',
    headerEn: 'learningObjectives',
    sample: 'تحديد الجملة المفتاحية | التفريق بين الفكرة العامة والمثال',
  },
  {
    key: 'commonErrors',
    headerAr: 'الأخطاء الشائعة',
    headerEn: 'commonErrors',
    sample: 'الخلط بين المثال الجزئي والفكرة الرئيسة',
  },
  {
    key: 'explanationContent',
    headerAr: 'شرح القاعدة',
    headerEn: 'explanationContent',
    sample: 'الفكرة الرئيسة تعبّر عن المعنى الشامل للفقرة، بينما تشرح التفاصيل والأمثلة هذه الفكرة.',
  },
  {
    key: 'prerequisiteCodes',
    headerAr: 'المتطلبات السابقة',
    headerEn: 'prerequisiteCodes',
    sample: 'RD-01-01',
  },
] as const;

export interface RawSkillImportRow {
  rowNumber?: number;
  subjectCode?: string | number | null;
  skillCode?: string | number | null;
  title?: string | number | null;
  description?: string | number | null;
  minGrade?: string | number | null;
  maxGrade?: string | number | null;
  cognitiveLevel?: string | number | null;
  trackType?: string | number | null;
  grammarTier?: string | number | null;
  learningObjectives?: string | number | null;
  commonErrors?: string | number | null;
  explanationContent?: string | number | null;
  prerequisiteCodes?: string | number | null;
}

export interface NormalizedSkillImportRow {
  rowNumber: number;
  subjectCode: ValidSubjectCode;
  skillCode: string;
  title: string;
  description: string;
  minGrade: number;
  maxGrade: number;
  cognitiveLevel: CognitiveLevel;
  trackType: TrackType;
  grammarTier: GrammarTier | null;
  learningObjectives: string[];
  commonErrors: string[];
  explanationContent: string | null;
  prerequisiteCodes: string[];
}

export type SkillImportRowStatus = 'ready_create' | 'ready_update' | 'duplicate_skip' | 'invalid';

export interface ValidatedSkillImportRow {
  rowNumber: number;
  skillCode: string;
  subjectCode: string;
  title: string;
  status: SkillImportRowStatus;
  errors: string[];
  warnings: string[];
  normalized: NormalizedSkillImportRow | null;
}

export interface SkillImportBatchValidationResult {
  rows: ValidatedSkillImportRow[];
  summary: {
    totalRows: number;
    readyToCreate: number;
    readyToUpdate: number;
    duplicatesSkipped: number;
    invalidRows: number;
    cycleErrors: number;
  };
}

const COGNITIVE_AR_MAP: Record<string, CognitiveLevel> = {
  التذكر: 'recall',
  'التذكّر': 'recall',
  الفهم: 'comprehension',
  'الفهم والاستيعاب': 'comprehension',
  التطبيق: 'application',
  التحليل: 'analysis',
  التركيب: 'synthesis',
  'التركيب والإنتاج': 'synthesis',
  التقويم: 'evaluation',
  'التقويم والنقد': 'evaluation',
};

const TRACK_AR_MAP: Record<string, TrackType> = {
  'المهارات المصغرة': 'micro_skills',
  'مسار المهارات المصغرة والتدريب المستمر': 'micro_skills',
  'بناء الملكات': 'linguistic_foundations',
  'مسار بناء الملكات اللغوية': 'linguistic_foundations',
  'النحو المتدرج': 'graded_grammar',
  'مسار النحو المتدرج': 'graded_grammar',
};

const GRAMMAR_TIER_AR_MAP: Record<string, GrammarTier> = {
  تأسيسي: 'foundational',
  متوسط: 'intermediate',
  متقدم: 'advanced',
};

function cleanCellString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u0000/g, '').trim();
}

function splitListCell(value: unknown): string[] {
  const raw = cleanCellString(value);
  if (!raw) return [];
  return raw
    .split(/[|،;\n]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 20);
}

function splitPrerequisiteCodes(value: unknown): string[] {
  const raw = cleanCellString(value);
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[|,،;\s]+/)
        .map((c) => c.trim().toUpperCase())
        .filter((c) => c.length > 0)
    )
  ).slice(0, 10);
}

/**
 * Maps an arbitrary spreadsheet row object (Arabic or English headers) into a RawSkillImportRow.
 */
export function mapSpreadsheetRowToSkillImport(
  rawObj: Record<string, unknown>,
  rowNumber: number
): RawSkillImportRow {
  const normalizedEntries = new Map<string, unknown>();
  for (const [key, value] of Object.entries(rawObj)) {
    normalizedEntries.set(key.trim().toLowerCase(), value);
  }

  const pick = (...aliases: string[]): string | number | null => {
    for (const alias of aliases) {
      const val = normalizedEntries.get(alias.trim().toLowerCase());
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return typeof val === 'number' ? val : String(val);
      }
    }
    return null;
  };

  return {
    rowNumber,
    subjectCode: pick('رمز المجال', 'المجال', 'subjectcode', 'subject_code', 'domain'),
    skillCode: pick('رمز المهارة', 'كود المهارة', 'skillcode', 'skill_code', 'code'),
    title: pick('اسم المهارة', 'عنوان المهارة', 'المهارة', 'title', 'skill_title'),
    description: pick('الوصف', 'وصف المهارة', 'description'),
    minGrade: pick('الصف الأدنى', 'من صف', 'mingrade', 'min_grade'),
    maxGrade: pick('الصف الأعلى', 'إلى صف', 'maxgrade', 'max_grade'),
    cognitiveLevel: pick('المستوى المعرفي', 'cognitivelevel', 'cognitive_level'),
    trackType: pick('المسار', 'المسار التعليمي', 'tracktype', 'track_type'),
    grammarTier: pick('مستوى النحو', 'grammartier', 'grammar_tier'),
    learningObjectives: pick('أهداف التعلم', 'الأهداف', 'learningobjectives', 'learning_objectives'),
    commonErrors: pick('الأخطاء الشائعة', 'commonerrors', 'common_errors'),
    explanationContent: pick('شرح القاعدة', 'الشرح', 'explanationcontent', 'explanation_content'),
    prerequisiteCodes: pick(
      'المتطلبات السابقة',
      'المتطلب السابق',
      'prerequisitecodes',
      'prerequisite_codes',
      'prerequisites'
    ),
  };
}

/**
 * Validates a full batch of imported skill rows including:
 * - Strict field validation (codes, grades, enums, lengths)
 * - In-file duplicate detection & DB duplicate strategy ('skip' | 'update')
 * - Prerequisite reference resolution (existing DB codes + other rows in the same batch)
 * - Full combined DAG cycle detection across existing DB edges + incoming batch edges
 */
export function validateSkillImportBatch(params: {
  rows: readonly RawSkillImportRow[];
  existingSkillCodes: ReadonlySet<string>;
  existingPrerequisiteEdgesByCode: ReadonlyArray<{ skillCode: string; prerequisiteCode: string }>;
  duplicateStrategy: 'skip' | 'update';
}): SkillImportBatchValidationResult {
  const { rows, existingSkillCodes, existingPrerequisiteEdgesByCode, duplicateStrategy } = params;
  const boundedRows = rows.slice(0, SKILL_IMPORT_MAX_ROWS);

  const seenCodesInFile = new Set<string>();
  const validated: ValidatedSkillImportRow[] = [];

  // Pass 1: Field-level & duplicate validation
  for (let i = 0; i < boundedRows.length; i += 1) {
    const raw = boundedRows[i];
    const rowNumber = raw.rowNumber ?? i + 2;
    const errors: string[] = [];
    const warnings: string[] = [];

    const skillCode = cleanCellString(raw.skillCode).toUpperCase();
    let subjectCode = cleanCellString(raw.subjectCode).toUpperCase();
    if (!subjectCode && skillCode.includes('-')) {
      subjectCode = skillCode.split('-')[0] ?? '';
    }

    const title = cleanCellString(raw.title);
    const description = cleanCellString(raw.description);

    if (!VALID_SUBJECT_CODES.includes(subjectCode as ValidSubjectCode)) {
      errors.push(
        `رمز المجال غير صالح (${subjectCode || 'فارغ'}). القيم المقبولة: ${VALID_SUBJECT_CODES.join(', ')}.`
      );
    }

    if (!skillCode || !isValidSkillCode(skillCode)) {
      errors.push('رمز المهارة غير صالح (مثال: RD-01-01 أو GR-FA-01).');
    } else if (subjectCode && !skillCode.startsWith(`${subjectCode}-`)) {
      errors.push(`بادئة رمز المهارة (${skillCode}) لا تطابق رمز المجال (${subjectCode}).`);
    }

    if (skillCode && seenCodesInFile.has(skillCode)) {
      errors.push(`رمز المهارة «${skillCode}» مكرر داخل نفس الملف.`);
    } else if (skillCode) {
      seenCodesInFile.add(skillCode);
    }

    if (title.length < 3 || title.length > 180) {
      errors.push('اسم المهارة يجب أن يتراوح بين 3 و180 حرفًا.');
    }

    if (description.length < 10 || description.length > 2000) {
      errors.push('وصف المهارة يجب أن يتراوح بين 10 و2000 حرف.');
    }

    const minGrade = Number.parseInt(cleanCellString(raw.minGrade) || '4', 10);
    const maxGrade = Number.parseInt(cleanCellString(raw.maxGrade) || String(minGrade), 10);
    if (!isValidGradeRange(minGrade, maxGrade)) {
      errors.push('نطاق الصفوف غير صالح (يجب أن يكون بين الصف 1 و12 مع الصف الأدنى ≤ الصف الأعلى).');
    }

    const rawCog = cleanCellString(raw.cognitiveLevel);
    const cogLower = rawCog.toLowerCase();
    let cognitiveLevel: CognitiveLevel = 'comprehension';
    if (!rawCog) {
      cognitiveLevel = 'comprehension';
    } else if ((COGNITIVE_LEVELS as readonly string[]).includes(cogLower)) {
      cognitiveLevel = cogLower as CognitiveLevel;
    } else if (COGNITIVE_AR_MAP[rawCog]) {
      cognitiveLevel = COGNITIVE_AR_MAP[rawCog];
    } else {
      errors.push(`المستوى المعرفي غير معروف: «${rawCog}».`);
    }

    const rawTrack = cleanCellString(raw.trackType);
    const trackLower = rawTrack.toLowerCase();
    let trackType: TrackType = 'micro_skills';
    if (!rawTrack) {
      trackType = 'micro_skills';
    } else if ((TRACK_TYPES as readonly string[]).includes(trackLower)) {
      trackType = trackLower as TrackType;
    } else if (TRACK_AR_MAP[rawTrack]) {
      trackType = TRACK_AR_MAP[rawTrack];
    } else {
      errors.push(`المسار التعليمي غير معروف: «${rawTrack}».`);
    }

    const rawTier = cleanCellString(raw.grammarTier);
    const tierLower = rawTier.toLowerCase();
    let grammarTier: GrammarTier | null = null;
    if (rawTier) {
      if ((GRAMMAR_TIERS as readonly string[]).includes(tierLower)) {
        grammarTier = tierLower as GrammarTier;
      } else if (GRAMMAR_TIER_AR_MAP[rawTier]) {
        grammarTier = GRAMMAR_TIER_AR_MAP[rawTier];
      } else {
        errors.push(`مستوى النحو غير معروف: «${rawTier}».`);
      }
    }

    const learningObjectives = splitListCell(raw.learningObjectives);
    const commonErrors = splitListCell(raw.commonErrors);
    const explanationRaw = cleanCellString(raw.explanationContent);
    const explanationContent = explanationRaw.length > 0 ? explanationRaw.slice(0, 4000) : null;
    const prerequisiteCodes = splitPrerequisiteCodes(raw.prerequisiteCodes);

    for (const pCode of prerequisiteCodes) {
      if (pCode === skillCode) {
        errors.push(`لا يمكن ربط المهارة «${skillCode}» بنفسها كمتطلب سابق.`);
      } else if (!isValidSkillCode(pCode)) {
        errors.push(`رمز المتطلب السابق «${pCode}» غير صالح الصيغة.`);
      }
    }

    const existsInDb = existingSkillCodes.has(skillCode);
    let status: SkillImportRowStatus;
    if (errors.length > 0) {
      status = 'invalid';
    } else if (existsInDb) {
      status = duplicateStrategy === 'update' ? 'ready_update' : 'duplicate_skip';
      if (status === 'duplicate_skip') {
        warnings.push('المهارة موجودة مسبقًا وسيتم تخطيها وفق الإعداد المختار.');
      }
    } else {
      status = 'ready_create';
    }

    const normalized: NormalizedSkillImportRow | null =
      errors.length === 0
        ? {
            rowNumber,
            subjectCode: subjectCode as ValidSubjectCode,
            skillCode,
            title,
            description,
            minGrade,
            maxGrade,
            cognitiveLevel,
            trackType,
            grammarTier,
            learningObjectives,
            commonErrors,
            explanationContent,
            prerequisiteCodes,
          }
        : null;

    validated.push({
      rowNumber,
      skillCode,
      subjectCode,
      title,
      status,
      errors,
      warnings,
      normalized,
    });
  }

  // Pass 2: Verify prerequisite existence & combined DAG acyclicity across DB + batch
  const availableCodes = new Set<string>(existingSkillCodes);
  for (const r of validated) {
    if (r.status === 'ready_create' || r.status === 'ready_update') {
      availableCodes.add(r.skillCode);
    }
  }

  // Build adjacency map: skillCode -> Set<prerequisiteCode>
  const combinedPrereqs = new Map<string, Set<string>>();
  for (const e of existingPrerequisiteEdgesByCode) {
    const s = e.skillCode.toUpperCase();
    const p = e.prerequisiteCode.toUpperCase();
    const set = combinedPrereqs.get(s) ?? new Set<string>();
    set.add(p);
    combinedPrereqs.set(s, set);
  }

  const wouldCreateCodeCycle = (skillCode: string, prereqCode: string): boolean => {
    if (skillCode === prereqCode) return true;
    const visited = new Set<string>();
    const stack: string[] = [prereqCode];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      if (curr === skillCode) return true;
      if (visited.has(curr)) continue;
      visited.add(curr);
      const nextPrereqs = combinedPrereqs.get(curr);
      if (nextPrereqs) {
        for (const np of nextPrereqs) {
          if (!visited.has(np)) stack.push(np);
        }
      }
    }
    return false;
  };

  let cycleErrors = 0;
  for (const r of validated) {
    if ((r.status !== 'ready_create' && r.status !== 'ready_update') || !r.normalized) {
      continue;
    }

    for (const pCode of r.normalized.prerequisiteCodes) {
      if (!availableCodes.has(pCode)) {
        r.errors.push(`المتطلب السابق «${pCode}» غير موجود في المنصة ولا في ملف الاستيراد.`);
        r.status = 'invalid';
        r.normalized = null;
        break;
      }

      if (wouldCreateCodeCycle(r.skillCode, pCode)) {
        r.errors.push(
          `ربط «${r.skillCode}» بالمتطلب السابق «${pCode}» يشكّل حلقة دائرية مرفوضة في شجرة المهارات.`
        );
        r.status = 'invalid';
        r.normalized = null;
        cycleErrors += 1;
        break;
      }

      const set = combinedPrereqs.get(r.skillCode) ?? new Set<string>();
      set.add(pCode);
      combinedPrereqs.set(r.skillCode, set);
    }
  }

  let readyToCreate = 0;
  let readyToUpdate = 0;
  let duplicatesSkipped = 0;
  let invalidRows = 0;

  for (const r of validated) {
    if (r.status === 'ready_create') readyToCreate += 1;
    else if (r.status === 'ready_update') readyToUpdate += 1;
    else if (r.status === 'duplicate_skip') duplicatesSkipped += 1;
    else invalidRows += 1;
  }

  return {
    rows: validated,
    summary: {
      totalRows: validated.length,
      readyToCreate,
      readyToUpdate,
      duplicatesSkipped,
      invalidRows,
      cycleErrors,
    },
  };
}
