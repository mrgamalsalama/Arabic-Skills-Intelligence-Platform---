import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  classrooms,
  enrollments,
  interventionBatches,
  masarAttempts,
  masarCameraSnapshots,
  masarOrgConfigs,
  masarProctorSessions,
  masarStudentGoals,
  questions,
  remediationPlans,
  skills,
  students,
  teachers,
  userNotificationReads,
  users,
  writingPrompts,
  writingSubmissions,
} from '../db/schema.ts';
import type { UserRole } from '../shared/rbac.ts';
import type {
  NotificationsFeedDto,
  PlatformNotificationItemDto,
} from '../shared/notifications.ts';

function isoOrNow(d: Date | string | null | undefined): string {
  if (!d) return new Date().toISOString();
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString();
}

export async function getNotificationsFeedForUser(params: {
  userId: number;
  organizationId: number | null;
  effectiveRole: UserRole;
}): Promise<NotificationsFeedDto> {
  const { userId, organizationId, effectiveRole } = params;
  const rawItems: Array<Omit<PlatformNotificationItemDto, 'isRead'>> = [];

  // 1. Leadership & Academic Supervision (Platform Super Admin / School Admin / Academic Supervisor)
  if (
    organizationId &&
    (effectiveRole === 'platform_super_admin' ||
      effectiveRole === 'organization_admin' ||
      effectiveRole === 'academic_supervisor')
  ) {
    // 1a. Pending Masar Re-Test Governance Requests
    const pendingRetests = await withDbRetry(() =>
      db
        .select({
          attemptId: masarAttempts.id,
          studentName: users.fullName,
          requestedAt: masarAttempts.retestRequestedAt,
          noteAr: masarAttempts.retestRequestNoteAr,
        })
        .from(masarAttempts)
        .innerJoin(users, eq(masarAttempts.studentUserId, users.id))
        .where(
          and(
            eq(masarAttempts.organizationId, organizationId),
            eq(masarAttempts.isInvalidated, false),
            isNotNull(masarAttempts.retestRequestedAt)
          )
        )
        .orderBy(desc(masarAttempts.retestRequestedAt))
        .limit(6)
    );

    for (const r of pendingRetests) {
      rawItems.push({
        key: `masar:retest_req:${r.attemptId}:${r.requestedAt?.getTime() ?? 0}`,
        category: 'masar_governance',
        priority: 'urgent',
        titleAr: `طلب إعادة اختبار «مسار» — ${r.studentName}`,
        bodyAr: r.noteAr
          ? r.noteAr.slice(0, 110)
          : 'رفع المعلم طلب إلغاء محاولة وإتاحة إعادة القياس بانتظار اعتمادك.',
        targetSection: 'masar',
        createdAt: isoOrNow(r.requestedAt),
        metaLabelAr: 'حوكمة مسار',
      });
    }

    // 1b. Pending Question Bank Review Queue (Supervisor & Super Admin)
    if (effectiveRole === 'academic_supervisor' || effectiveRole === 'platform_super_admin') {
      const [pendingQ] = await withDbRetry(() =>
        db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(questions)
          .where(eq(questions.reviewStatus, 'pending_review'))
      );
      const pendingCount = Number(pendingQ?.cnt ?? 0);
      if (pendingCount > 0) {
        rawItems.push({
          key: `qbank:pending_review:${pendingCount}`,
          category: 'question_review',
          priority: 'action',
          titleAr: `${pendingCount} سؤالًا بانتظار المراجعة والاعتماد`,
          bodyAr: 'توجد أسئلة جديدة أو مولّدة في بنك الأسئلة جاهزة للتدقيق الأكاديمي والنشر.',
          targetSection: 'questions',
          createdAt: new Date().toISOString(),
          metaLabelAr: 'بنك الأسئلة',
        });
      }
    }

    // 1c. Expired Masar Camera Snapshots Ready for Privacy Purge (School Admin & Super Admin)
    if (effectiveRole === 'organization_admin' || effectiveRole === 'platform_super_admin') {
      const [cfg] = await withDbRetry(() =>
        db
          .select({ retentionDays: masarOrgConfigs.snapshotRetentionDays })
          .from(masarOrgConfigs)
          .where(eq(masarOrgConfigs.organizationId, organizationId))
          .limit(1)
      );
      const retentionDays = cfg?.retentionDays ?? 90;
      const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
      const [expiredSnap] = await withDbRetry(() =>
        db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(masarCameraSnapshots)
          .where(
            and(
              eq(masarCameraSnapshots.organizationId, organizationId),
              lt(masarCameraSnapshots.capturedAt, cutoff)
            )
          )
      );
      const expiredCount = Number(expiredSnap?.cnt ?? 0);
      if (expiredCount > 0) {
        rawItems.push({
          key: `masar:expired_snapshots:${organizationId}:${expiredCount}`,
          category: 'privacy_retention',
          priority: 'action',
          titleAr: `${expiredCount} لقطة مراقبة تجاوزت مدة الاحتفاظ (${retentionDays} يومًا)`,
          bodyAr: 'يُنصح بتنظيف اللقطات المنتهية صلاحيتها من إعدادات «مسار» امتثالًا لسياسة خصوصية الطلبة.',
          targetSection: 'masar',
          createdAt: new Date().toISOString(),
          metaLabelAr: 'خصوصية البيانات',
        });
      }
    }
  }

  // 2. Teacher Action Feed (Own Classrooms)
  if (organizationId && effectiveRole === 'teacher') {
    const [teacherRow] = await withDbRetry(() =>
      db
        .select({ id: teachers.id })
        .from(teachers)
        .where(and(eq(teachers.organizationId, organizationId), eq(teachers.userId, userId)))
        .limit(1)
    );

    const teacherClassrooms = teacherRow
      ? await withDbRetry(() =>
          db
            .select({ id: classrooms.id, name: classrooms.name })
            .from(classrooms)
            .where(
              and(
                eq(classrooms.organizationId, organizationId),
                eq(classrooms.teacherId, teacherRow.id)
              )
            )
        )
      : [];
    const classroomIds = teacherClassrooms.map((c) => c.id);

    // 2a. Suspended Masar attempts in teacher's open sessions
    if (classroomIds.length > 0) {
      const suspendedAttempts = await withDbRetry(() =>
        db
          .select({
            attemptId: masarAttempts.id,
            studentName: users.fullName,
            suspendedAt: masarAttempts.suspendedAt,
            reasonAr: masarAttempts.suspendedReasonAr,
          })
          .from(masarAttempts)
          .innerJoin(masarProctorSessions, eq(masarAttempts.sessionId, masarProctorSessions.id))
          .innerJoin(users, eq(masarAttempts.studentUserId, users.id))
          .where(
            and(
              eq(masarAttempts.organizationId, organizationId),
              inArray(masarProctorSessions.classroomId, classroomIds),
              eq(masarProctorSessions.status, 'open'),
              eq(masarAttempts.status, 'suspended')
            )
          )
          .orderBy(desc(masarAttempts.suspendedAt))
          .limit(5)
      );

      for (const s of suspendedAttempts) {
        rawItems.push({
          key: `masar:suspended:${s.attemptId}:${s.suspendedAt?.getTime() ?? 0}`,
          category: 'masar_live',
          priority: 'urgent',
          titleAr: `جلسة «مسار» معلّقة — ${s.studentName}`,
          bodyAr: s.reasonAr || 'توقفت محاولة الطالب وتنتظر قرارك بالاستئناف أو الإنهاء في الرادار الحي.',
          targetSection: 'masar',
          createdAt: isoOrNow(s.suspendedAt),
          metaLabelAr: 'الرادار الحي',
        });
      }

      // 2b. Pending Writing Studio submissions from teacher's students
      const enrolledStudentUserIdsRows = await withDbRetry(() =>
        db
          .select({ userId: students.userId })
          .from(enrollments)
          .innerJoin(students, eq(enrollments.studentId, students.id))
          .where(
            and(
              eq(enrollments.organizationId, organizationId),
              inArray(enrollments.classroomId, classroomIds),
              eq(enrollments.status, 'active')
            )
          )
      );
      const studentUserIds = enrolledStudentUserIdsRows.map((r) => r.userId);

      if (studentUserIds.length > 0) {
        const pendingWriting = await withDbRetry(() =>
          db
            .select({
              id: writingSubmissions.id,
              studentName: users.fullName,
              promptTitle: writingPrompts.title,
              createdAt: writingSubmissions.createdAt,
            })
            .from(writingSubmissions)
            .innerJoin(users, eq(writingSubmissions.studentId, users.id))
            .innerJoin(writingPrompts, eq(writingSubmissions.promptId, writingPrompts.id))
            .where(
              and(
                eq(writingSubmissions.organizationId, organizationId),
                inArray(writingSubmissions.studentId, studentUserIds),
                eq(writingSubmissions.status, 'pending_teacher_review')
              )
            )
            .orderBy(desc(writingSubmissions.createdAt))
            .limit(6)
        );

        for (const w of pendingWriting) {
          rawItems.push({
            key: `writing:pending:${w.id}`,
            category: 'writing_review',
            priority: 'action',
            titleAr: `نص كتابي بانتظار اعتمادك — ${w.studentName}`,
            bodyAr: `الموضوع: «${w.promptTitle}» — جاهز لمراجعة الدرجة والتغذية الراجعة.`,
            targetSection: 'teacher',
            createdAt: isoOrNow(w.createdAt),
            metaLabelAr: 'ورشة الكتابة',
          });
        }
      }
    }
  }

  // 3. Student Action Feed
  if (organizationId && effectiveRole === 'student') {
    const [studentRow] = await withDbRetry(() =>
      db
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.organizationId, organizationId), eq(students.userId, userId)))
        .limit(1)
    );

    if (studentRow) {
      // 3a. Open Masar Proctor Sessions for student's classroom(s)
      const myEnrolls = await withDbRetry(() =>
        db
          .select({ classroomId: enrollments.classroomId })
          .from(enrollments)
          .where(
            and(
              eq(enrollments.organizationId, organizationId),
              eq(enrollments.studentId, studentRow.id),
              eq(enrollments.status, 'active')
            )
          )
      );
      const myClassroomIds = myEnrolls.map((e) => e.classroomId);

      if (myClassroomIds.length > 0) {
        const openSessions = await withDbRetry(() =>
          db
            .select({
              sessionId: masarProctorSessions.id,
              classroomName: classrooms.name,
              createdAt: masarProctorSessions.createdAt,
            })
            .from(masarProctorSessions)
            .innerJoin(classrooms, eq(masarProctorSessions.classroomId, classrooms.id))
            .where(
              and(
                eq(masarProctorSessions.organizationId, organizationId),
                inArray(masarProctorSessions.classroomId, myClassroomIds),
                eq(masarProctorSessions.status, 'open')
              )
            )
            .orderBy(desc(masarProctorSessions.createdAt))
            .limit(3)
        );

        for (const sess of openSessions) {
          rawItems.push({
            key: `masar:open_session:${sess.sessionId}`,
            category: 'masar_live',
            priority: 'urgent',
            titleAr: `جلسة اختبار «مسار» مفتوحة الآن — ${sess.classroomName}`,
            bodyAr: 'أدخل كلمة المرور من معلمك لبدء الاختبار التكيفي.',
            targetSection: 'masar',
            createdAt: isoOrNow(sess.createdAt),
            metaLabelAr: 'اختبار مسار',
          });
        }
      }

      // 3b. Open Assignments / Differentiated Tasks
      const openAssignments = await withDbRetry(() =>
        db
          .select({
            subId: assignmentSubmissions.id,
            title: assignments.title,
            dueAt: assignments.dueAt,
            createdAt: assignments.createdAt,
          })
          .from(assignmentSubmissions)
          .innerJoin(assignments, eq(assignmentSubmissions.assignmentId, assignments.id))
          .where(
            and(
              eq(assignments.organizationId, organizationId),
              eq(assignmentSubmissions.studentId, studentRow.id),
              inArray(assignmentSubmissions.status, ['not_started', 'in_progress'])
            )
          )
          .orderBy(desc(assignments.createdAt))
          .limit(5)
      );

      for (const a of openAssignments) {
        rawItems.push({
          key: `assignment:open:${a.subId}`,
          category: 'assignment',
          priority: 'action',
          titleAr: `واجب تدريبي متاح: ${a.title}`,
          bodyAr: a.dueAt
            ? `تاريخ التسليم: ${new Date(a.dueAt).toLocaleDateString('ar-SA')}`
            : 'ابدأ التدريب لتحقيق الإتقان المتحقق.',
          targetSection: 'practice',
          createdAt: isoOrNow(a.createdAt),
          metaLabelAr: 'الواجبات',
        });
      }

      // 3c. Reviewed Writing Submissions (Needs revision or Approved)
      const reviewedWriting = await withDbRetry(() =>
        db
          .select({
            id: writingSubmissions.id,
            status: writingSubmissions.status,
            promptTitle: writingPrompts.title,
            reviewedAt: writingSubmissions.reviewedAt,
          })
          .from(writingSubmissions)
          .innerJoin(writingPrompts, eq(writingSubmissions.promptId, writingPrompts.id))
          .where(
            and(
              eq(writingSubmissions.organizationId, organizationId),
              eq(writingSubmissions.studentId, userId),
              inArray(writingSubmissions.status, ['needs_revision', 'approved'])
            )
          )
          .orderBy(desc(writingSubmissions.reviewedAt))
          .limit(3)
      );

      for (const rw of reviewedWriting) {
        rawItems.push({
          key: `writing:reviewed:${rw.id}:${rw.status}`,
          category: 'writing_review',
          priority: rw.status === 'needs_revision' ? 'action' : 'info',
          titleAr:
            rw.status === 'needs_revision'
              ? `أعاد المعلم نصّك للتحسين — ${rw.promptTitle}`
              : `اعتمد المعلم نصّك الكتابي — ${rw.promptTitle}`,
          bodyAr:
            rw.status === 'needs_revision'
              ? 'اطّلع على ملاحظات المعلم في ورشة الكتابة وحسّن مسودتك.'
              : 'أحسنت! يمكنك الاطلاع على درجتك وملاحظات المعلم.',
          targetSection: 'practice',
          createdAt: isoOrNow(rw.reviewedAt),
          metaLabelAr: 'ورشة الكتابة',
        });
      }

      // 3d. Masar Goal Card awaiting student commitment
      const uncommittedGoals = await withDbRetry(() =>
        db
          .select({
            id: masarStudentGoals.id,
            chosenTargetScore: masarStudentGoals.chosenTargetScore,
            createdAt: masarStudentGoals.createdAt,
          })
          .from(masarStudentGoals)
          .where(
            and(
              eq(masarStudentGoals.organizationId, organizationId),
              eq(masarStudentGoals.studentUserId, userId),
              isNull(masarStudentGoals.studentCommittedAt)
            )
          )
          .orderBy(desc(masarStudentGoals.createdAt))
          .limit(2)
      );

      for (const g of uncommittedGoals) {
        rawItems.push({
          key: `masar:student_goal:${g.id}`,
          category: 'masar_goal',
          priority: 'info',
          titleAr: `بطاقة هدف النمو جاهزة (هدفك: ${g.chosenTargetScore})`,
          bodyAr: 'راجع هدفك الشخصي في «مسار» وسجّل التزامك لتحقيقه هذا الفصل.',
          targetSection: 'masar',
          createdAt: isoOrNow(g.createdAt),
          metaLabelAr: 'هدف النمو',
        });
      }
    }
  }

  // 4. Parent / Guardian Action Feed
  if (organizationId && effectiveRole === 'parent') {
    const childRows = await withDbRetry(() =>
      db
        .select({
          studentId: students.id,
          studentUserId: students.userId,
          fullName: users.fullName,
        })
        .from(students)
        .innerJoin(users, eq(students.userId, users.id))
        .where(
          and(
            eq(students.organizationId, organizationId),
            eq(students.guardianUserId, userId)
          )
        )
    );
    const childStudentIds = childRows.map((c) => c.studentId);
    const childUserIds = childRows.map((c) => c.studentUserId);
    const childNameByUserId = new Map(childRows.map((c) => [c.studentUserId, c.fullName]));
    const childNameByStudentId = new Map(childRows.map((c) => [c.studentId, c.fullName]));

    if (childUserIds.length > 0 && childStudentIds.length > 0) {
      // 4a. Masar Growth Goals awaiting parent family pledge
      const pendingPledges = await withDbRetry(() =>
        db
          .select({
            id: masarStudentGoals.id,
            studentUserId: masarStudentGoals.studentUserId,
            chosenTargetScore: masarStudentGoals.chosenTargetScore,
            createdAt: masarStudentGoals.createdAt,
          })
          .from(masarStudentGoals)
          .where(
            and(
              eq(masarStudentGoals.organizationId, organizationId),
              inArray(masarStudentGoals.studentUserId, childUserIds),
              isNull(masarStudentGoals.parentCommittedAt)
            )
          )
          .orderBy(desc(masarStudentGoals.createdAt))
          .limit(4)
      );

      for (const p of pendingPledges) {
        const childName = childNameByUserId.get(p.studentUserId) ?? 'ابنك/ابنتك';
        rawItems.push({
          key: `masar:parent_pledge:${p.id}`,
          category: 'masar_goal',
          priority: 'action',
          titleAr: `تعهّد الأسرة بانتظار توقيعك — ${childName}`,
          bodyAr: `هدف النمو المعتمد في «مسار» هو ${p.chosenTargetScore} نقطة. وقّع التعهّد الأسري لدعمه.`,
          targetSection: 'parent',
          createdAt: isoOrNow(p.createdAt),
          metaLabelAr: 'تعهّد الأسرة',
        });
      }

      // 4b. Recent Completed Masar Reports
      const recentMasar = await withDbRetry(() =>
        db
          .select({
            attemptId: masarAttempts.id,
            studentUserId: masarAttempts.studentUserId,
            finalScaleScore: masarAttempts.finalScaleScore,
            completedAt: masarAttempts.completedAt,
          })
          .from(masarAttempts)
          .where(
            and(
              eq(masarAttempts.organizationId, organizationId),
              inArray(masarAttempts.studentUserId, childUserIds),
              eq(masarAttempts.status, 'completed'),
              eq(masarAttempts.isInvalidated, false)
            )
          )
          .orderBy(desc(masarAttempts.completedAt))
          .limit(4)
      );

      for (const m of recentMasar) {
        const childName = childNameByUserId.get(m.studentUserId) ?? 'ابنك/ابنتك';
        rawItems.push({
          key: `masar:parent_report:${m.attemptId}`,
          category: 'parent_report',
          priority: 'info',
          titleAr: `صدر تقرير «مسار» الرسمي — ${childName}`,
          bodyAr: `الدرجة التكيفية: ${m.finalScaleScore ?? '—'} — جاهز للاستعراض والطباعة في بوابة ولي الأمر.`,
          targetSection: 'parent',
          createdAt: isoOrNow(m.completedAt),
          metaLabelAr: 'تقارير مسار',
        });
      }

      // 4c. Active / In-Progress Remediation Plans issued for guardian's linked children
      const activeRemediations = await withDbRetry(() =>
        db
          .select({
            planId: remediationPlans.id,
            studentId: remediationPlans.studentId,
            skillId: remediationPlans.skillId,
            planType: remediationPlans.planType,
            status: remediationPlans.status,
            skillTitle: skills.title,
            interventionBatchId: remediationPlans.interventionBatchId,
            batchTitle: interventionBatches.batchTitle,
            createdAt: remediationPlans.createdAt,
          })
          .from(remediationPlans)
          .innerJoin(skills, eq(remediationPlans.skillId, skills.id))
          .leftJoin(
            interventionBatches,
            and(
              eq(remediationPlans.interventionBatchId, interventionBatches.id),
              eq(interventionBatches.organizationId, organizationId)
            )
          )
          .where(
            and(
              eq(remediationPlans.organizationId, organizationId),
              inArray(remediationPlans.studentId, childStudentIds),
              inArray(remediationPlans.status, ['active', 'in_progress', 'pending'])
            )
          )
          .orderBy(desc(remediationPlans.createdAt))
          .limit(6)
      );

      const seenBatchStudentPairs = new Set<string>();
      for (const rp of activeRemediations) {
        const childName = childNameByStudentId.get(rp.studentId) ?? 'ابنك/ابنتك';
        const planTypeLabel =
          rp.planType === 'enrichment'
            ? 'خطة إثرائية'
            : rp.planType === 'reinforcement'
            ? 'خطة تعزيزية'
            : 'خطة علاجية';

        rawItems.push({
          key: `parent:remediation_plan:${rp.planId}`,
          category: 'remediation_plan',
          priority: rp.planType === 'remediation' ? 'action' : 'info',
          titleAr: `${planTypeLabel} جديدة لـ ${childName} — ${rp.skillTitle}`,
          bodyAr: rp.batchTitle
            ? `أُصدرت ضمن دفعة «${rp.batchTitle}». راجع بطاقة أثر التدخل والأنشطة المنزلية المقترحة.`
            : 'أصدر المعلم خطة دعم مستهدفة لهذه المهارة. يمكنك متابعة التقدّم والأنشطة المنزلية في بوابة ولي الأمر.',
          targetSection: 'parent',
          createdAt: isoOrNow(rp.createdAt),
          metaLabelAr: planTypeLabel,
        });

        // 4d. Distinct Intervention Batch notification per (batchId, childStudentId)
        if (rp.interventionBatchId && rp.batchTitle) {
          const pairKey = `${rp.interventionBatchId}:${rp.studentId}`;
          if (!seenBatchStudentPairs.has(pairKey)) {
            seenBatchStudentPairs.add(pairKey);
            rawItems.push({
              key: `parent:intervention_batch:${rp.interventionBatchId}:${rp.studentId}`,
              category: 'intervention_batch',
              priority: 'action',
              titleAr: `إدراج ${childName} في دفعة تدخل: ${rp.batchTitle}`,
              bodyAr: 'خصّص المعلم حزمة دعم متمايزة لمتابعة تقدّم ابنك/ابنتك. اطّلع على تفاصيلها في بطاقة الأثر.',
              targetSection: 'parent',
              createdAt: isoOrNow(rp.createdAt),
              metaLabelAr: 'دفعة تدخل',
            });
          }
        }
      }

      const activeRemediatedSkillPairs = new Set(
        activeRemediations.map((rp) => `${rp.studentId}:${rp.skillId}`)
      );

      // 4e. Open Targeted / Remedial Assignments issued for guardian's linked children
      const openChildAssignments = await withDbRetry(() =>
        db
          .select({
            subId: assignmentSubmissions.id,
            studentId: assignmentSubmissions.studentId,
            skillId: assignments.skillId,
            title: assignments.title,
            instructions: assignments.instructions,
            dueAt: assignments.dueAt,
            createdAt: assignments.createdAt,
          })
          .from(assignmentSubmissions)
          .innerJoin(assignments, eq(assignmentSubmissions.assignmentId, assignments.id))
          .where(
            and(
              eq(assignments.organizationId, organizationId),
              inArray(assignmentSubmissions.studentId, childStudentIds),
              inArray(assignmentSubmissions.status, ['not_started', 'in_progress']),
              eq(assignments.status, 'active')
            )
          )
          .orderBy(desc(assignments.createdAt))
          .limit(6)
      );

      for (const a of openChildAssignments) {
        const childName = childNameByStudentId.get(a.studentId) ?? 'ابنك/ابنتك';
        const isRemedial =
          activeRemediatedSkillPairs.has(`${a.studentId}:${a.skillId}`) ||
          a.title.includes('علاجي') ||
          a.title.includes('تدخل') ||
          (a.instructions?.includes('علاجي') ?? false);
        rawItems.push({
          key: `parent:remedial_assignment:${a.subId}`,
          category: 'assignment',
          priority: isRemedial ? 'action' : 'info',
          titleAr: `${isRemedial ? 'واجب علاجي جديد' : 'واجب تدريبي متاح'} لـ ${childName}: ${a.title}`,
          bodyAr: a.dueAt
            ? `تاريخ التسليم المستهدف: ${new Date(a.dueAt).toLocaleDateString('ar-SA')}.`
            : 'واجب مسند لمتابعة الإتقان — يمكنك تشجيع ابنك/ابنتك على إنجازه.',
          targetSection: 'parent',
          createdAt: isoOrNow(a.createdAt),
          metaLabelAr: isRemedial ? 'واجب علاجي' : 'الواجبات',
        });
      }
    }
  }

  // Sort: urgent first, then action, then info; newest first inside each tier
  const priorityOrder = { urgent: 0, action: 1, info: 2 };
  rawItems.sort(
    (a, b) =>
      priorityOrder[a.priority] - priorityOrder[b.priority] ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const sliced = rawItems.slice(0, 20);
  const keys = sliced.map((i) => i.key);

  const readRows =
    keys.length > 0
      ? await withDbRetry(() =>
          db
            .select({ notificationKey: userNotificationReads.notificationKey })
            .from(userNotificationReads)
            .where(
              and(
                eq(userNotificationReads.userId, userId),
                inArray(userNotificationReads.notificationKey, keys)
              )
            )
        )
      : [];

  const readSet = new Set(readRows.map((r) => r.notificationKey));
  const items: PlatformNotificationItemDto[] = sliced.map((item) => ({
    ...item,
    isRead: readSet.has(item.key),
  }));

  const unreadCount = items.filter((i) => !i.isRead).length;
  const urgentCount = items.filter((i) => !i.isRead && i.priority === 'urgent').length;

  return {
    items,
    unreadCount,
    urgentCount,
    generatedAt: new Date().toISOString(),
  };
}

export async function markNotificationsRead(params: {
  userId: number;
  organizationId: number | null;
  notificationKeys: string[];
}): Promise<{ markedCount: number }> {
  const uniqueKeys = Array.from(
    new Set(params.notificationKeys.map((k) => k.trim()).filter((k) => k.length > 0 && k.length <= 160))
  ).slice(0, 50);

  if (uniqueKeys.length === 0) {
    return { markedCount: 0 };
  }

  await withDbRetry(() =>
    db
      .insert(userNotificationReads)
      .values(
        uniqueKeys.map((key) => ({
          userId: params.userId,
          organizationId: params.organizationId,
          notificationKey: key,
        }))
      )
      .onConflictDoNothing({
        target: [userNotificationReads.userId, userNotificationReads.notificationKey],
      })
  );

  return { markedCount: uniqueKeys.length };
}
