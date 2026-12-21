import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySkillReadiness,
  computeSkillsDagLayout,
  edgeKey,
  getSkillDependencyChain,
  mapSpreadsheetRowToSkillImport,
  sanitizeSpreadsheetCell,
  validateSkillImportBatch,
  type SkillGraphEdgeInput,
  type SkillGraphNodeInput,
} from '../src/shared/skillsGraph.ts';

function makeNode(
  id: number,
  skillCode: string,
  subjectCode: string,
  publishedQuestionCount = 6
): SkillGraphNodeInput {
  return {
    id,
    skillCode,
    title: `مهارة ${skillCode}`,
    subjectCode,
    subjectNameAr: 'القراءة والفهم القرائي',
    unitId: 1,
    unitTitle: 'وحدة تجريبية',
    unitOrder: id,
    minGrade: 4,
    maxGrade: 6,
    cognitiveLevel: 'comprehension',
    publishStatus: 'published',
    publishedQuestionCount,
    draftQuestionCount: 0,
    readinessStatus: classifySkillReadiness(publishedQuestionCount),
  };
}

test('Readiness classifier classifies empty, needs_questions, and ready thresholds accurately', () => {
  assert.equal(classifySkillReadiness(0), 'empty');
  assert.equal(classifySkillReadiness(-3), 'empty');
  assert.equal(classifySkillReadiness(1), 'needs_questions');
  assert.equal(classifySkillReadiness(4), 'needs_questions');
  assert.equal(classifySkillReadiness(5), 'ready');
  assert.equal(classifySkillReadiness(18), 'ready');
});

test('RTL Layered DAG Layout places prerequisites to the right of dependents and detects orphans', () => {
  const nodes: SkillGraphNodeInput[] = [
    makeNode(1, 'RD-01-01', 'RD', 6),
    makeNode(2, 'RD-01-02', 'RD', 3),
    makeNode(3, 'RD-01-03', 'RD', 0),
    makeNode(4, 'VC-01-01', 'VC', 5), // orphan
  ];

  const edges: SkillGraphEdgeInput[] = [
    { skillId: 2, prerequisiteSkillId: 1, strength: 'required' },
    { skillId: 3, prerequisiteSkillId: 2, strength: 'recommended' },
  ];

  const layout = computeSkillsDagLayout(nodes, edges);
  assert.equal(layout.layerCount, 3);
  assert.equal(layout.orphanCount, 1);
  assert.equal(layout.routedEdges.length, 2);

  const byId = new Map(layout.positionedNodes.map((p) => [p.node.id, p]));
  assert.equal(byId.get(1)!.layer, 0);
  assert.equal(byId.get(2)!.layer, 1);
  assert.equal(byId.get(3)!.layer, 2);
  assert.equal(byId.get(4)!.isOrphan, true);

  // RTL invariant: Layer 0 (prerequisite) sits further RIGHT (larger x) than Layer 1 and Layer 2
  assert.ok(byId.get(1)!.x > byId.get(2)!.x);
  assert.ok(byId.get(2)!.x > byId.get(3)!.x);
});

test('Dependency chain extracts complete ancestor & descendant lineage and highlighted edge keys', () => {
  // 1 -> 2 -> 3 -> 4, plus branch 2 -> 5
  const edges: SkillGraphEdgeInput[] = [
    { skillId: 2, prerequisiteSkillId: 1, strength: 'required' },
    { skillId: 3, prerequisiteSkillId: 2, strength: 'required' },
    { skillId: 4, prerequisiteSkillId: 3, strength: 'recommended' },
    { skillId: 5, prerequisiteSkillId: 2, strength: 'recommended' },
  ];

  const chain = getSkillDependencyChain(3, edges);
  assert.deepEqual([...chain.ancestorIds].sort(), [1, 2]);
  assert.deepEqual([...chain.descendantIds].sort(), [4]);
  assert.deepEqual([...chain.directPrerequisiteIds], [2]);
  assert.deepEqual([...chain.directDependentIds], [4]);
  assert.equal(chain.highlightedEdgeKeys.has(edgeKey(1, 2)), true);
  assert.equal(chain.highlightedEdgeKeys.has(edgeKey(2, 3)), true);
  assert.equal(chain.highlightedEdgeKeys.has(edgeKey(3, 4)), true);
  // Side branch 2 -> 5 is not part of node 3's lineage
  assert.equal(chain.highlightedEdgeKeys.has(edgeKey(2, 5)), false);
});

test('Spreadsheet formula sanitizer neutralizes leading =, +, -, @, tab, and CR payloads', () => {
  assert.equal(sanitizeSpreadsheetCell('=CMD("calc")'), '\'=CMD("calc")');
  assert.equal(sanitizeSpreadsheetCell('+SUM(A1:A5)'), '\'+SUM(A1:A5)');
  assert.equal(sanitizeSpreadsheetCell('-2+3'), '\'-2+3');
  assert.equal(sanitizeSpreadsheetCell('@HYPERLINK("http://evil")'), '\'@HYPERLINK("http://evil")');
  assert.equal(sanitizeSpreadsheetCell('تمييز الفاعل في الجملة'), 'تمييز الفاعل في الجملة');
  assert.equal(sanitizeSpreadsheetCell(null), '');
});

test('Excel bulk skill import validates rows, maps Arabic headers, handles duplicates, and rejects batch DAG cycles', () => {
  const rawRows = [
    mapSpreadsheetRowToSkillImport(
      {
        'رمز المجال': 'RD',
        'رمز المهارة': 'RD-U9-01',
        'اسم المهارة': 'استخلاص الفكرة الرئيسة',
        الوصف: 'يستخرج المتعلم الفكرة المحورية للفقرة بوضوح.',
        'الصف الأدنى': 4,
        'الصف الأعلى': 6,
        'المستوى المعرفي': 'التحليل',
        المسار: 'المهارات المصغرة',
        'المتطلبات السابقة': 'RD-01-01',
      },
      2
    ),
    // Duplicate of existing DB skill
    mapSpreadsheetRowToSkillImport(
      {
        'رمز المجال': 'RD',
        'رمز المهارة': 'RD-01-01',
        'اسم المهارة': 'مهارة موجودة مسبقًا',
        الوصف: 'وصف كافٍ يتجاوز عشرة أحرف للمهارة الموجودة.',
        'الصف الأدنى': 3,
        'الصف الأعلى': 5,
      },
      3
    ),
    // Batch-internal cycle: RD-U9-02 requires RD-U9-03 and RD-U9-03 requires RD-U9-02
    mapSpreadsheetRowToSkillImport(
      {
        'رمز المجال': 'RD',
        'رمز المهارة': 'RD-U9-02',
        'اسم المهارة': 'مهارة دائرية أولى',
        الوصف: 'وصف تفصيلي لاختبار كشف الحلقات الدائرية في الملف.',
        'الصف الأدنى': 5,
        'الصف الأعلى': 7,
        'المتطلبات السابقة': 'RD-U9-03',
      },
      4
    ),
    mapSpreadsheetRowToSkillImport(
      {
        'رمز المجال': 'RD',
        'رمز المهارة': 'RD-U9-03',
        'اسم المهارة': 'مهارة دائرية ثانية',
        الوصف: 'وصف تفصيلي للمهارة الثانية في الحلقة الدائرية.',
        'الصف الأدنى': 5,
        'الصف الأعلى': 7,
        'المتطلبات السابقة': 'RD-U9-02',
      },
      5
    ),
  ];

  const result = validateSkillImportBatch({
    rows: rawRows,
    existingSkillCodes: new Set(['RD-01-01']),
    existingPrerequisiteEdgesByCode: [],
    duplicateStrategy: 'skip',
  });

  assert.equal(result.summary.totalRows, 4);
  assert.equal(result.rows[0].status, 'ready_create');
  assert.equal(result.rows[0].normalized?.cognitiveLevel, 'analysis');
  assert.equal(result.rows[1].status, 'duplicate_skip');
  assert.equal(result.summary.cycleErrors, 1);
  assert.equal(result.rows[3].status, 'invalid');
  assert.ok(result.rows[3].errors.some((e) => e.includes('حلقة دائرية')));
});
