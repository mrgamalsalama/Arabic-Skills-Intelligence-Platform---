import { and, eq, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  auditLogs,
  classrooms,
  enrollments,
  organizationMembers,
  students,
  subscriptions,
  teachers,
  users,
} from '../db/schema.ts';
import {
  normalizeAndValidateBulkRows,
  type BulkImportPreviewRowDto,
  type BulkImportPreviewSummaryDto,
  type BulkImportResponseDto,
  type BulkImportResultRowDto,
  type DuplicateStrategy,
  type RawBulkMemberRow,
} from '../shared/bulkImport.ts';
import { canAddSeatForRole } from '../shared/commercialTracks.ts';
import type { OrgRole } from '../shared/rbac.ts';

function normalizeClassroomKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export async function processBulkMemberImport(params: {
  organizationId: number;
  rows: RawBulkMemberRow[];
  dryRun: boolean;
  duplicateStrategy: DuplicateStrategy;
  autoCreateClassrooms: boolean;
  academicYear?: string;
  actorUserId: number;
  actorRole: string;
  ipAddress?: string | null;
}): Promise<BulkImportResponseDto> {
  const academicYear = params.academicYear?.trim() || '1447-1448';
  const validatedRows = normalizeAndValidateBulkRows(params.rows);

  // Load current organization snapshot (members, classrooms, subscription & seat usage)
  const [memberRows, classroomRows, subRows] = await withDbRetry(() =>
    Promise.all([
      db
        .select({
          memberId: organizationMembers.id,
          userId: users.id,
          email: users.email,
          role: organizationMembers.role,
          status: organizationMembers.status,
        })
        .from(organizationMembers)
        .innerJoin(users, eq(organizationMembers.userId, users.id))
        .where(eq(organizationMembers.organizationId, params.organizationId)),
      db
        .select({
          id: classrooms.id,
          name: classrooms.name,
          gradeLevel: classrooms.gradeLevel,
          teacherId: classrooms.teacherId,
        })
        .from(classrooms)
        .where(eq(classrooms.organizationId, params.organizationId)),
      db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, params.organizationId))
        .limit(1),
    ])
  );

  const existingMemberByEmail = new Map<
    string,
    { memberId: number; userId: number; role: OrgRole; status: string }
  >();
  let currentStudents = 0;
  let currentTeachers = 0;

  for (const m of memberRows) {
    const emailKey = m.email.trim().toLowerCase();
    existingMemberByEmail.set(emailKey, {
      memberId: m.memberId,
      userId: m.userId,
      role: m.role as OrgRole,
      status: m.status,
    });
    if (m.role === 'student') currentStudents += 1;
    if (m.role === 'teacher') currentTeachers += 1;
  }

  const sub = subRows[0];
  const seatLimitStudents = sub?.seatLimitStudents ?? 250;
  const seatLimitTeachers = sub?.seatLimitTeachers ?? 25;
  const subscriptionStatus = sub?.status ?? 'active';

  const existingClassroomsMap = new Map<
    string,
    { id: number; name: string; gradeLevel: number; teacherId: number | null }
  >();
  for (const c of classroomRows) {
    existingClassroomsMap.set(normalizeClassroomKey(c.name), c);
  }

  // Dry-run simulation state
  let projectedStudents = currentStudents;
  let projectedTeachers = currentTeachers;
  const queuedNewClassrooms = new Map<string, string>(); // key -> display name
  const queuedGuardianEmails = new Set<string>();
  const queuedBatchEmails = new Set<string>();

  const previewRows: BulkImportPreviewRowDto[] = [];
  let readyToCreate = 0;
  let readyToUpdate = 0;
  let duplicatesSkipped = 0;
  let invalidRows = 0;
  let quotaBlockedRows = 0;

  for (const v of validatedRows) {
    if (!v.normalized || v.errors.length > 0) {
      invalidRows += 1;
      previewRows.push({
        rowNumber: v.rowNumber,
        fullName: v.rawFullName || '—',
        email: v.rawEmail || '—',
        role: null,
        gradeLevel: null,
        classroomName: null,
        guardianEmail: null,
        status: 'invalid',
        messages: v.errors,
        willCreateClassroom: false,
        willCreateGuardian: false,
      });
      continue;
    }

    const row = v.normalized;
    const existing = existingMemberByEmail.get(row.email);
    const messages: string[] = [];

    if (existing && params.duplicateStrategy === 'skip') {
      duplicatesSkipped += 1;
      previewRows.push({
        rowNumber: row.rowNumber,
        fullName: row.fullName,
        email: row.email,
        role: row.role,
        gradeLevel: row.gradeLevel,
        classroomName: row.classroomName,
        guardianEmail: row.guardianEmail,
        status: 'duplicate_skip',
        messages: ['عضو مسجّل مسبقًا في المؤسسة — سيتم تخطّيه.'],
        willCreateClassroom: false,
        willCreateGuardian: false,
      });
      continue;
    }

    const isNewSeatForRole = !existing || existing.role !== row.role;
    if (row.role === 'student' || row.role === 'teacher') {
      const quotaCheck = canAddSeatForRole({
        role: row.role,
        isNewSeatForRole,
        currentStudents: projectedStudents,
        seatLimitStudents,
        currentTeachers: projectedTeachers,
        seatLimitTeachers,
        subscriptionStatus,
      });

      if (!quotaCheck.allowed) {
        quotaBlockedRows += 1;
        previewRows.push({
          rowNumber: row.rowNumber,
          fullName: row.fullName,
          email: row.email,
          role: row.role,
          gradeLevel: row.gradeLevel,
          classroomName: row.classroomName,
          guardianEmail: row.guardianEmail,
          status: 'quota_blocked',
          messages: [quotaCheck.reason || 'تم تجاوز حد المقاعد المتاح في باقة المؤسسة.'],
          willCreateClassroom: false,
          willCreateGuardian: false,
        });
        continue;
      }

      if (isNewSeatForRole) {
        if (row.role === 'student') projectedStudents += 1;
        if (row.role === 'teacher') projectedTeachers += 1;
        if (existing?.role === 'student' && row.role !== 'student') projectedStudents -= 1;
        if (existing?.role === 'teacher' && row.role !== 'teacher') projectedTeachers -= 1;
      }
    }

    // Classroom preview check
    let willCreateClassroom = false;
    if (row.classroomName) {
      const clsKey = normalizeClassroomKey(row.classroomName);
      if (!existingClassroomsMap.has(clsKey)) {
        if (params.autoCreateClassrooms) {
          willCreateClassroom = !queuedNewClassrooms.has(clsKey);
          if (!queuedNewClassrooms.has(clsKey)) {
            queuedNewClassrooms.set(clsKey, row.classroomName);
          }
          messages.push(`سيتم إنشاء فصل "${row.classroomName}" وربط العضو به.`);
        } else {
          messages.push(`تنبيه: الفصل "${row.classroomName}" غير موجود (لن يُنشأ تلقائيًا).`);
        }
      } else {
        messages.push(`سيتم الربط بفصل "${existingClassroomsMap.get(clsKey)!.name}".`);
      }
    }

    // Guardian preview check
    let willCreateGuardian = false;
    if (row.role === 'student' && row.guardianEmail) {
      const guardianExists =
        existingMemberByEmail.has(row.guardianEmail) ||
        queuedBatchEmails.has(row.guardianEmail) ||
        queuedGuardianEmails.has(row.guardianEmail);
      if (!guardianExists) {
        willCreateGuardian = true;
        queuedGuardianEmails.add(row.guardianEmail);
        messages.push(`سيتم إنشاء حساب ولي أمر (${row.guardianEmail}) وربطه بالطالب.`);
      } else {
        messages.push(`سيتم ربط الطالب بولي الأمر (${row.guardianEmail}).`);
      }
    }

    queuedBatchEmails.add(row.email);

    if (existing) {
      readyToUpdate += 1;
      messages.unshift('عضو موجود مسبقًا — سيتم تحديث بياناته والروابط.');
    } else {
      readyToCreate += 1;
    }

    previewRows.push({
      rowNumber: row.rowNumber,
      fullName: row.fullName,
      email: row.email,
      role: row.role,
      gradeLevel: row.gradeLevel,
      classroomName: row.classroomName,
      guardianEmail: row.guardianEmail,
      status: existing ? 'ready_update' : 'ready_create',
      messages,
      willCreateClassroom,
      willCreateGuardian,
    });
  }

  const summary: BulkImportPreviewSummaryDto = {
    totalRows: validatedRows.length,
    readyToCreate,
    readyToUpdate,
    duplicatesSkipped,
    invalidRows,
    quotaBlockedRows,
    newStudentsNeeded: Math.max(0, projectedStudents - currentStudents),
    newTeachersNeeded: Math.max(0, projectedTeachers - currentTeachers),
    newClassroomsToCreate: Array.from(queuedNewClassrooms.values()),
    newGuardiansToCreate: queuedGuardianEmails.size,
    seatQuota: {
      subscriptionStatus,
      studentsUsed: currentStudents,
      studentsLimit: seatLimitStudents,
      studentsRemaining: Math.max(0, seatLimitStudents - currentStudents),
      teachersUsed: currentTeachers,
      teachersLimit: seatLimitTeachers,
      teachersRemaining: Math.max(0, seatLimitTeachers - currentTeachers),
    },
  };

  if (params.dryRun) {
    return {
      dryRun: true,
      summary,
      previewRows,
    };
  }

  // COMMIT EXECUTION
  const previewByRowNumber = new Map(previewRows.map((p) => [p.rowNumber, p]));
  const results: BulkImportResultRowDto[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let classroomsCreatedCount = 0;
  let guardiansCreatedCount = 0;
  let enrollmentsLinkedCount = 0;

  for (const v of validatedRows) {
    const preview = previewByRowNumber.get(v.rowNumber);
    if (!v.normalized || !preview || preview.status === 'invalid') {
      failedCount += 1;
      results.push({
        rowNumber: v.rowNumber,
        fullName: v.rawFullName || '—',
        email: v.rawEmail || '—',
        role: null,
        outcome: 'failed',
        message: v.errors.join(' · ') || 'بيانات الصف غير صالحة.',
        classroomLinked: null,
        guardianLinked: null,
      });
      continue;
    }

    if (preview.status === 'duplicate_skip') {
      skippedCount += 1;
      results.push({
        rowNumber: v.normalized.rowNumber,
        fullName: v.normalized.fullName,
        email: v.normalized.email,
        role: v.normalized.role,
        outcome: 'skipped',
        message: 'تم تخطّي العضو لأنه مسجّل مسبقًا في المؤسسة.',
        classroomLinked: null,
        guardianLinked: null,
      });
      continue;
    }

    if (preview.status === 'quota_blocked') {
      failedCount += 1;
      results.push({
        rowNumber: v.normalized.rowNumber,
        fullName: v.normalized.fullName,
        email: v.normalized.email,
        role: v.normalized.role,
        outcome: 'failed',
        message: preview.messages[0] || 'تم تجاوز حد المقاعد المتاح في باقة المؤسسة.',
        classroomLinked: null,
        guardianLinked: null,
      });
      continue;
    }

    const row = v.normalized;

    try {
      const outcomeData = await db.transaction(async (tx) => {
        // 1. Upsert target user
        let [targetUser] = await tx
          .select()
          .from(users)
          .where(eq(users.email, row.email))
          .limit(1);

        if (!targetUser) {
          const [createdUser] = await tx
            .insert(users)
            .values({
              uid: `pending:${row.email}`,
              email: row.email,
              fullName: row.fullName,
              platformRole: 'standard',
              status: 'invited',
            })
            .returning();
          targetUser = createdUser;
        }

        // 2. Check existing membership inside org
        const [existingMembership] = await tx
          .select()
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.organizationId, params.organizationId),
              eq(organizationMembers.userId, targetUser.id)
            )
          )
          .limit(1);

        if (existingMembership && params.duplicateStrategy === 'skip') {
          return {
            outcome: 'skipped' as const,
            message: 'عضو مسجّل مسبقًا.',
            classroomLinked: null,
            guardianLinked: null,
            createdClassroom: false,
            createdGuardian: false,
            linkedEnrollment: false,
          };
        }

        // Re-verify live seat quota inside transaction for strict safety
        const isNewSeatForRole = !existingMembership || existingMembership.role !== row.role;
        if (row.role === 'student' || row.role === 'teacher') {
          const [subRow] = await tx
            .select()
            .from(subscriptions)
            .where(eq(subscriptions.organizationId, params.organizationId))
            .limit(1);

          const [studentCountRow] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(organizationMembers)
            .where(
              and(
                eq(organizationMembers.organizationId, params.organizationId),
                eq(organizationMembers.role, 'student')
              )
            );

          const [teacherCountRow] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(organizationMembers)
            .where(
              and(
                eq(organizationMembers.organizationId, params.organizationId),
                eq(organizationMembers.role, 'teacher')
              )
            );

          const quotaCheck = canAddSeatForRole({
            role: row.role,
            isNewSeatForRole,
            currentStudents: studentCountRow?.count ?? 0,
            seatLimitStudents: subRow?.seatLimitStudents ?? 250,
            currentTeachers: teacherCountRow?.count ?? 0,
            seatLimitTeachers: subRow?.seatLimitTeachers ?? 25,
            subscriptionStatus: subRow?.status ?? 'active',
          });

          if (!quotaCheck.allowed) {
            throw new Error(`SEAT_QUOTA_EXCEEDED:${quotaCheck.reason}`);
          }
        }

        let memberRow: typeof organizationMembers.$inferSelect;
        let isUpdate = false;

        if (existingMembership) {
          isUpdate = true;
          const [updatedMember] = await tx
            .update(organizationMembers)
            .set({
              role: row.role,
              status: targetUser.status === 'active' ? 'active' : 'invited',
            })
            .where(eq(organizationMembers.id, existingMembership.id))
            .returning();
          memberRow = updatedMember;
        } else {
          const [insertedMember] = await tx
            .insert(organizationMembers)
            .values({
              organizationId: params.organizationId,
              userId: targetUser.id,
              role: row.role,
              status: targetUser.status === 'active' ? 'active' : 'invited',
              invitedByUserId: params.actorUserId,
            })
            .returning();
          memberRow = insertedMember;
        }

        let classroomLinked: string | null = null;
        let guardianLinked: string | null = null;
        let createdClassroom = false;
        let createdGuardian = false;
        let linkedEnrollment = false;

        // Helper to find or auto-create classroom inside tx
        const resolveClassroom = async (name: string, gradeHint: number) => {
          const key = normalizeClassroomKey(name);
          let cls = existingClassroomsMap.get(key);
          if (!cls) {
            // Double check DB in case another row in this batch created it
            const allOrgClassrooms = await tx
              .select({
                id: classrooms.id,
                name: classrooms.name,
                gradeLevel: classrooms.gradeLevel,
                teacherId: classrooms.teacherId,
              })
              .from(classrooms)
              .where(eq(classrooms.organizationId, params.organizationId));
            for (const c of allOrgClassrooms) {
              existingClassroomsMap.set(normalizeClassroomKey(c.name), c);
            }
            cls = existingClassroomsMap.get(key);
          }

          if (!cls && params.autoCreateClassrooms) {
            const [insertedCls] = await tx
              .insert(classrooms)
              .values({
                organizationId: params.organizationId,
                name: name.trim(),
                gradeLevel: gradeHint,
                academicYear,
                teacherId: null,
                status: 'active',
              })
              .returning({
                id: classrooms.id,
                name: classrooms.name,
                gradeLevel: classrooms.gradeLevel,
                teacherId: classrooms.teacherId,
              });
            cls = insertedCls;
            existingClassroomsMap.set(key, insertedCls);
            createdClassroom = true;
          }

          return cls ?? null;
        };

        if (row.role === 'student') {
          let guardianUserId: number | null = null;

          if (row.guardianEmail) {
            let [guardianUser] = await tx
              .select()
              .from(users)
              .where(eq(users.email, row.guardianEmail))
              .limit(1);

            if (!guardianUser) {
              const [createdG] = await tx
                .insert(users)
                .values({
                  uid: `pending:${row.guardianEmail}`,
                  email: row.guardianEmail,
                  fullName: row.guardianName || `ولي أمر ${row.fullName}`,
                  platformRole: 'standard',
                  status: 'invited',
                })
                .returning();
              guardianUser = createdG;
              createdGuardian = true;
            }

            const [existingGuardianMember] = await tx
              .select()
              .from(organizationMembers)
              .where(
                and(
                  eq(organizationMembers.organizationId, params.organizationId),
                  eq(organizationMembers.userId, guardianUser.id)
                )
              )
              .limit(1);

            if (!existingGuardianMember) {
              await tx.insert(organizationMembers).values({
                organizationId: params.organizationId,
                userId: guardianUser.id,
                role: 'parent',
                status: guardianUser.status === 'active' ? 'active' : 'invited',
                invitedByUserId: params.actorUserId,
              });
              if (!createdGuardian) createdGuardian = true;
            }

            guardianUserId = guardianUser.id;
            guardianLinked = guardianUser.email;
          }

          const studentGrade = row.gradeLevel ?? 4;
          const [studentRow] = await tx
            .insert(students)
            .values({
              organizationId: params.organizationId,
              userId: targetUser.id,
              memberId: memberRow.id,
              gradeLevel: studentGrade,
              studentCode: `STD-${params.organizationId}-${targetUser.id}`,
              guardianUserId,
            })
            .onConflictDoUpdate({
              target: [students.organizationId, students.userId],
              set: {
                gradeLevel: studentGrade,
                memberId: memberRow.id,
                ...(guardianUserId !== null ? { guardianUserId } : {}),
              },
            })
            .returning();

          if (row.classroomName) {
            const cls = await resolveClassroom(row.classroomName, studentGrade);
            if (cls) {
              await tx
                .insert(enrollments)
                .values({
                  organizationId: params.organizationId,
                  classroomId: cls.id,
                  studentId: studentRow.id,
                  status: 'active',
                })
                .onConflictDoNothing();
              classroomLinked = cls.name;
              linkedEnrollment = true;
            }
          }
        }

        if (row.role === 'teacher') {
          const [teacherRow] = await tx
            .insert(teachers)
            .values({
              organizationId: params.organizationId,
              userId: targetUser.id,
              memberId: memberRow.id,
              specialization: row.specialization || 'اللغة العربية',
              employeeCode: `TCH-${params.organizationId}-${targetUser.id}`,
            })
            .onConflictDoUpdate({
              target: [teachers.organizationId, teachers.userId],
              set: {
                specialization: row.specialization || 'اللغة العربية',
                memberId: memberRow.id,
              },
            })
            .returning();

          if (row.classroomName) {
            const cls = await resolveClassroom(row.classroomName, row.gradeLevel ?? 4);
            if (cls) {
              if (cls.teacherId === null) {
                await tx
                  .update(classrooms)
                  .set({ teacherId: teacherRow.id })
                  .where(eq(classrooms.id, cls.id));
                cls.teacherId = teacherRow.id;
              }
              classroomLinked = cls.name;
            }
          }
        }

        return {
          outcome: isUpdate ? ('updated' as const) : ('created' as const),
          message: isUpdate ? 'تم تحديث بيانات العضو وروابطه بنجاح.' : 'تمت إضافة العضو بنجاح.',
          classroomLinked,
          guardianLinked,
          createdClassroom,
          createdGuardian,
          linkedEnrollment,
        };
      });

      if (outcomeData.outcome === 'created') createdCount += 1;
      else if (outcomeData.outcome === 'updated') updatedCount += 1;
      else skippedCount += 1;

      if (outcomeData.createdClassroom) classroomsCreatedCount += 1;
      if (outcomeData.createdGuardian) guardiansCreatedCount += 1;
      if (outcomeData.linkedEnrollment) enrollmentsLinkedCount += 1;

      results.push({
        rowNumber: row.rowNumber,
        fullName: row.fullName,
        email: row.email,
        role: row.role,
        outcome: outcomeData.outcome,
        message: outcomeData.message,
        classroomLinked: outcomeData.classroomLinked,
        guardianLinked: outcomeData.guardianLinked,
      });
    } catch (err) {
      failedCount += 1;
      const rawMsg = err instanceof Error ? err.message : 'تعذّر حفظ هذا الصف.';
      const cleanMsg = rawMsg.startsWith('SEAT_QUOTA_EXCEEDED:')
        ? rawMsg.replace('SEAT_QUOTA_EXCEEDED:', '')
        : rawMsg;
      results.push({
        rowNumber: row.rowNumber,
        fullName: row.fullName,
        email: row.email,
        role: row.role,
        outcome: 'failed',
        message: cleanMsg,
        classroomLinked: null,
        guardianLinked: null,
      });
    }
  }

  // Consolidated audit log for the bulk operation
  await db.insert(auditLogs).values({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'member.bulk_imported',
    resourceType: 'organization_member',
    resourceId: String(params.organizationId),
    metadataJson: {
      totalRows: validatedRows.length,
      createdCount,
      updatedCount,
      skippedCount,
      failedCount,
      classroomsCreatedCount,
      guardiansCreatedCount,
      enrollmentsLinkedCount,
      duplicateStrategy: params.duplicateStrategy,
      autoCreateClassrooms: params.autoCreateClassrooms,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    dryRun: false,
    summary,
    previewRows,
    commitSummary: {
      createdCount,
      updatedCount,
      skippedCount,
      failedCount,
      classroomsCreatedCount,
      guardiansCreatedCount,
      enrollmentsLinkedCount,
    },
    results,
  };
}
