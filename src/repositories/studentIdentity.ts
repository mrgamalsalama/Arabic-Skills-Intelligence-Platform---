import { and, asc, eq, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import { skillPrerequisites, students, users } from '../db/schema.ts';
import { DomainValidationError } from '../shared/remediationValidation.ts';

/**
 * Canonical school-scoped student identity.
 * - `studentProfileId` = `students.id` (canonical school-scoped ID used by 13 academic tables)
 * - `studentUserId` = `users.id` (global auth user ID used by 10 legacy/Masar/stage tables)
 */
export interface StudentIdentity {
  organizationId: number;
  studentProfileId: number;
  studentUserId: number;
  gradeLevel: number;
  guardianUserId: number | null;
  fullName: string;
}

export function assertValidOrganizationId(
  organizationId: number | null | undefined,
  contextLabel = 'الاستعلام المؤسسي'
): number {
  if (
    typeof organizationId !== 'number' ||
    !Number.isInteger(organizationId) ||
    organizationId <= 0
  ) {
    throw new DomainValidationError(
      `يلزم تحديد معرّف مؤسسة موثّق لتنفيذ ${contextLabel}.`,
      400,
      'ORGANIZATION_ID_REQUIRED'
    );
  }
  return organizationId;
}

export async function resolveStudentIdentityByProfileId(params: {
  organizationId: number;
  studentProfileId: number;
}): Promise<StudentIdentity | null> {
  const orgId = assertValidOrganizationId(params.organizationId, 'استرجاع هوية الطالب');
  const [row] = await withDbRetry(() =>
    db
      .select({
        organizationId: students.organizationId,
        studentProfileId: students.id,
        studentUserId: students.userId,
        gradeLevel: students.gradeLevel,
        guardianUserId: students.guardianUserId,
        fullName: users.fullName,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(students.organizationId, orgId),
          eq(students.id, params.studentProfileId)
        )
      )
      .limit(1)
  );
  return row ?? null;
}

export async function resolveStudentIdentityByUserId(params: {
  organizationId: number;
  studentUserId: number;
}): Promise<StudentIdentity | null> {
  const orgId = assertValidOrganizationId(params.organizationId, 'استرجاع ملف الطالب');
  const [row] = await withDbRetry(() =>
    db
      .select({
        organizationId: students.organizationId,
        studentProfileId: students.id,
        studentUserId: students.userId,
        gradeLevel: students.gradeLevel,
        guardianUserId: students.guardianUserId,
        fullName: users.fullName,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .where(
        and(
          eq(students.organizationId, orgId),
          eq(students.userId, params.studentUserId)
        )
      )
      .limit(1)
  );
  return row ?? null;
}

export async function assertStudentInOrg(params: {
  organizationId: number;
  studentProfileId: number;
}): Promise<StudentIdentity> {
  const identity = await resolveStudentIdentityByProfileId(params);
  if (!identity) {
    throw new DomainValidationError(
      'الطالب غير موجود ضمن هذه المؤسسة.',
      404,
      'STUDENT_NOT_IN_ORGANIZATION'
    );
  }
  return identity;
}

/**
 * Deterministic prerequisite selection priority:
 * 1. `strength = 'required'` first
 * 2. `strength = 'recommended'` second
 * 3. lowest edge `id` for determinism
 */
export async function resolvePrimaryPrerequisiteSkillId(
  skillId: number
): Promise<number | null> {
  const [edge] = await withDbRetry(() =>
    db
      .select({ prerequisiteSkillId: skillPrerequisites.prerequisiteSkillId })
      .from(skillPrerequisites)
      .where(eq(skillPrerequisites.skillId, skillId))
      .orderBy(
        sql`CASE WHEN ${skillPrerequisites.strength} = 'required' THEN 0 ELSE 1 END`,
        asc(skillPrerequisites.id)
      )
      .limit(1)
  );
  return edge?.prerequisiteSkillId ?? null;
}
