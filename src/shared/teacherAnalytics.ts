import type { MasteryStatus } from './mastery.ts';
import type { UserRole } from './rbac.ts';

export type AssignmentStatus = 'draft' | 'active' | 'closed';
export type SubmissionStatus = 'not_started' | 'in_progress' | 'submitted' | 'reviewed';
export type RemediationStatus = 'active' | 'in_progress' | 'completed' | 'dismissed';
export type StudentAttentionLevel = 'needs_intervention' | 'watch' | 'on_track' | 'not_started';

export function formatArabicStudentsCount(count: number): string {
  if (count <= 0) return 'لا يوجد طلاب مسكَّنون بعد';
  if (count === 1) return 'طالب واحد';
  if (count === 2) return 'طالبان';
  if (count <= 10) return `${count} طلاب`;
  return `${count} طالبًا`;
}

export function formatArabicClassroomsCount(count: number): string {
  if (count <= 0) return 'لا توجد فصول';
  if (count === 1) return 'فصل واحد';
  if (count === 2) return 'فصلان';
  if (count <= 10) return `${count} فصول`;
  return `${count} فصلًا`;
}

export const ASSIGNMENT_STATUS_LABELS: Record<
  AssignmentStatus,
  { labelAr: string; tone: 'slate' | 'teal' | 'emerald' }
> = {
  draft: { labelAr: 'مسودة', tone: 'slate' },
  active: { labelAr: 'نشط للطلاب', tone: 'teal' },
  closed: { labelAr: 'مغلق', tone: 'emerald' },
};

export const SUBMISSION_STATUS_LABELS: Record<
  SubmissionStatus,
  { labelAr: string; tone: 'slate' | 'azure' | 'emerald' | 'teal' }
> = {
  not_started: { labelAr: 'لم يبدأ', tone: 'slate' },
  in_progress: { labelAr: 'قيد التدريب', tone: 'azure' },
  submitted: { labelAr: 'أتمّ الهدف', tone: 'emerald' },
  reviewed: { labelAr: 'تمت المراجعة', tone: 'teal' },
};

export const REMEDIATION_STATUS_LABELS: Record<
  RemediationStatus | 'pending',
  { labelAr: string; tone: 'amber' | 'azure' | 'emerald' | 'slate' }
> = {
  active: { labelAr: 'مقترحة / نشطة', tone: 'amber' },
  in_progress: { labelAr: 'قيد التنفيذ', tone: 'azure' },
  pending: { labelAr: 'قيد الانتظار (تاريخية)', tone: 'amber' },
  completed: { labelAr: 'مكتملة بنجاح', tone: 'emerald' },
  dismissed: { labelAr: 'مؤرشفة', tone: 'slate' },
};

export const ATTENTION_LEVEL_LABELS: Record<
  StudentAttentionLevel,
  { labelAr: string; shortAr: string; tone: 'amber' | 'azure' | 'emerald' | 'slate' }
> = {
  needs_intervention: {
    labelAr: 'يحتاج إلى تدخل علاجي',
    shortAr: 'يحتاج تأسيسًا',
    tone: 'amber',
  },
  watch: {
    labelAr: 'يحتاج إلى متابعة وتعزيز',
    shortAr: 'متابعة',
    tone: 'azure',
  },
  on_track: {
    labelAr: 'تقدّم متوازن ومتقن',
    shortAr: 'متقدّم',
    tone: 'emerald',
  },
  not_started: {
    labelAr: 'لم يبدأ التدريب بعد',
    shortAr: 'لم يبدأ',
    tone: 'slate',
  },
};

export interface StudentAttentionInput {
  attemptsCount: number;
  averageMasteryScore: number;
  foundationNeededCount: number;
  activeRemediationCount: number;
  overdueAssignmentsCount: number;
}

/**
 * Classifies a student's pedagogical support priority using constructive,
 * non-punitive criteria grounded in verified mastery and recurring error signals.
 */
export function classifyStudentAttentionLevel(
  input: StudentAttentionInput
): StudentAttentionLevel {
  if (input.activeRemediationCount > 0 || input.foundationNeededCount > 0) {
    return 'needs_intervention';
  }
  if (input.attemptsCount === 0) {
    return input.overdueAssignmentsCount > 0 ? 'watch' : 'not_started';
  }
  if (input.averageMasteryScore < 55) {
    return 'needs_intervention';
  }
  if (input.averageMasteryScore < 75 || input.overdueAssignmentsCount > 0) {
    return 'watch';
  }
  return 'on_track';
}

export interface ClassroomMasteryRecord {
  studentId: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectCode: string;
  subjectNameAr: string;
  masteryScore: number;
  verificationStatus: MasteryStatus;
  attemptsCount: number;
}

export interface ClassroomErrorRecord {
  skillId: number;
  errorType: string;
}

export interface ComputedClassroomSkillSummary {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectCode: string;
  subjectNameAr: string;
  practicedStudentsCount: number;
  verifiedCount: number;
  candidateCount: number;
  inProgressCount: number;
  foundationNeededCount: number;
  averageMasteryScore: number;
  dominantErrorType: string | null;
  needsGroupIntervention: boolean;
}

/**
 * Aggregates per-skill mastery metrics across a classroom's students and surfaces
 * skills with the highest need for group instruction or targeted skill assignments.
 */
export function computeClassroomSkillSummaries(params: {
  records: ClassroomMasteryRecord[];
  errors: ClassroomErrorRecord[];
  totalEnrolledStudents: number;
}): ComputedClassroomSkillSummary[] {
  const { records, errors } = params;
  const skillMap = new Map<
    number,
    {
      skillId: number;
      skillCode: string;
      skillTitle: string;
      subjectCode: string;
      subjectNameAr: string;
      scoreSum: number;
      practicedStudentsCount: number;
      verifiedCount: number;
      candidateCount: number;
      inProgressCount: number;
      foundationNeededCount: number;
    }
  >();

  for (const r of records) {
    if (r.attemptsCount <= 0 && r.verificationStatus === 'unverified') continue;
    let entry = skillMap.get(r.skillId);
    if (!entry) {
      entry = {
        skillId: r.skillId,
        skillCode: r.skillCode,
        skillTitle: r.skillTitle,
        subjectCode: r.subjectCode,
        subjectNameAr: r.subjectNameAr,
        scoreSum: 0,
        practicedStudentsCount: 0,
        verifiedCount: 0,
        candidateCount: 0,
        inProgressCount: 0,
        foundationNeededCount: 0,
      };
      skillMap.set(r.skillId, entry);
    }

    entry.practicedStudentsCount += 1;
    entry.scoreSum += r.masteryScore;
    if (r.verificationStatus === 'verified') entry.verifiedCount += 1;
    else if (r.verificationStatus === 'candidate') entry.candidateCount += 1;
    else if (r.verificationStatus === 'foundation_needed') entry.foundationNeededCount += 1;
    else entry.inProgressCount += 1;
  }

  const errorsBySkill = new Map<number, Map<string, number>>();
  for (const err of errors) {
    if (!err.errorType) continue;
    let counts = errorsBySkill.get(err.skillId);
    if (!counts) {
      counts = new Map<string, number>();
      errorsBySkill.set(err.skillId, counts);
    }
    counts.set(err.errorType, (counts.get(err.errorType) ?? 0) + 1);
  }

  const summaries: ComputedClassroomSkillSummary[] = [];
  for (const entry of skillMap.values()) {
    const avg =
      entry.practicedStudentsCount > 0
        ? Math.round(entry.scoreSum / entry.practicedStudentsCount)
        : 0;

    let dominantErrorType: string | null = null;
    let maxErrCount = 0;
    const errCounts = errorsBySkill.get(entry.skillId);
    if (errCounts) {
      for (const [eType, count] of errCounts.entries()) {
        if (count > maxErrCount) {
          maxErrCount = count;
          dominantErrorType = eType;
        }
      }
    }

    const needsGroupIntervention =
      entry.foundationNeededCount > 0 || (entry.practicedStudentsCount > 0 && avg < 70);

    summaries.push({
      skillId: entry.skillId,
      skillCode: entry.skillCode,
      skillTitle: entry.skillTitle,
      subjectCode: entry.subjectCode,
      subjectNameAr: entry.subjectNameAr,
      practicedStudentsCount: entry.practicedStudentsCount,
      verifiedCount: entry.verifiedCount,
      candidateCount: entry.candidateCount,
      inProgressCount: entry.inProgressCount,
      foundationNeededCount: entry.foundationNeededCount,
      averageMasteryScore: avg,
      dominantErrorType,
      needsGroupIntervention,
    });
  }

  // Sort skills needing attention first (most foundationNeeded, then lowest avg mastery)
  summaries.sort((a, b) => {
    if (a.needsGroupIntervention !== b.needsGroupIntervention) {
      return a.needsGroupIntervention ? -1 : 1;
    }
    if (b.foundationNeededCount !== a.foundationNeededCount) {
      return b.foundationNeededCount - a.foundationNeededCount;
    }
    return a.averageMasteryScore - b.averageMasteryScore;
  });

  return summaries;
}

/**
 * Computes the next assignment submission status when a student completes or answers
 * inside an adaptive practice/verification session for the assigned skill.
 * Never downgrades a submission that a teacher already marked as `reviewed` or `submitted`.
 */
export function computeAssignmentSubmissionUpdate(params: {
  currentStatus: SubmissionStatus;
  previousBestScore: number | null;
  targetMasteryScore: number;
  sessionAverageScore: number;
  skillMasteryScore: number;
  sessionCompleted: boolean;
}): {
  nextStatus: SubmissionStatus;
  achievedScore: number;
  shouldStampSubmittedAt: boolean;
} {
  const candidateScore = Math.max(
    params.previousBestScore ?? 0,
    Math.round(params.skillMasteryScore),
    params.sessionCompleted ? Math.round(params.sessionAverageScore) : 0
  );

  if (params.currentStatus === 'reviewed') {
    return {
      nextStatus: 'reviewed',
      achievedScore: candidateScore,
      shouldStampSubmittedAt: false,
    };
  }

  const reachedTarget = candidateScore >= params.targetMasteryScore;

  if (params.currentStatus === 'submitted') {
    return {
      nextStatus: 'submitted',
      achievedScore: candidateScore,
      shouldStampSubmittedAt: false,
    };
  }

  if (reachedTarget) {
    return {
      nextStatus: 'submitted',
      achievedScore: candidateScore,
      shouldStampSubmittedAt: true,
    };
  }

  return {
    nextStatus: 'in_progress',
    achievedScore: candidateScore,
    shouldStampSubmittedAt: false,
  };
}

/**
 * Authorizes whether a caller with a given tenant role can inspect or manage a specific classroom.
 */
export function canAccessClassroomAnalytics(params: {
  role: UserRole;
  actorTeacherId: number | null;
  classroomTeacherId: number | null;
}): boolean {
  if (
    params.role === 'platform_super_admin' ||
    params.role === 'organization_admin' ||
    params.role === 'academic_supervisor'
  ) {
    return true;
  }
  if (params.role === 'teacher') {
    return (
      params.actorTeacherId !== null &&
      params.classroomTeacherId !== null &&
      params.actorTeacherId === params.classroomTeacherId
    );
  }
  return false;
}
