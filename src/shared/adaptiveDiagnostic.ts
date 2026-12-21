export interface AdaptiveSkillNode {
  id: number;
  skillCode: string;
  title: string;
  subjectCode: string;
  subjectNameAr: string;
  minGrade: number;
  maxGrade: number;
}

export interface AdaptivePrerequisiteEdge {
  skillId: number;
  prerequisiteSkillId: number;
  strength: 'required' | 'recommended';
}

export type AdaptiveProbeReason =
  | 'initial'
  | 'escalate'
  | 'root_cause_backtrack'
  | 'breadth';

export interface AdaptiveAnswerHistoryEntry {
  stepNumber: number;
  questionId: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectCode: string;
  difficultyLevel: number;
  isCorrect: boolean;
  probeReason: AdaptiveProbeReason;
  triggeredBySkillId: number | null;
  depth: number;
}

export interface AdaptiveBacktrackQueueItem {
  skillId: number;
  triggeredBySkillId: number;
  depth: number;
}

export interface AdaptiveStepDecision {
  shouldFinish: boolean;
  finishReason?: 'max_questions' | 'exhausted_pool';
  nextSkillId: number | null;
  targetDifficulty: number;
  probeReason: AdaptiveProbeReason;
  triggeredBySkillId: number | null;
  depth: number;
  updatedQueue: AdaptiveBacktrackQueueItem[];
}

export interface RootCauseGapDto {
  targetSkillId: number;
  targetSkillCode: string;
  targetSkillTitle: string;
  rootSkillId: number;
  rootSkillCode: string;
  rootSkillTitle: string;
  subjectCode: string;
  subjectNameAr: string;
  chainCodes: string[];
  chainTitles: string[];
  depth: number;
  severity: 'critical' | 'moderate';
  rationaleAr: string;
  recommendedSessionType: 'remediation' | 'guided_practice';
}

export interface AdaptiveDomainSummaryDto {
  subjectCode: string;
  subjectNameAr: string;
  questionsAnswered: number;
  correctCount: number;
  accuracyPercent: number;
}

export interface AdaptiveRemediationStepDto {
  order: number;
  skillId: number;
  skillCode: string;
  skillTitle: string;
  subjectCode: string;
  isRootCause: boolean;
  sessionType: 'remediation' | 'guided_practice';
  reasonAr: string;
}

export interface AdaptiveDiagnosticReportDto {
  totalQuestions: number;
  correctCount: number;
  overallAccuracyPercent: number;
  rootCauseGaps: RootCauseGapDto[];
  domainBreakdown: AdaptiveDomainSummaryDto[];
  remediationPlan: AdaptiveRemediationStepDto[];
  summaryAr: string;
}

export const ADAPTIVE_MAX_QUESTIONS_DEFAULT = 10;
export const ADAPTIVE_MAX_BACKTRACK_DEPTH = 2;

function clampDifficulty(level: number): number {
  return Math.max(1, Math.min(4, Math.round(level)));
}

function buildPrereqsMap(
  edges: readonly AdaptivePrerequisiteEdge[]
): Map<number, AdaptivePrerequisiteEdge[]> {
  const map = new Map<number, AdaptivePrerequisiteEdge[]>();
  for (const edge of edges) {
    if (edge.skillId === edge.prerequisiteSkillId) continue;
    const list = map.get(edge.skillId) ?? [];
    list.push(edge);
    map.set(edge.skillId, list);
  }
  for (const [, list] of map.entries()) {
    list.sort((a, b) => {
      if (a.strength === b.strength) return a.prerequisiteSkillId - b.prerequisiteSkillId;
      return a.strength === 'required' ? -1 : 1;
    });
  }
  return map;
}

function buildDependentsMap(
  edges: readonly AdaptivePrerequisiteEdge[]
): Map<number, number[]> {
  const map = new Map<number, number[]>();
  for (const edge of edges) {
    if (edge.skillId === edge.prerequisiteSkillId) continue;
    const list = map.get(edge.prerequisiteSkillId) ?? [];
    list.push(edge.skillId);
    map.set(edge.prerequisiteSkillId, list);
  }
  return map;
}

/**
 * Pure DAG-aware adaptive diagnostic next-step selector.
 * - Escalates difficulty or advances to a dependent skill on correct answers.
 * - Backtracks up to 2 levels along prerequisite edges on incorrect answers
 *   to pinpoint the root-cause foundational gap.
 */
export function pickNextAdaptiveStep(input: {
  allSkills: readonly AdaptiveSkillNode[];
  edges: readonly AdaptivePrerequisiteEdge[];
  availableSkillIds: ReadonlySet<number>;
  history: readonly AdaptiveAnswerHistoryEntry[];
  pendingBacktrackQueue: readonly AdaptiveBacktrackQueueItem[];
  maxQuestions?: number;
  subjectCodeFilter?: string | null;
}): AdaptiveStepDecision {
  const maxQuestions = Math.max(3, Math.min(15, input.maxQuestions ?? ADAPTIVE_MAX_QUESTIONS_DEFAULT));
  const testedSkillIds = new Set(input.history.map((h) => h.skillId));
  const prereqsMap = buildPrereqsMap(input.edges);
  const dependentsMap = buildDependentsMap(input.edges);

  // Filter candidate skills
  const candidateSkills = input.allSkills.filter((skill) => {
    if (!input.availableSkillIds.has(skill.id)) return false;
    if (input.subjectCodeFilter && skill.subjectCode !== input.subjectCodeFilter) {
      return false;
    }
    return true;
  });

  if (input.history.length >= maxQuestions) {
    return {
      shouldFinish: true,
      finishReason: 'max_questions',
      nextSkillId: null,
      targetDifficulty: 2,
      probeReason: 'breadth',
      triggeredBySkillId: null,
      depth: 0,
      updatedQueue: [],
    };
  }

  // Copy queue & prune already tested or unavailable items
  const queue: AdaptiveBacktrackQueueItem[] = input.pendingBacktrackQueue.filter(
    (item) => !testedSkillIds.has(item.skillId) && input.availableSkillIds.has(item.skillId)
  );
  const queuedIds = new Set(queue.map((q) => q.skillId));

  // If the most recent answer was incorrect, push direct prerequisites to the front
  const lastEntry = input.history[input.history.length - 1];
  if (lastEntry && !lastEntry.isCorrect && lastEntry.depth < ADAPTIVE_MAX_BACKTRACK_DEPTH) {
    const prereqs = prereqsMap.get(lastEntry.skillId) ?? [];
    const newItems: AdaptiveBacktrackQueueItem[] = [];
    for (const edge of prereqs) {
      const pid = edge.prerequisiteSkillId;
      if (testedSkillIds.has(pid) || queuedIds.has(pid) || !input.availableSkillIds.has(pid)) {
        continue;
      }
      newItems.push({
        skillId: pid,
        triggeredBySkillId: lastEntry.triggeredBySkillId ?? lastEntry.skillId,
        depth: lastEntry.depth + 1,
      });
      queuedIds.add(pid);
    }
    if (newItems.length > 0) {
      queue.unshift(...newItems);
    }
  }

  // Priority 1: Root-cause backtracking along prerequisites
  if (queue.length > 0) {
    const [nextBacktrack, ...restQueue] = queue;
    return {
      shouldFinish: false,
      nextSkillId: nextBacktrack.skillId,
      targetDifficulty: nextBacktrack.depth >= 2 ? 1 : 2,
      probeReason: 'root_cause_backtrack',
      triggeredBySkillId: nextBacktrack.triggeredBySkillId,
      depth: nextBacktrack.depth,
      updatedQueue: restQueue,
    };
  }

  // Remaining untested candidate skills
  const untested = candidateSkills.filter((s) => !testedSkillIds.has(s.id));
  if (untested.length === 0) {
    return {
      shouldFinish: true,
      finishReason: 'exhausted_pool',
      nextSkillId: null,
      targetDifficulty: 2,
      probeReason: 'breadth',
      triggeredBySkillId: null,
      depth: 0,
      updatedQueue: [],
    };
  }

  // Step 1 (Initial): Pick a middle-tier skill that HAS prerequisites if available
  // so that if the student misses it, we can immediately backtrack to diagnose root cause!
  if (!lastEntry) {
    const withPrereqs = untested.filter((s) => (prereqsMap.get(s.id)?.length ?? 0) > 0);
    const chosen = withPrereqs[0] ?? untested[0];
    return {
      shouldFinish: false,
      nextSkillId: chosen.id,
      targetDifficulty: 2,
      probeReason: 'initial',
      triggeredBySkillId: null,
      depth: 0,
      updatedQueue: [],
    };
  }

  // Priority 2: If student answered correctly, try escalating to a dependent skill in the same chain
  if (lastEntry.isCorrect) {
    const dependents = dependentsMap.get(lastEntry.skillId) ?? [];
    const availableDep = dependents.find(
      (depId) =>
        !testedSkillIds.has(depId) &&
        candidateSkills.some((c) => c.id === depId)
    );
    if (availableDep !== undefined) {
      return {
        shouldFinish: false,
        nextSkillId: availableDep,
        targetDifficulty: clampDifficulty(lastEntry.difficultyLevel + 1),
        probeReason: 'escalate',
        triggeredBySkillId: null,
        depth: 0,
        updatedQueue: [],
      };
    }
  }

  // Priority 3: Breadth coverage — prefer an Arabic domain not yet tested
  const testedDomains = new Set(input.history.map((h) => h.subjectCode));
  const unseenDomainSkill = untested.find(
    (s) => !testedDomains.has(s.subjectCode) && (prereqsMap.get(s.id)?.length ?? 0) > 0
  ) ?? untested.find((s) => !testedDomains.has(s.subjectCode));

  const nextSkill =
    unseenDomainSkill ??
    untested.find((s) => (prereqsMap.get(s.id)?.length ?? 0) > 0) ??
    untested[0];

  const targetDifficulty = lastEntry.isCorrect
    ? clampDifficulty(lastEntry.difficultyLevel + 1)
    : clampDifficulty(lastEntry.difficultyLevel - 1);

  return {
    shouldFinish: false,
    nextSkillId: nextSkill.id,
    targetDifficulty,
    probeReason: lastEntry.isCorrect ? 'escalate' : 'breadth',
    triggeredBySkillId: null,
    depth: 0,
    updatedQueue: [],
  };
}

/**
 * Pure DAG Root-Cause Report Builder.
 * Connects failed target skills to their deepest failed prerequisite in the session
 * to produce an actionable root-cause map and prerequisite-first remediation plan.
 */
export function computeRootCauseDiagnosticReport(input: {
  allSkills: readonly AdaptiveSkillNode[];
  edges: readonly AdaptivePrerequisiteEdge[];
  history: readonly AdaptiveAnswerHistoryEntry[];
}): AdaptiveDiagnosticReportDto {
  const skillById = new Map<number, AdaptiveSkillNode>();
  for (const s of input.allSkills) {
    skillById.set(s.id, s);
  }

  const totalQuestions = input.history.length;
  const correctCount = input.history.filter((h) => h.isCorrect).length;
  const overallAccuracyPercent =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  // Domain breakdown
  const domainMap = new Map<
    string,
    { subjectCode: string; subjectNameAr: string; total: number; correct: number }
  >();
  for (const entry of input.history) {
    const skill = skillById.get(entry.skillId);
    const subjectNameAr = skill?.subjectNameAr ?? entry.subjectCode;
    const agg = domainMap.get(entry.subjectCode) ?? {
      subjectCode: entry.subjectCode,
      subjectNameAr,
      total: 0,
      correct: 0,
    };
    agg.total += 1;
    if (entry.isCorrect) agg.correct += 1;
    domainMap.set(entry.subjectCode, agg);
  }

  const domainBreakdown: AdaptiveDomainSummaryDto[] = Array.from(domainMap.values())
    .map((d) => ({
      subjectCode: d.subjectCode,
      subjectNameAr: d.subjectNameAr,
      questionsAnswered: d.total,
      correctCount: d.correct,
      accuracyPercent: d.total > 0 ? Math.round((d.correct / d.total) * 100) : 0,
    }))
    .sort((a, b) => a.accuracyPercent - b.accuracyPercent);

  // Build prerequisite lookup
  const prereqsMap = buildPrereqsMap(input.edges);
  const answerBySkillId = new Map<number, AdaptiveAnswerHistoryEntry>();
  for (const entry of input.history) {
    answerBySkillId.set(entry.skillId, entry);
  }

  // Group backtracked failures by their triggering target skill
  const rootGapsByRootId = new Map<number, RootCauseGapDto>();
  const failedEntries = input.history.filter((h) => !h.isCorrect);

  // Identify top-level failed targets (depth === 0) first
  const topLevelFailures = failedEntries.filter((h) => h.depth === 0);

  for (const target of topLevelFailures) {
    const targetNode = skillById.get(target.skillId);
    if (!targetNode) continue;

    // Walk backwards along tested prerequisites that ALSO failed to find deepest root cause
    let deepestNode: AdaptiveSkillNode = targetNode;
    let deepestDepth = 0;
    const chainNodes: AdaptiveSkillNode[] = [targetNode];
    const visited = new Set<number>([targetNode.id]);

    let cursorId = targetNode.id;
    let passedPrereqNode: AdaptiveSkillNode | null = null;

    while (deepestDepth < ADAPTIVE_MAX_BACKTRACK_DEPTH) {
      const prereqs = prereqsMap.get(cursorId) ?? [];
      let foundFailedPrereq: AdaptiveSkillNode | null = null;

      for (const edge of prereqs) {
        if (visited.has(edge.prerequisiteSkillId)) continue;
        const ans = answerBySkillId.get(edge.prerequisiteSkillId);
        const pNode = skillById.get(edge.prerequisiteSkillId);
        if (!ans || !pNode) continue;

        if (!ans.isCorrect) {
          foundFailedPrereq = pNode;
          break;
        } else if (!passedPrereqNode) {
          passedPrereqNode = pNode;
        }
      }

      if (!foundFailedPrereq) break;
      visited.add(foundFailedPrereq.id);
      chainNodes.unshift(foundFailedPrereq); // Root comes first in chain
      deepestNode = foundFailedPrereq;
      deepestDepth += 1;
      cursorId = foundFailedPrereq.id;
    }

    const isTrueRootGap = deepestNode.id !== targetNode.id;
    const severity: 'critical' | 'moderate' = isTrueRootGap ? 'critical' : 'moderate';
    const rationaleAr = isTrueRootGap
      ? `الإخفاق في «${targetNode.title}» يرتبط بفجوة تأسيسية في المتطلب السابق «${deepestNode.title}»؛ البدء بمعالجة الجذر أولًا يسرّع الإتقان.`
      : passedPrereqNode
      ? `المتطلب السابق «${passedPrereqNode.title}» متقَن، والتعثر محصور في تطبيق مهارة «${targetNode.title}» نفسها.`
      : `تحتاج مهارة «${targetNode.title}» إلى تدريب علاجي مركّز لتثبيت القاعدة.`;

    const existing = rootGapsByRootId.get(deepestNode.id);
    if (!existing || existing.depth < deepestDepth) {
      rootGapsByRootId.set(deepestNode.id, {
        targetSkillId: targetNode.id,
        targetSkillCode: targetNode.skillCode,
        targetSkillTitle: targetNode.title,
        rootSkillId: deepestNode.id,
        rootSkillCode: deepestNode.skillCode,
        rootSkillTitle: deepestNode.title,
        subjectCode: deepestNode.subjectCode,
        subjectNameAr: deepestNode.subjectNameAr,
        chainCodes: chainNodes.map((n) => n.skillCode),
        chainTitles: chainNodes.map((n) => n.title),
        depth: deepestDepth,
        severity,
        rationaleAr,
        recommendedSessionType: isTrueRootGap ? 'remediation' : 'guided_practice',
      });
    }
  }

  const rootCauseGaps = Array.from(rootGapsByRootId.values()).sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return b.depth - a.depth;
  });

  // Build ordered prerequisite-first remediation plan (up to 5 focused steps)
  const remediationPlan: AdaptiveRemediationStepDto[] = [];
  const addedSkillIds = new Set<number>();

  for (const gap of rootCauseGaps) {
    if (!addedSkillIds.has(gap.rootSkillId)) {
      addedSkillIds.add(gap.rootSkillId);
      remediationPlan.push({
        order: remediationPlan.length + 1,
        skillId: gap.rootSkillId,
        skillCode: gap.rootSkillCode,
        skillTitle: gap.rootSkillTitle,
        subjectCode: gap.subjectCode,
        isRootCause: gap.rootSkillId !== gap.targetSkillId,
        sessionType: gap.recommendedSessionType,
        reasonAr: gap.rationaleAr,
      });
    }
    if (gap.targetSkillId !== gap.rootSkillId && !addedSkillIds.has(gap.targetSkillId)) {
      addedSkillIds.add(gap.targetSkillId);
      remediationPlan.push({
        order: remediationPlan.length + 1,
        skillId: gap.targetSkillId,
        skillCode: gap.targetSkillCode,
        skillTitle: gap.targetSkillTitle,
        subjectCode: gap.subjectCode,
        isRootCause: false,
        sessionType: 'guided_practice',
        reasonAr: `تطبيق لاحق بعد سد الفجوة الجذرية في «${gap.rootSkillTitle}».`,
      });
    }
    if (remediationPlan.length >= 5) break;
  }

  let summaryAr = '';
  if (rootCauseGaps.length === 0) {
    summaryAr =
      'أداء ممتاز! لم تُرصد فجوات تأسيسية في المهارات التي فُحصت، ويمكنك التقدّم بثقة إلى الوحدات الأعلى.';
  } else {
    const criticalCount = rootCauseGaps.filter((g) => g.severity === 'critical').length;
    if (criticalCount > 0) {
      summaryAr = `اكتشف المحرّك ${criticalCount} فجوة جذرية في المتطلبات السابقة من أصل ${rootCauseGaps.length} نقاط تحتاج دعمًا؛ ابدأ بخطوات المسار العلاجي بالترتيب لضمان تأسيس متين.`;
    } else {
      summaryAr = `المتطلبات التأسيسية لديك متماسكة، وتتركز نقاط التحسين في ${rootCauseGaps.length} مهارة تطبيقية يمكن تثبيتها عبر تدريب موجّه قصير.`;
    }
  }

  return {
    totalQuestions,
    correctCount,
    overallAccuracyPercent,
    rootCauseGaps,
    domainBreakdown,
    remediationPlan: remediationPlan.slice(0, 5),
    summaryAr,
  };
}
