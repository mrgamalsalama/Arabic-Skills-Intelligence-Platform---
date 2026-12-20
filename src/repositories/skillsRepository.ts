import { and, asc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  questions,
  skillPrerequisites,
  skills,
  subjects,
} from '../db/schema.ts';
import {
  wouldCreatePrerequisiteCycle,
  type CognitiveLevel,
  type GrammarTier,
  type PrerequisiteStrength,
  type PublishStatus,
  type TrackType,
} from '../shared/skills.ts';
import type {
  LinkedSkillRefDto,
  SkillDetailDto,
  SkillMasteryCriteria,
  SkillSummaryDto,
  SkillsDomainSummaryDto,
} from '../shared/types.ts';

const DEFAULT_MASTERY_CRITERIA: SkillMasteryCriteria = {
  minMasteryScore: 85,
  minAttempts: 6,
  minQuestionTypes: 2,
  verificationRequired: true,
};

function normalizeMasteryCriteria(raw: Record<string, unknown> | null): SkillMasteryCriteria {
  if (!raw || typeof raw !== 'object') return DEFAULT_MASTERY_CRITERIA;
  return {
    minMasteryScore:
      typeof raw.minMasteryScore === 'number' ? raw.minMasteryScore : DEFAULT_MASTERY_CRITERIA.minMasteryScore,
    minAttempts:
      typeof raw.minAttempts === 'number' ? raw.minAttempts : DEFAULT_MASTERY_CRITERIA.minAttempts,
    minQuestionTypes:
      typeof raw.minQuestionTypes === 'number'
        ? raw.minQuestionTypes
        : DEFAULT_MASTERY_CRITERIA.minQuestionTypes,
    verificationRequired:
      typeof raw.verificationRequired === 'boolean'
        ? raw.verificationRequired
        : DEFAULT_MASTERY_CRITERIA.verificationRequired,
  };
}

export interface ListSkillsFilters {
  subjectCode?: string;
  grade?: number;
  trackType?: string;
  grammarTier?: string;
  publishStatus?: string;
  q?: string;
  includeUnpublished: boolean;
}

export async function listSkills(filters: ListSkillsFilters): Promise<SkillSummaryDto[]> {
  try {
    const conditions = [];

    if (!filters.includeUnpublished) {
      conditions.push(eq(skills.publishStatus, 'published'));
    } else if (filters.publishStatus && filters.publishStatus !== 'all') {
      conditions.push(eq(skills.publishStatus, filters.publishStatus));
    }

    if (filters.subjectCode && filters.subjectCode !== 'all') {
      conditions.push(eq(subjects.code, filters.subjectCode.toUpperCase()));
    }

    if (filters.grade !== undefined) {
      conditions.push(
        and(lte(skills.minGrade, filters.grade), gte(skills.maxGrade, filters.grade))
      );
    }

    if (filters.trackType && filters.trackType !== 'all') {
      conditions.push(eq(skills.trackType, filters.trackType));
    }

    if (filters.grammarTier && filters.grammarTier !== 'all') {
      conditions.push(eq(skills.grammarTier, filters.grammarTier));
    }

    if (filters.q && filters.q.trim().length > 0) {
      const pattern = `%${filters.q.trim()}%`;
      conditions.push(
        or(
          ilike(skills.skillCode, pattern),
          ilike(skills.title, pattern),
          ilike(skills.description, pattern)
        )
      );
    }

    const rows = await db
      .select({
        skill: skills,
        subject: subjects,
      })
      .from(skills)
      .innerJoin(subjects, eq(skills.subjectId, subjects.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(subjects.sortOrder), asc(skills.skillCode));

    const [prereqCounts, depCounts, qCounts] = await Promise.all([
      db
        .select({
          skillId: skillPrerequisites.skillId,
          count: sql<number>`count(*)::int`,
        })
        .from(skillPrerequisites)
        .groupBy(skillPrerequisites.skillId),
      db
        .select({
          skillId: skillPrerequisites.prerequisiteSkillId,
          count: sql<number>`count(*)::int`,
        })
        .from(skillPrerequisites)
        .groupBy(skillPrerequisites.prerequisiteSkillId),
      db
        .select({
          skillId: questions.skillId,
          count: sql<number>`count(*)::int`,
        })
        .from(questions)
        .groupBy(questions.skillId),
    ]);

    const prereqMap = new Map(prereqCounts.map((r) => [r.skillId, r.count]));
    const depMap = new Map(depCounts.map((r) => [r.skillId, r.count]));
    const qMap = new Map(qCounts.map((r) => [r.skillId, r.count]));

    return rows.map(({ skill, subject }) => ({
      id: skill.id,
      subjectId: skill.subjectId,
      subjectCode: subject.code,
      subjectNameAr: subject.nameAr,
      unitId: skill.unitId ?? null,
      unitOrder: skill.unitOrder ?? null,
      microSkillTag: skill.microSkillTag ?? null,
      skillCode: skill.skillCode,
      title: skill.title,
      description: skill.description,
      minGrade: skill.minGrade,
      maxGrade: skill.maxGrade,
      cognitiveLevel: skill.cognitiveLevel,
      difficultyLevels: skill.difficultyLevelsJson ?? [1, 2, 3],
      trackType: skill.trackType,
      grammarTier: skill.grammarTier,
      publishStatus: skill.publishStatus,
      version: skill.version,
      prerequisiteCount: prereqMap.get(skill.id) ?? 0,
      dependentCount: depMap.get(skill.id) ?? 0,
      questionCount: qMap.get(skill.id) ?? 0,
      updatedAt: skill.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list skills:', error);
    throw new Error('تعذّر تحميل خريطة المهارات.', { cause: error });
  }
}

export async function getSkillById(
  skillId: number,
  includeUnpublished: boolean
): Promise<SkillDetailDto | null> {
  try {
    const rows = await db
      .select({
        skill: skills,
        subject: subjects,
      })
      .from(skills)
      .innerJoin(subjects, eq(skills.subjectId, subjects.id))
      .where(eq(skills.id, skillId))
      .limit(1);

    if (!rows[0]) return null;
    const { skill, subject } = rows[0];

    if (!includeUnpublished && skill.publishStatus !== 'published') {
      return null;
    }

    const [prereqRows, dependentRows, qCountRows] = await Promise.all([
      db
        .select({
          link: skillPrerequisites,
          prereqSkill: skills,
          prereqSubject: subjects,
        })
        .from(skillPrerequisites)
        .innerJoin(skills, eq(skillPrerequisites.prerequisiteSkillId, skills.id))
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(eq(skillPrerequisites.skillId, skillId))
        .orderBy(asc(skills.skillCode)),
      db
        .select({
          link: skillPrerequisites,
          depSkill: skills,
          depSubject: subjects,
        })
        .from(skillPrerequisites)
        .innerJoin(skills, eq(skillPrerequisites.skillId, skills.id))
        .innerJoin(subjects, eq(skills.subjectId, subjects.id))
        .where(eq(skillPrerequisites.prerequisiteSkillId, skillId))
        .orderBy(asc(skills.skillCode)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(questions)
        .where(eq(questions.skillId, skillId)),
    ]);

    const prerequisites: LinkedSkillRefDto[] = prereqRows.map((r) => ({
      id: r.prereqSkill.id,
      skillCode: r.prereqSkill.skillCode,
      title: r.prereqSkill.title,
      subjectCode: r.prereqSubject.code,
      strength: r.link.strength === 'recommended' ? 'recommended' : 'required',
    }));

    const dependents: LinkedSkillRefDto[] = dependentRows.map((r) => ({
      id: r.depSkill.id,
      skillCode: r.depSkill.skillCode,
      title: r.depSkill.title,
      subjectCode: r.depSubject.code,
      strength: r.link.strength === 'recommended' ? 'recommended' : 'required',
    }));

    return {
      id: skill.id,
      subjectId: skill.subjectId,
      subjectCode: subject.code,
      subjectNameAr: subject.nameAr,
      skillCode: skill.skillCode,
      title: skill.title,
      description: skill.description,
      minGrade: skill.minGrade,
      maxGrade: skill.maxGrade,
      cognitiveLevel: skill.cognitiveLevel,
      difficultyLevels: skill.difficultyLevelsJson ?? [1, 2, 3],
      trackType: skill.trackType,
      grammarTier: skill.grammarTier,
      publishStatus: skill.publishStatus,
      version: skill.version,
      prerequisiteCount: prerequisites.length,
      dependentCount: dependents.length,
      questionCount: qCountRows[0]?.count ?? 0,
      learningObjectives: skill.learningObjectivesJson ?? [],
      masteryCriteria: normalizeMasteryCriteria(skill.masteryCriteriaJson),
      commonErrors: skill.commonErrorsJson ?? [],
      explanationContent: skill.explanationContent,
      prerequisites,
      dependents,
      createdAt: skill.createdAt.toISOString(),
      updatedAt: skill.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Failed to get skill details:', error);
    throw new Error('تعذّر تحميل تفاصيل المهارة.', { cause: error });
  }
}

export async function getSkillsDomainSummary(
  includeUnpublished: boolean
): Promise<SkillsDomainSummaryDto> {
  try {
    const [allSubjects, allSkills, prereqCountRows] = await Promise.all([
      db.select().from(subjects).where(eq(subjects.isActive, true)).orderBy(asc(subjects.sortOrder)),
      includeUnpublished
        ? db.select().from(skills)
        : db.select().from(skills).where(eq(skills.publishStatus, 'published')),
      db.select({ count: sql<number>`count(*)::int` }).from(skillPrerequisites),
    ]);

    const bySubject = allSubjects.map((sub) => {
      const matched = allSkills.filter((s) => s.subjectId === sub.id);
      return {
        subjectId: sub.id,
        code: sub.code,
        nameAr: sub.nameAr,
        total: matched.length,
        published: matched.filter((s) => s.publishStatus === 'published').length,
        inReview: matched.filter((s) => s.publishStatus === 'in_review').length,
        draft: matched.filter((s) => s.publishStatus === 'draft').length,
      };
    });

    const tracks = ['micro_skills', 'linguistic_foundations', 'graded_grammar'];
    const byTrack = tracks.map((trackType) => {
      const matched = allSkills.filter((s) => s.trackType === trackType);
      return {
        trackType,
        total: matched.length,
        published: matched.filter((s) => s.publishStatus === 'published').length,
      };
    });

    return {
      bySubject,
      byTrack,
      totals: {
        total: allSkills.length,
        published: allSkills.filter((s) => s.publishStatus === 'published').length,
        inReview: allSkills.filter((s) => s.publishStatus === 'in_review').length,
        draft: allSkills.filter((s) => s.publishStatus === 'draft').length,
        prerequisiteLinks: prereqCountRows[0]?.count ?? 0,
      },
    };
  } catch (error) {
    console.error('Failed to summarize skills:', error);
    throw new Error('تعذّر تحميل إحصاءات خريطة المهارات.', { cause: error });
  }
}

export interface CreateSkillInput {
  subjectCode: string;
  skillCode: string;
  title: string;
  description: string;
  learningObjectives: string[];
  minGrade: number;
  maxGrade: number;
  cognitiveLevel: CognitiveLevel;
  difficultyLevels: number[];
  masteryCriteria: SkillMasteryCriteria;
  commonErrors: string[];
  explanationContent?: string | null;
  trackType: TrackType;
  grammarTier?: GrammarTier | null;
  publishStatus?: PublishStatus;
  prerequisiteSkillIds?: number[];
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}

export async function createSkill(input: CreateSkillInput): Promise<SkillDetailDto> {
  const normalizedCode = input.skillCode.trim().toUpperCase();
  const normalizedSubjectCode = input.subjectCode.trim().toUpperCase();

  try {
    const createdId = await db.transaction(async (tx) => {
      const [subject] = await tx
        .select()
        .from(subjects)
        .where(eq(subjects.code, normalizedSubjectCode))
        .limit(1);

      if (!subject) {
        throw new Error('المجال اللغوي المحدد غير موجود.');
      }

      const existing = await tx
        .select({ id: skills.id })
        .from(skills)
        .where(eq(skills.skillCode, normalizedCode))
        .limit(1);

      if (existing.length > 0) {
        throw new Error(`رمز المهارة ${normalizedCode} مستخدم مسبقًا.`);
      }

      const [inserted] = await tx
        .insert(skills)
        .values({
          subjectId: subject.id,
          skillCode: normalizedCode,
          title: input.title.trim(),
          description: input.description.trim(),
          learningObjectivesJson: input.learningObjectives,
          minGrade: input.minGrade,
          maxGrade: input.maxGrade,
          cognitiveLevel: input.cognitiveLevel,
          difficultyLevelsJson: input.difficultyLevels,
          masteryCriteriaJson: input.masteryCriteria as unknown as Record<string, unknown>,
          commonErrorsJson: input.commonErrors,
          explanationContent: input.explanationContent?.trim() || null,
          trackType: input.trackType,
          grammarTier: input.trackType === 'graded_grammar' ? input.grammarTier ?? 'foundational' : null,
          publishStatus: input.publishStatus ?? 'draft',
          version: 1,
          createdByUserId: input.actorUserId,
        })
        .returning();

      if (input.prerequisiteSkillIds && input.prerequisiteSkillIds.length > 0) {
        const uniquePrereqs = Array.from(new Set(input.prerequisiteSkillIds)).filter(
          (id) => id !== inserted.id
        );
        for (const prereqId of uniquePrereqs) {
          await tx
            .insert(skillPrerequisites)
            .values({
              skillId: inserted.id,
              prerequisiteSkillId: prereqId,
              strength: 'required',
            })
            .onConflictDoNothing();
        }
      }

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        action: 'skill.created',
        resourceType: 'skill',
        resourceId: String(inserted.id),
        metadataJson: { skillCode: inserted.skillCode, title: inserted.title, version: 1 },
        ipAddress: input.ipAddress ?? null,
      });

      return inserted.id;
    });

    const detail = await getSkillById(createdId, true);
    if (!detail) {
      throw new Error('تعذّر قراءة المهارة بعد إنشائها.');
    }
    return detail;
  } catch (error) {
    console.error('Failed to create skill:', error);
    if (
      error instanceof Error &&
      (error.message.includes('مستخدم مسبقًا') || error.message.includes('المجال اللغوي'))
    ) {
      throw error;
    }
    throw new Error('تعذّر إنشاء المهارة الجديدة.', { cause: error });
  }
}

export interface UpdateSkillInput {
  skillId: number;
  title?: string;
  description?: string;
  learningObjectives?: string[];
  minGrade?: number;
  maxGrade?: number;
  cognitiveLevel?: CognitiveLevel;
  difficultyLevels?: number[];
  masteryCriteria?: SkillMasteryCriteria;
  commonErrors?: string[];
  explanationContent?: string | null;
  trackType?: TrackType;
  grammarTier?: GrammarTier | null;
  bumpVersion?: boolean;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}

export async function updateSkill(input: UpdateSkillInput): Promise<SkillDetailDto | null> {
  try {
    const updatedId = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(skills)
        .where(eq(skills.id, input.skillId))
        .limit(1);

      if (!existing) return null;

      const nextTrack = input.trackType ?? existing.trackType;
      const shouldIncrementVersion =
        input.bumpVersion === true || existing.publishStatus === 'published';
      const nextVersion = shouldIncrementVersion ? existing.version + 1 : existing.version;

      await tx
        .update(skills)
        .set({
          title: input.title !== undefined ? input.title.trim() : existing.title,
          description:
            input.description !== undefined ? input.description.trim() : existing.description,
          learningObjectivesJson:
            input.learningObjectives !== undefined
              ? input.learningObjectives
              : existing.learningObjectivesJson,
          minGrade: input.minGrade ?? existing.minGrade,
          maxGrade: input.maxGrade ?? existing.maxGrade,
          cognitiveLevel: input.cognitiveLevel ?? existing.cognitiveLevel,
          difficultyLevelsJson:
            input.difficultyLevels !== undefined
              ? input.difficultyLevels
              : existing.difficultyLevelsJson,
          masteryCriteriaJson:
            input.masteryCriteria !== undefined
              ? (input.masteryCriteria as unknown as Record<string, unknown>)
              : existing.masteryCriteriaJson,
          commonErrorsJson:
            input.commonErrors !== undefined ? input.commonErrors : existing.commonErrorsJson,
          explanationContent:
            input.explanationContent !== undefined
              ? input.explanationContent?.trim() || null
              : existing.explanationContent,
          trackType: nextTrack,
          grammarTier:
            nextTrack === 'graded_grammar'
              ? input.grammarTier ?? existing.grammarTier ?? 'foundational'
              : null,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(skills.id, existing.id));

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        action: 'skill.updated',
        resourceType: 'skill',
        resourceId: String(existing.id),
        metadataJson: {
          skillCode: existing.skillCode,
          previousVersion: existing.version,
          nextVersion,
        },
        ipAddress: input.ipAddress ?? null,
      });

      return existing.id;
    });

    if (updatedId === null) return null;
    return await getSkillById(updatedId, true);
  } catch (error) {
    console.error('Failed to update skill:', error);
    throw new Error('تعذّر تحديث بيانات المهارة.', { cause: error });
  }
}

export async function updateSkillPublishStatus(params: {
  skillId: number;
  publishStatus: PublishStatus;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<SkillDetailDto | null> {
  try {
    const updatedId = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(skills)
        .where(eq(skills.id, params.skillId))
        .limit(1);

      if (!existing) return null;

      const nextVersion =
        params.publishStatus === 'published' && existing.publishStatus !== 'published'
          ? existing.version + (existing.version === 1 ? 0 : 1)
          : existing.version;

      await tx
        .update(skills)
        .set({
          publishStatus: params.publishStatus,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(skills.id, existing.id));

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'skill.status_changed',
        resourceType: 'skill',
        resourceId: String(existing.id),
        metadataJson: {
          skillCode: existing.skillCode,
          fromStatus: existing.publishStatus,
          toStatus: params.publishStatus,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return existing.id;
    });

    if (updatedId === null) return null;
    return await getSkillById(updatedId, true);
  } catch (error) {
    console.error('Failed to update skill publish status:', error);
    throw new Error('تعذّر تحديث حالة نشر المهارة.', { cause: error });
  }
}

export async function addSkillPrerequisite(params: {
  skillId: number;
  prerequisiteSkillId: number;
  strength: PrerequisiteStrength;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<SkillDetailDto | null> {
  try {
    const resultId = await db.transaction(async (tx) => {
      const [targetSkill] = await tx
        .select({ id: skills.id, skillCode: skills.skillCode })
        .from(skills)
        .where(eq(skills.id, params.skillId))
        .limit(1);

      const [prereqSkill] = await tx
        .select({ id: skills.id, skillCode: skills.skillCode })
        .from(skills)
        .where(eq(skills.id, params.prerequisiteSkillId))
        .limit(1);

      if (!targetSkill || !prereqSkill) {
        return null;
      }

      const allEdges = await tx
        .select({
          skillId: skillPrerequisites.skillId,
          prerequisiteSkillId: skillPrerequisites.prerequisiteSkillId,
        })
        .from(skillPrerequisites);

      if (
        wouldCreatePrerequisiteCycle(
          params.skillId,
          params.prerequisiteSkillId,
          allEdges
        )
      ) {
        throw new Error(
          'لا يمكن ربط هذه المهارة السابقة لأنها ستُنشئ حلقة دائرية في شجرة المتطلبات.'
        );
      }

      await tx
        .insert(skillPrerequisites)
        .values({
          skillId: params.skillId,
          prerequisiteSkillId: params.prerequisiteSkillId,
          strength: params.strength,
        })
        .onConflictDoUpdate({
          target: [skillPrerequisites.skillId, skillPrerequisites.prerequisiteSkillId],
          set: { strength: params.strength },
        });

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'skill.prerequisite_added',
        resourceType: 'skill_prerequisite',
        resourceId: `${params.skillId}:${params.prerequisiteSkillId}`,
        metadataJson: {
          skillCode: targetSkill.skillCode,
          prerequisiteSkillCode: prereqSkill.skillCode,
          strength: params.strength,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return targetSkill.id;
    });

    if (resultId === null) return null;
    return await getSkillById(resultId, true);
  } catch (error) {
    console.error('Failed to add skill prerequisite:', error);
    if (error instanceof Error && error.message.includes('حلقة دائرية')) {
      throw error;
    }
    throw new Error('تعذّر ربط المهارة السابقة.', { cause: error });
  }
}

export async function removeSkillPrerequisite(params: {
  skillId: number;
  prerequisiteSkillId: number;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<SkillDetailDto | null> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .delete(skillPrerequisites)
        .where(
          and(
            eq(skillPrerequisites.skillId, params.skillId),
            eq(skillPrerequisites.prerequisiteSkillId, params.prerequisiteSkillId)
          )
        );

      await tx.insert(auditLogs).values({
        organizationId: null,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'skill.prerequisite_removed',
        resourceType: 'skill_prerequisite',
        resourceId: `${params.skillId}:${params.prerequisiteSkillId}`,
        ipAddress: params.ipAddress ?? null,
      });
    });

    return await getSkillById(params.skillId, true);
  } catch (error) {
    console.error('Failed to remove skill prerequisite:', error);
    throw new Error('تعذّر إزالة المهارة السابقة.', { cause: error });
  }
}
