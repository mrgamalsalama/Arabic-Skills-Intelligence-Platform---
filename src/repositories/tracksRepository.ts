import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  auditLogs,
  organizationMembers,
  questions,
  skillPrerequisites,
  skills,
  students,
  studentSkillMastery,
  subjects,
} from '../db/schema.ts';
import { computeTrackRoadmapSummary } from '../shared/commercialTracks.ts';
import type { UserRole } from '../shared/rbac.ts';
import type { GrammarTier, TrackType } from '../shared/skills.ts';
import type { TrackSkillNodeDto, TracksWorkspaceDto } from '../shared/types.ts';

function toNumber(val: string | number | null | undefined, fallback = 0): number {
  if (val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export async function getTracksWorkspace(params: {
  organizationId: number | null;
  actorUserId: number;
  actorRole: UserRole;
}): Promise<TracksWorkspaceDto> {
  try {
    const [skillRows, prereqRows, publishedQuestionCounts] = await withDbRetry(() =>
      Promise.all([
        db
          .select({
            skill: skills,
            subjectCode: subjects.code,
            subjectNameAr: subjects.nameAr,
          })
          .from(skills)
          .innerJoin(subjects, eq(skills.subjectId, subjects.id))
          .where(eq(skills.publishStatus, 'published')),
        db
          .select({
            skillId: skillPrerequisites.skillId,
            prereqId: skills.id,
            prereqCode: skills.skillCode,
            prereqTitle: skills.title,
          })
          .from(skillPrerequisites)
          .innerJoin(skills, eq(skillPrerequisites.prerequisiteSkillId, skills.id)),
        db
          .select({
            skillId: questions.skillId,
            count: sql<number>`count(*)::int`,
          })
          .from(questions)
          .where(
            and(
              eq(questions.reviewStatus, 'approved'),
              eq(questions.publishStatus, 'published')
            )
          )
          .groupBy(questions.skillId),
      ])
    );

    const canSelectPrimaryTrack =
      params.organizationId !== null &&
      (params.actorRole === 'student' || params.actorRole === 'platform_super_admin');

    let primaryTrack: TrackType = 'micro_skills';
    let hasStudentProgress = false;
    const masteryBySkillId = new Map<
      number,
      {
        masteryScore: number;
        attemptsCount: number;
        verificationStatus: TrackSkillNodeDto['verificationStatus'];
      }
    >();

    if (params.organizationId !== null) {
      const [studentRow] = await withDbRetry(() =>
        db
          .select()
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
        primaryTrack = (studentRow.primaryTrack as TrackType) || 'micro_skills';
        const masteryRows = await withDbRetry(() =>
          db
            .select()
            .from(studentSkillMastery)
            .where(
              and(
                eq(studentSkillMastery.organizationId, params.organizationId!),
                eq(studentSkillMastery.studentId, studentRow.id)
              )
            )
        );
        hasStudentProgress = masteryRows.length > 0;
        for (const m of masteryRows) {
          masteryBySkillId.set(m.skillId, {
            masteryScore: Math.round(toNumber(m.masteryScore)),
            attemptsCount: m.attemptsCount,
            verificationStatus: m.verificationStatus as TrackSkillNodeDto['verificationStatus'],
          });
        }
      }
    }

    const prereqMap = new Map<number, Array<{ id: number; skillCode: string; title: string }>>();
    for (const p of prereqRows) {
      const list = prereqMap.get(p.skillId);
      const item = { id: p.prereqId, skillCode: p.prereqCode, title: p.prereqTitle };
      if (list) {
        list.push(item);
      } else {
        prereqMap.set(p.skillId, [item]);
      }
    }

    const questionCountMap = new Map(publishedQuestionCounts.map((q) => [q.skillId, q.count]));

    const nodes: TrackSkillNodeDto[] = skillRows.map(({ skill, subjectCode, subjectNameAr }) => {
      const m = masteryBySkillId.get(skill.id);
      return {
        skillId: skill.id,
        skillCode: skill.skillCode,
        title: skill.title,
        description: skill.description,
        subjectCode,
        subjectNameAr,
        minGrade: skill.minGrade,
        maxGrade: skill.maxGrade,
        trackType: (skill.trackType as TrackType) || 'micro_skills',
        grammarTier: (skill.grammarTier as GrammarTier | null) ?? null,
        cognitiveLevel: skill.cognitiveLevel,
        publishedQuestionCount: questionCountMap.get(skill.id) ?? 0,
        prerequisites: prereqMap.get(skill.id) ?? [],
        masteryScore: m?.masteryScore ?? 0,
        attemptsCount: m?.attemptsCount ?? 0,
        verificationStatus: m?.verificationStatus ?? 'unverified',
      };
    });

    return {
      organizationId: params.organizationId,
      primaryTrack,
      canSelectPrimaryTrack,
      hasStudentProgress,
      tracks: computeTrackRoadmapSummary(nodes),
    };
  } catch (error) {
    console.error('Failed to build tracks workspace:', error);
    throw new Error('تعذّر تحميل المسارات التعليمية التراكمية.', { cause: error });
  }
}

export async function updateStudentPrimaryTrack(params: {
  organizationId: number;
  actorUserId: number;
  actorRole: UserRole;
  primaryTrack: TrackType;
  ipAddress?: string | null;
}): Promise<{ primaryTrack: TrackType }> {
  if (params.actorRole !== 'student' && params.actorRole !== 'platform_super_admin') {
    throw new Error('تحديد المسار التعليمي الرئيسي متاح للطلاب أو لمعاينة مدير المنصة فقط.');
  }

  try {
    return await db.transaction(async (tx) => {
      let [studentRow] = await tx
        .select()
        .from(students)
        .where(
          and(
            eq(students.organizationId, params.organizationId),
            eq(students.userId, params.actorUserId)
          )
        )
        .limit(1);

      if (!studentRow) {
        if (params.actorRole !== 'platform_super_admin') {
          throw new Error('ملف الطالب غير مسجل في هذه المؤسسة.');
        }

        // Ensure super admin has a membership + student preview profile in this org
        let [memberRow] = await tx
          .select()
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.organizationId, params.organizationId),
              eq(organizationMembers.userId, params.actorUserId)
            )
          )
          .limit(1);

        if (!memberRow) {
          const [createdMember] = await tx
            .insert(organizationMembers)
            .values({
              organizationId: params.organizationId,
              userId: params.actorUserId,
              role: 'organization_admin',
              status: 'active',
              invitedByUserId: params.actorUserId,
            })
            .returning();
          memberRow = createdMember;
        }

        const [createdStudent] = await tx
          .insert(students)
          .values({
            organizationId: params.organizationId,
            userId: params.actorUserId,
            memberId: memberRow.id,
            gradeLevel: 6,
            studentCode: `PRV-${params.organizationId}-${params.actorUserId}`,
            primaryTrack: params.primaryTrack,
          })
          .returning();
        studentRow = createdStudent;
      } else {
        await tx
          .update(students)
          .set({ primaryTrack: params.primaryTrack })
          .where(
            and(
              eq(students.id, studentRow.id),
              eq(students.organizationId, params.organizationId)
            )
          );
      }

      await tx.insert(auditLogs).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'student.track_updated',
        resourceType: 'student',
        resourceId: String(studentRow.id),
        metadataJson: {
          previousTrack: studentRow.primaryTrack,
          nextTrack: params.primaryTrack,
        },
        ipAddress: params.ipAddress ?? null,
      });

      return { primaryTrack: params.primaryTrack };
    });
  } catch (error) {
    console.error('Failed to update student primary track:', error);
    if (
      error instanceof Error &&
      (error.message.includes('متاح للطلاب') || error.message.includes('غير مسجل'))
    ) {
      throw error;
    }
    throw new Error('تعذّر تحديث المسار التعليمي الرئيسي.', { cause: error });
  }
}

export async function getTrackSkillDistributionSummary(organizationIds?: number[]) {
  if (organizationIds && organizationIds.length === 0) return [];
  return withDbRetry(() =>
    db
      .select({
        primaryTrack: students.primaryTrack,
        count: sql<number>`count(*)::int`,
      })
      .from(students)
      .where(organizationIds ? inArray(students.organizationId, organizationIds) : undefined)
      .groupBy(students.primaryTrack)
  );
}
