import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  diagnosticAssessments,
  questions,
  skills,
  skillUnits,
  students,
  studentSkillMastery,
  subjects,
} from '../db/schema.ts';
import type { DiagnosticGapMap } from '../shared/competitiveFeatures.ts';
import type { MasteryStatus } from '../shared/mastery.ts';
import type { GrammarTier, TrackType } from '../shared/skills.ts';
import {
  applySequentialUnitGating,
  computeUnitMasteryProgress,
  isStaffRoleBypassingUnitLocks,
  pickRecommendedUnitMicroSkillId,
  type SkillUnitDto,
  type SkillUnitMicroSkillDto,
} from '../shared/skillUnits.ts';
import { recordAuditLog } from './auditRepository.ts';
import { ensureDefaultSkillUnitsSeeded } from './skillUnitsSeed.ts';

function toNumber(val: string | number | null | undefined, fallback = 0): number {
  if (val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Extracts unitIds where the student demonstrated strong mastery (>= 80% accuracy, zero gaps)
 * in a completed Diagnostic Placement assessment, granting diagnostic fast-track progression.
 */
async function loadDiagnosticMasteredUnitIds(params: {
  organizationId: number;
  studentId: number;
}): Promise<Set<number>> {
  const rows = await withDbRetry(() =>
    db
      .select({ gapMapJson: diagnosticAssessments.gapMapJson })
      .from(diagnosticAssessments)
      .where(
        and(
          eq(diagnosticAssessments.organizationId, params.organizationId),
          eq(diagnosticAssessments.studentId, params.studentId),
          eq(diagnosticAssessments.status, 'completed')
        )
      )
      .orderBy(desc(diagnosticAssessments.completedAt))
      .limit(5)
  );

  const masteredUnits = new Set<number>();
  for (const row of rows) {
    const gapMap = row.gapMapJson as unknown as DiagnosticGapMap | null;
    if (!gapMap || !Array.isArray(gapMap.skillBreakdown)) continue;

    const unitTotals = new Map<
      number,
      { attempted: number; correct: number; hasGap: boolean }
    >();
    for (const item of gapMap.skillBreakdown) {
      if (!item.unitId) continue;
      const existing = unitTotals.get(item.unitId) ?? {
        attempted: 0,
        correct: 0,
        hasGap: false,
      };
      existing.attempted += item.attempted;
      existing.correct += item.correct;
      if (item.band === 'gap') existing.hasGap = true;
      unitTotals.set(item.unitId, existing);
    }

    for (const [unitId, agg] of unitTotals) {
      if (agg.attempted >= 2 && !agg.hasGap && agg.correct / agg.attempted >= 0.8) {
        masteredUnits.add(unitId);
      }
    }
  }

  return masteredUnits;
}

export async function listSkillUnitsWithProgress(params: {
  organizationId: number | null;
  actorUserId: number;
  actorRole?: string;
  subjectCode?: string;
  trackType?: string;
  includeDrafts?: boolean;
}): Promise<SkillUnitDto[]> {
  await ensureDefaultSkillUnitsSeeded();

  // Always load all units for the requested subject(s) without filtering by trackType first
  // so strict sequential locking within each subjectCode is always accurate.
  const unitConditions: SQL[] = [];
  if (!params.includeDrafts) {
    unitConditions.push(eq(skillUnits.publishStatus, 'published'));
  }
  if (params.subjectCode && params.subjectCode !== 'all') {
    unitConditions.push(eq(subjects.code, params.subjectCode.toUpperCase()));
  }

  const unitRows = await withDbRetry(() =>
    db
      .select({
        unit: skillUnits,
        subjectCode: subjects.code,
        subjectNameAr: subjects.nameAr,
      })
      .from(skillUnits)
      .innerJoin(subjects, eq(skillUnits.subjectId, subjects.id))
      .where(unitConditions.length > 0 ? and(...unitConditions) : undefined)
      .orderBy(asc(skillUnits.sortOrder), asc(skillUnits.id))
  );

  if (unitRows.length === 0) return [];

  const unitIds = unitRows.map((r) => r.unit.id);

  const [microSkillRows, questionCounts] = await withDbRetry(() =>
    Promise.all([
      db
        .select()
        .from(skills)
        .where(
          and(
            inArray(skills.unitId, unitIds),
            params.includeDrafts ? undefined : eq(skills.publishStatus, 'published')
          )
        )
        .orderBy(asc(skills.unitOrder), asc(skills.id)),
      db
        .select({
          skillId: questions.skillId,
          count: sql<number>`count(*)::int`,
        })
        .from(questions)
        .where(
          and(eq(questions.reviewStatus, 'approved'), eq(questions.publishStatus, 'published'))
        )
        .groupBy(questions.skillId),
    ])
  );

  const qCountMap = new Map<number, number>();
  for (const row of questionCounts) {
    qCountMap.set(row.skillId, row.count);
  }

  // Resolve student mastery & diagnostic exemptions in active organization if present
  const masteryBySkillId = new Map<
    number,
    { masteryScore: number; attemptsCount: number; verificationStatus: MasteryStatus }
  >();
  let diagnosticMasteredUnitIds = new Set<number>();

  if (params.organizationId !== null) {
    const [studentRow] = await withDbRetry(() =>
      db
        .select({ id: students.id })
        .from(students)
        .where(
          and(
            eq(students.organizationId, params.organizationId!),
            eq(students.userId, params.actorUserId)
          )
        )
        .limit(1)
    );

    if (studentRow) {
      const skillIds = microSkillRows.map((s) => s.id);
      const [masteryRows, diagMastered] = await Promise.all([
        skillIds.length > 0
          ? withDbRetry(() =>
              db
                .select()
                .from(studentSkillMastery)
                .where(
                  and(
                    eq(studentSkillMastery.organizationId, params.organizationId!),
                    eq(studentSkillMastery.studentId, studentRow.id),
                    inArray(studentSkillMastery.skillId, skillIds)
                  )
                )
            )
          : Promise.resolve([]),
        loadDiagnosticMasteredUnitIds({
          organizationId: params.organizationId,
          studentId: studentRow.id,
        }),
      ]);

      diagnosticMasteredUnitIds = diagMastered;

      for (const m of masteryRows) {
        masteryBySkillId.set(m.skillId, {
          masteryScore: Math.round(toNumber(m.masteryScore)),
          attemptsCount: m.attemptsCount,
          verificationStatus: m.verificationStatus as MasteryStatus,
        });
      }
    }
  }

  const microByUnitId = new Map<number, typeof microSkillRows>();
  for (const s of microSkillRows) {
    if (!s.unitId) continue;
    const list = microByUnitId.get(s.unitId);
    if (list) list.push(s);
    else microByUnitId.set(s.unitId, [s]);
  }

  const ungatedUnits = unitRows.map(({ unit, subjectCode, subjectNameAr }) => {
    const unitSkills = microByUnitId.get(unit.id) ?? [];

    // Total question pool inside this unit (used for the mixed mastery exam count display)
    const totalUnitQuestions = unitSkills.reduce(
      (sum, s) => sum + (qCountMap.get(s.id) ?? 0),
      0
    );

    const rawMicros = unitSkills.map((s, idx) => {
      const m = masteryBySkillId.get(s.id);
      return {
        skillId: s.id,
        skillCode: s.skillCode,
        microSkillTag: s.microSkillTag || `${idx + 1}`,
        unitOrder: s.unitOrder ?? idx + 1,
        title: s.title,
        description: s.description,
        isUnitMasteryExam: Boolean(s.isUnitMasteryExam),
        publishedQuestionCount: s.isUnitMasteryExam
          ? totalUnitQuestions
          : qCountMap.get(s.id) ?? 0,
        masteryScore: m?.masteryScore ?? 0,
        attemptsCount: m?.attemptsCount ?? 0,
        verificationStatus: (m?.verificationStatus ?? 'unverified') as MasteryStatus,
        recommendedNext: false,
      };
    });

    const recommendedId = pickRecommendedUnitMicroSkillId(rawMicros);
    const microSkills: SkillUnitMicroSkillDto[] = rawMicros.map((ms) => ({
      ...ms,
      recommendedNext: recommendedId === ms.skillId,
    }));

    const progress = computeUnitMasteryProgress(microSkills);

    return {
      id: unit.id,
      unitCode: unit.unitCode,
      subjectId: unit.subjectId,
      subjectCode,
      subjectNameAr,
      title: unit.title,
      subtitle: unit.subtitle,
      description: unit.description,
      trackType: unit.trackType as TrackType,
      grammarTier: (unit.grammarTier as GrammarTier | null) ?? null,
      minGrade: unit.minGrade,
      maxGrade: unit.maxGrade,
      sortOrder: unit.sortOrder,
      publishStatus: unit.publishStatus as 'draft' | 'published' | 'archived',
      ...progress,
      microSkills,
    };
  });

  const bypassLocksForStaff = isStaffRoleBypassingUnitLocks(params.actorRole);
  const gatedUnits = applySequentialUnitGating(ungatedUnits, {
    bypassLocksForStaff,
    diagnosticMasteredUnitIds,
  });

  if (params.trackType && params.trackType !== 'all') {
    return gatedUnits.filter((u) => u.trackType === params.trackType);
  }

  return gatedUnits;
}

/**
 * Server-side strict sequential gate check invoked before starting any student practice session.
 */
export async function checkSkillUnitSequentialAccess(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: string;
  skillId: number;
}): Promise<
  | { unlocked: true }
  | {
      unlocked: false;
      reasonAr: string;
      requiredUnitId: number | null;
      requiredUnitTitle: string | null;
    }
> {
  if (isStaffRoleBypassingUnitLocks(params.actorRole)) {
    return { unlocked: true };
  }

  const [skillInfo] = await withDbRetry(() =>
    db
      .select({
        unitId: skills.unitId,
        subjectCode: subjects.code,
      })
      .from(skills)
      .innerJoin(subjects, eq(skills.subjectId, subjects.id))
      .where(eq(skills.id, params.skillId))
      .limit(1)
  );

  if (!skillInfo || !skillInfo.unitId) {
    return { unlocked: true };
  }

  const subjectUnits = await listSkillUnitsWithProgress({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    subjectCode: skillInfo.subjectCode,
    includeDrafts: false,
  });

  const targetUnit = subjectUnits.find((u) => u.id === skillInfo.unitId);
  if (!targetUnit || !targetUnit.isLocked) {
    return { unlocked: true };
  }

  return {
    unlocked: false,
    reasonAr:
      targetUnit.unlockReasonAr ||
      'هذه الوحدة مغلقة حاليًا ضمن المسار التسلسلي؛ أتقن الوحدة السابقة أولًا لفتحها.',
    requiredUnitId: targetUnit.unlockRequirementUnitId,
    requiredUnitTitle: targetUnit.unlockRequirementUnitTitle,
  };
}

export async function getUnitSkillPoolForExam(unitId: number): Promise<number[]> {
  const rows = await withDbRetry(() =>
    db
      .select({ id: skills.id })
      .from(skills)
      .where(and(eq(skills.unitId, unitId), eq(skills.publishStatus, 'published')))
      .orderBy(asc(skills.unitOrder), asc(skills.id))
  );
  return rows.map((r) => r.id);
}

export async function createSkillUnitWithMicroSkills(input: {
  subjectCode: string;
  unitCode: string;
  title: string;
  subtitle: string;
  description: string;
  trackType: TrackType;
  grammarTier?: GrammarTier | null;
  minGrade: number;
  maxGrade: number;
  microSkills: Array<{
    microSkillTag: string;
    title: string;
    description: string;
    isUnitMasteryExam?: boolean;
  }>;
  actorUserId: number;
  actorRole: string;
  publishStatus?: 'draft' | 'published';
  ipAddress: string | null;
}): Promise<{
  unitId: number;
  unitCode: string;
  createdMicroSkillsCount: number;
  publishStatus: 'draft' | 'published';
}> {
  const [subject] = await withDbRetry(() =>
    db
      .select()
      .from(subjects)
      .where(eq(subjects.code, input.subjectCode.toUpperCase()))
      .limit(1)
  );
  if (!subject) {
    throw new Error('المجال اللغوي المحدد غير موجود.');
  }

  const normalizedUnitCode = input.unitCode.trim().toUpperCase();
  const effectivePublishStatus: 'draft' | 'published' = input.publishStatus ?? 'published';

  const result = await withDbRetry(() =>
    db.transaction(async (tx) => {
      const [createdUnit] = await tx
        .insert(skillUnits)
        .values({
          subjectId: subject.id,
          unitCode: normalizedUnitCode,
          title: input.title.trim(),
          subtitle: input.subtitle.trim(),
          description: input.description.trim(),
          trackType: input.trackType,
          grammarTier: input.trackType === 'graded_grammar' ? input.grammarTier ?? 'intermediate' : null,
          minGrade: input.minGrade,
          maxGrade: input.maxGrade,
          publishStatus: effectivePublishStatus,
          createdByUserId: input.actorUserId,
        })
        .returning();

      let count = 0;
      for (let i = 0; i < input.microSkills.length; i += 1) {
        const ms = input.microSkills[i];
        const order = i + 1;
        const skillCode = `${normalizedUnitCode}-${String(order).padStart(2, '0')}`;
        await tx.insert(skills).values({
          subjectId: subject.id,
          unitId: createdUnit.id,
          unitOrder: order,
          microSkillTag: ms.microSkillTag.trim(),
          isUnitMasteryExam: Boolean(ms.isUnitMasteryExam),
          skillCode,
          title: ms.title.trim(),
          description: ms.description.trim(),
          minGrade: input.minGrade,
          maxGrade: input.maxGrade,
          cognitiveLevel: ms.isUnitMasteryExam ? 'evaluation' : 'application',
          trackType: input.trackType,
          grammarTier:
            input.trackType === 'graded_grammar' ? input.grammarTier ?? 'intermediate' : null,
          publishStatus: effectivePublishStatus,
          createdByUserId: input.actorUserId,
        });
        count += 1;
      }

      return {
        unitId: createdUnit.id,
        unitCode: createdUnit.unitCode,
        createdMicroSkillsCount: count,
        publishStatus: effectivePublishStatus,
      };
    })
  );

  await recordAuditLog({
    organizationId: null,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: effectivePublishStatus === 'published' ? 'skill_unit.created' : 'skill_unit.proposed',
    resourceType: 'skill_unit',
    resourceId: String(result.unitId),
    metadataJson: {
      unitCode: result.unitCode,
      microSkillsCount: result.createdMicroSkillsCount,
      publishStatus: effectivePublishStatus,
    },
    ipAddress: input.ipAddress,
  });

  return result;
}

export async function approveAndPublishSkillUnit(params: {
  unitId: number;
  actorUserId: number;
  actorRole: string;
  ipAddress: string | null;
}): Promise<{ unitId: number; unitCode: string; title: string }> {
  const [unit] = await withDbRetry(() =>
    db.select().from(skillUnits).where(eq(skillUnits.id, params.unitId)).limit(1)
  );
  if (!unit) {
    throw new Error('الوحدة المهارية غير موجودة.');
  }

  await withDbRetry(() =>
    db.transaction(async (tx) => {
      await tx
        .update(skillUnits)
        .set({ publishStatus: 'published', updatedAt: new Date() })
        .where(eq(skillUnits.id, unit.id));

      await tx
        .update(skills)
        .set({ publishStatus: 'published', updatedAt: new Date() })
        .where(eq(skills.unitId, unit.id));
    })
  );

  await recordAuditLog({
    organizationId: null,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'skill_unit.published',
    resourceType: 'skill_unit',
    resourceId: String(unit.id),
    metadataJson: { unitCode: unit.unitCode, title: unit.title },
    ipAddress: params.ipAddress,
  });

  return { unitId: unit.id, unitCode: unit.unitCode, title: unit.title };
}
