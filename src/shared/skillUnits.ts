import type { MasteryStatus } from './mastery.ts';
import type { GrammarTier, TrackType } from './skills.ts';

export interface SkillUnitMicroSkillDto {
  skillId: number;
  skillCode: string;
  microSkillTag: string; // e.g., ف-1 .. ف-8
  unitOrder: number;
  title: string;
  description: string;
  isUnitMasteryExam: boolean;
  publishedQuestionCount: number;
  masteryScore: number;
  attemptsCount: number;
  verificationStatus: MasteryStatus;
  recommendedNext: boolean;
}

export interface SkillUnitDto {
  id: number;
  unitCode: string;
  subjectId: number;
  subjectCode: string;
  subjectNameAr: string;
  title: string;
  subtitle: string;
  description: string;
  trackType: TrackType;
  grammarTier: GrammarTier | null;
  minGrade: number;
  maxGrade: number;
  sortOrder: number;
  publishStatus: 'draft' | 'published' | 'archived';
  overallMasteryPercent: number;
  completedMicroSkillsCount: number;
  totalMicroSkillsCount: number;
  examVerified: boolean;
  sequenceIndexInSubject: number;
  isMastered: boolean;
  isLocked: boolean;
  unlockRequirementUnitId: number | null;
  unlockRequirementUnitTitle: string | null;
  unlockReasonAr: string | null;
  staffBypassUnlocked: boolean;
  microSkills: SkillUnitMicroSkillDto[];
}

export function computeUnitMasteryProgress(
  microSkills: Array<{
    masteryScore: number;
    verificationStatus: MasteryStatus;
    isUnitMasteryExam: boolean;
  }>
): {
  overallMasteryPercent: number;
  completedMicroSkillsCount: number;
  totalMicroSkillsCount: number;
  examVerified: boolean;
} {
  if (microSkills.length === 0) {
    return {
      overallMasteryPercent: 0,
      completedMicroSkillsCount: 0,
      totalMicroSkillsCount: 0,
      examVerified: false,
    };
  }

  let scoreSum = 0;
  let completedCount = 0;
  let examVerified = false;

  for (const item of microSkills) {
    const normalizedScore = Math.max(0, Math.min(100, Math.round(item.masteryScore || 0)));
    scoreSum += normalizedScore;
    if (item.verificationStatus === 'verified') {
      completedCount += 1;
      if (item.isUnitMasteryExam) {
        examVerified = true;
      }
    }
  }

  return {
    overallMasteryPercent: Math.round(scoreSum / microSkills.length),
    completedMicroSkillsCount: completedCount,
    totalMicroSkillsCount: microSkills.length,
    examVerified,
  };
}

export function pickRecommendedUnitMicroSkillId(
  microSkills: Array<{
    skillId: number;
    unitOrder: number;
    verificationStatus: MasteryStatus;
    isUnitMasteryExam: boolean;
  }>
): number | null {
  if (microSkills.length === 0) return null;
  const sorted = [...microSkills].sort((a, b) => a.unitOrder - b.unitOrder);

  // First non-verified regular micro-skill in progression order
  const nextRegular = sorted.find(
    (s) => !s.isUnitMasteryExam && s.verificationStatus !== 'verified'
  );
  if (nextRegular) return nextRegular.skillId;

  // Otherwise recommend the unit mastery exam if not verified yet
  const exam = sorted.find((s) => s.isUnitMasteryExam && s.verificationStatus !== 'verified');
  if (exam) return exam.skillId;

  return null;
}

const STAFF_LOCK_BYPASS_ROLES = new Set([
  'platform_super_admin',
  'organization_admin',
  'academic_supervisor',
  'teacher',
]);

export function isStaffRoleBypassingUnitLocks(role: string | null | undefined): boolean {
  if (!role) return false;
  return STAFF_LOCK_BYPASS_ROLES.has(role);
}

export interface SequentialUnitGatingInput {
  id: number;
  subjectCode: string;
  title: string;
  sortOrder: number;
  publishStatus: 'draft' | 'published' | 'archived';
  examVerified: boolean;
  completedMicroSkillsCount: number;
  totalMicroSkillsCount: number;
}

export interface SequentialUnitGatingMeta {
  sequenceIndexInSubject: number;
  isMastered: boolean;
  isLocked: boolean;
  unlockRequirementUnitId: number | null;
  unlockRequirementUnitTitle: string | null;
  unlockReasonAr: string | null;
  staffBypassUnlocked: boolean;
}

export function isUnitConsideredMastered(
  unit: Pick<
    SequentialUnitGatingInput,
    'id' | 'examVerified' | 'completedMicroSkillsCount' | 'totalMicroSkillsCount'
  >,
  diagnosticMasteredUnitIds?: ReadonlySet<number>
): boolean {
  if (unit.examVerified) return true;
  if (
    unit.totalMicroSkillsCount > 0 &&
    unit.completedMicroSkillsCount >= unit.totalMicroSkillsCount
  ) {
    return true;
  }
  if (diagnosticMasteredUnitIds?.has(unit.id)) {
    return true;
  }
  return false;
}

/**
 * Computes strict domain-scoped sequential locking across curriculum units:
 * - Each subjectCode (GR, SP, MO, RH) has its own independent ladder ordered by sortOrder -> id.
 * - Unit #1 in each subject is always unlocked.
 * - Unit #N (N > 1) requires Unit #(N-1) to be mastered (examVerified, all micro-skills verified,
 *   or diagnostic placement exemption).
 * - Staff roles (teacher, academic_supervisor, organization_admin, platform_super_admin) bypass locks.
 */
export function applySequentialUnitGating<T extends SequentialUnitGatingInput>(
  units: readonly T[],
  options: {
    bypassLocksForStaff: boolean;
    diagnosticMasteredUnitIds?: ReadonlySet<number>;
  }
): Array<T & SequentialUnitGatingMeta> {
  const bySubjectPublished = new Map<string, T[]>();

  for (const unit of units) {
    if (unit.publishStatus !== 'published') continue;
    const list = bySubjectPublished.get(unit.subjectCode);
    if (list) list.push(unit);
    else bySubjectPublished.set(unit.subjectCode, [unit]);
  }

  const metaByUnitId = new Map<number, SequentialUnitGatingMeta>();

  for (const [, subjectUnits] of bySubjectPublished) {
    const ordered = [...subjectUnits].sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.id - b.id;
    });

    for (let i = 0; i < ordered.length; i += 1) {
      const curr = ordered[i];
      const isMastered = isUnitConsideredMastered(curr, options.diagnosticMasteredUnitIds);

      if (i === 0) {
        metaByUnitId.set(curr.id, {
          sequenceIndexInSubject: 1,
          isMastered,
          isLocked: false,
          unlockRequirementUnitId: null,
          unlockRequirementUnitTitle: null,
          unlockReasonAr: null,
          staffBypassUnlocked: false,
        });
        continue;
      }

      const prev = ordered[i - 1];
      const prevMastered = isUnitConsideredMastered(prev, options.diagnosticMasteredUnitIds);

      if (prevMastered) {
        metaByUnitId.set(curr.id, {
          sequenceIndexInSubject: i + 1,
          isMastered,
          isLocked: false,
          unlockRequirementUnitId: null,
          unlockRequirementUnitTitle: null,
          unlockReasonAr: null,
          staffBypassUnlocked: false,
        });
      } else if (options.bypassLocksForStaff) {
        metaByUnitId.set(curr.id, {
          sequenceIndexInSubject: i + 1,
          isMastered,
          isLocked: false,
          unlockRequirementUnitId: prev.id,
          unlockRequirementUnitTitle: prev.title,
          unlockReasonAr: null,
          staffBypassUnlocked: true,
        });
      } else {
        metaByUnitId.set(curr.id, {
          sequenceIndexInSubject: i + 1,
          isMastered,
          isLocked: true,
          unlockRequirementUnitId: prev.id,
          unlockRequirementUnitTitle: prev.title,
          unlockReasonAr: `تُفتح هذه الوحدة تلقائيًا بعد إتقان الوحدة السابقة: «${prev.title}» (باجتياز اختبار الإتقان أو إتقان مهاراتها الثماني).`,
          staffBypassUnlocked: false,
        });
      }
    }
  }

  return units.map((unit) => {
    const meta = metaByUnitId.get(unit.id);
    if (meta) {
      return { ...unit, ...meta };
    }
    // Draft or archived unit (visible to staff only)
    const isMastered = isUnitConsideredMastered(unit, options.diagnosticMasteredUnitIds);
    return {
      ...unit,
      sequenceIndexInSubject: 0,
      isMastered,
      isLocked: false,
      unlockRequirementUnitId: null,
      unlockRequirementUnitTitle: null,
      unlockReasonAr: null,
      staffBypassUnlocked: false,
    };
  });
}

export const UNIT_MICRO_STATUS_LABELS: Record<MasteryStatus, string> = {
  unverified: 'لم يبدأ',
  in_progress: 'قيد التدريب',
  foundation_needed: 'يحتاج مراجعة',
  candidate: 'جاهز للتحقق',
  verified: 'مُتقن',
};
