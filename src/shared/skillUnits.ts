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

export const UNIT_MICRO_STATUS_LABELS: Record<MasteryStatus, string> = {
  unverified: 'لم يبدأ',
  in_progress: 'قيد التدريب',
  foundation_needed: 'يحتاج مراجعة',
  candidate: 'جاهز للتحقق',
  verified: 'مُتقن',
};
