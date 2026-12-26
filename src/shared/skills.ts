export type CognitiveLevel =
  | 'recall'
  | 'comprehension'
  | 'application'
  | 'analysis'
  | 'synthesis'
  | 'evaluation';

export type TrackType = 'micro_skills' | 'linguistic_foundations' | 'graded_grammar';

export type GrammarTier = 'foundational' | 'intermediate' | 'advanced';

export type PublishStatus = 'draft' | 'in_review' | 'published' | 'archived';

export type PrerequisiteStrength = 'required' | 'recommended';

export const COGNITIVE_LEVELS: readonly CognitiveLevel[] = [
  'recall',
  'comprehension',
  'application',
  'analysis',
  'synthesis',
  'evaluation',
] as const;

export const COGNITIVE_LEVEL_LABELS: Record<CognitiveLevel, string> = {
  recall: 'التذكّر',
  comprehension: 'الفهم والاستيعاب',
  application: 'التطبيق',
  analysis: 'التحليل',
  synthesis: 'التركيب والإنتاج',
  evaluation: 'التقويم والنقد',
};

export const TRACK_TYPES: readonly TrackType[] = [
  'micro_skills',
  'linguistic_foundations',
  'graded_grammar',
] as const;

export const TRACK_LABELS: Record<TrackType, { labelAr: string; shortAr: string }> = {
  micro_skills: {
    labelAr: 'مسار المهارات المصغرة والتدريب المستمر',
    shortAr: 'المهارات المصغرة',
  },
  linguistic_foundations: {
    labelAr: 'بناء الملكات اللغوية (شبيهات المتون)',
    shortAr: 'بناء الملكات (شبيهات المتون)',
  },
  graded_grammar: {
    labelAr: 'النحو المتدرّج (3 مستويات: تأسيسي، متوسط، متقدم)',
    shortAr: 'النحو المتدرّج (3 مستويات)',
  },
};

export const GRAMMAR_TIERS: readonly GrammarTier[] = [
  'foundational',
  'intermediate',
  'advanced',
] as const;

export const GRAMMAR_TIER_LABELS: Record<GrammarTier, string> = {
  foundational: 'تأسيسي',
  intermediate: 'متوسط',
  advanced: 'متقدم',
};

export const PUBLISH_STATUSES: readonly PublishStatus[] = [
  'draft',
  'in_review',
  'published',
  'archived',
] as const;

export const PUBLISH_STATUS_LABELS: Record<PublishStatus, string> = {
  draft: 'مسودة',
  in_review: 'قيد المراجعة التربوية',
  published: 'منشورة ومعتمدة',
  archived: 'مؤرشفة',
};

export const DIFFICULTY_LABELS: Record<number, string> = {
  1: 'تأسيسي',
  2: 'متوسط',
  3: 'متقدم',
  4: 'تحدٍّ عالٍ',
  5: 'إثرائي',
};

export const SKILL_CODE_REGEX = /^(RD|VC|GR|MO|SP|WR|RH|LC)-[A-Z0-9]{2,4}-\d{2}$/;

export function isValidSkillCode(code: string): boolean {
  return SKILL_CODE_REGEX.test(code.trim().toUpperCase());
}

export function isValidGradeRange(minGrade: number, maxGrade: number): boolean {
  return (
    Number.isInteger(minGrade) &&
    Number.isInteger(maxGrade) &&
    minGrade >= 1 &&
    maxGrade <= 12 &&
    minGrade <= maxGrade
  );
}

export interface PrerequisiteEdge {
  skillId: number;
  prerequisiteSkillId: number;
}

/**
 * Checks if adding the directed edge (skillId requires prerequisiteSkillId)
 * would introduce a cycle in the prerequisite graph (DAG invariant).
 * A cycle occurs if skillId === prerequisiteSkillId OR if skillId is already
 * reachable when traversing prerequisites starting from prerequisiteSkillId.
 */
export function wouldCreatePrerequisiteCycle(
  skillId: number,
  prerequisiteSkillId: number,
  existingEdges: readonly PrerequisiteEdge[]
): boolean {
  if (skillId === prerequisiteSkillId) {
    return true;
  }

  const adj = new Map<number, number[]>();
  for (const edge of existingEdges) {
    const list = adj.get(edge.skillId);
    if (list) {
      list.push(edge.prerequisiteSkillId);
    } else {
      adj.set(edge.skillId, [edge.prerequisiteSkillId]);
    }
  }

  const visited = new Set<number>();
  const stack: number[] = [prerequisiteSkillId];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === skillId) {
      return true;
    }
    if (visited.has(current)) continue;
    visited.add(current);

    const prereqs = adj.get(current);
    if (prereqs) {
      for (const next of prereqs) {
        if (!visited.has(next)) {
          stack.push(next);
        }
      }
    }
  }

  return false;
}
