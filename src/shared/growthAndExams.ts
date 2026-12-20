// Pure deterministic domain engines for Pillars 4 & 5:
// 1. Differentiated Remediation Grouping Engine (Teacher / Supervisor)
// 2. Table-of-Specifications Exam Blueprint Assembly Engine (PDF + Digital Assignment)
// 3. Fair 3-Category Weekly Mastery Challenge Engine (Students & Classrooms)
// 4. Parent 10-Minute Weekly Digest & Home Micro-Plan Engine

import { ERROR_TYPE_LABELS, type ErrorType } from './questions.ts';

// ============================================================
// 1. DIFFERENTIATED REMEDIATION GROUPING ENGINE
// ============================================================

export interface StudentGapSignalInput {
  studentId: number;
  fullName: string;
  gradeLevel: number;
  averageMasteryScore: number;
  weakestSkill: {
    skillId: number;
    skillCode: string;
    skillTitle: string;
    unitTitle: string | null;
    masteryScore: number;
    dominantErrorType: string | null;
  } | null;
  activeRemediationCount: number;
}

export interface SuggestedGroupStudent {
  studentId: number;
  fullName: string;
  gradeLevel: number;
  currentMasteryScore: number;
  dominantErrorType: string | null;
}

export type InterventionGroupType = 'remediation' | 'reinforcement' | 'enrichment';

export interface SuggestedInterventionGroup {
  groupId: string;
  groupNameAr: string;
  groupType: InterventionGroupType;
  targetSkillId: number;
  targetSkillCode: string;
  targetSkillTitle: string;
  unitTitle: string | null;
  dominantErrorType: string;
  recommendedInstructionsAr: string;
  targetMasteryScore: number;
  students: SuggestedGroupStudent[];
}

export interface FallbackSkillMeta {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  unitTitle: string | null;
}

export function buildDifferentiatedGroups(params: {
  students: StudentGapSignalInput[];
  fallbackRemediationSkill: FallbackSkillMeta | null;
  fallbackEnrichmentSkill: FallbackSkillMeta | null;
}): SuggestedInterventionGroup[] {
  const { students, fallbackRemediationSkill, fallbackEnrichmentSkill } = params;
  if (students.length === 0) return [];

  const buckets = new Map<
    string,
    {
      groupType: InterventionGroupType;
      skillId: number;
      skillCode: string;
      skillTitle: string;
      unitTitle: string | null;
      errorCounts: Map<string, number>;
      students: SuggestedGroupStudent[];
    }
  >();

  for (const st of students) {
    const weak = st.weakestSkill;
    if (weak && weak.masteryScore < 80) {
      const groupType: InterventionGroupType =
        weak.masteryScore < 60 ? 'remediation' : 'reinforcement';
      const key = `skill:${weak.skillId}`;
      const existing = buckets.get(key);
      const errType = weak.dominantErrorType ?? 'rule_application';
      if (existing) {
        existing.students.push({
          studentId: st.studentId,
          fullName: st.fullName,
          gradeLevel: st.gradeLevel,
          currentMasteryScore: Math.round(weak.masteryScore),
          dominantErrorType: weak.dominantErrorType,
        });
        existing.errorCounts.set(errType, (existing.errorCounts.get(errType) ?? 0) + 1);
        if (groupType === 'remediation') {
          existing.groupType = 'remediation';
        }
      } else {
        const errorCounts = new Map<string, number>();
        errorCounts.set(errType, 1);
        buckets.set(key, {
          groupType,
          skillId: weak.skillId,
          skillCode: weak.skillCode,
          skillTitle: weak.skillTitle,
          unitTitle: weak.unitTitle,
          errorCounts,
          students: [
            {
              studentId: st.studentId,
              fullName: st.fullName,
              gradeLevel: st.gradeLevel,
              currentMasteryScore: Math.round(weak.masteryScore),
              dominantErrorType: weak.dominantErrorType,
            },
          ],
        });
      }
    } else if (st.averageMasteryScore < 65 && fallbackRemediationSkill) {
      // Student has no recorded attempts yet -> foundational onboarding group
      const key = `skill:${fallbackRemediationSkill.skillId}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.students.push({
          studentId: st.studentId,
          fullName: st.fullName,
          gradeLevel: st.gradeLevel,
          currentMasteryScore: Math.round(st.averageMasteryScore),
          dominantErrorType: 'concept_misunderstanding',
        });
      } else {
        buckets.set(key, {
          groupType: 'remediation',
          skillId: fallbackRemediationSkill.skillId,
          skillCode: fallbackRemediationSkill.skillCode,
          skillTitle: fallbackRemediationSkill.skillTitle,
          unitTitle: fallbackRemediationSkill.unitTitle,
          errorCounts: new Map([['concept_misunderstanding', 1]]),
          students: [
            {
              studentId: st.studentId,
              fullName: st.fullName,
              gradeLevel: st.gradeLevel,
              currentMasteryScore: Math.round(st.averageMasteryScore),
              dominantErrorType: 'concept_misunderstanding',
            },
          ],
        });
      }
    } else if (fallbackEnrichmentSkill || fallbackRemediationSkill) {
      const target = fallbackEnrichmentSkill ?? fallbackRemediationSkill!;
      const key = `enrichment:${target.skillId}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.students.push({
          studentId: st.studentId,
          fullName: st.fullName,
          gradeLevel: st.gradeLevel,
          currentMasteryScore: Math.round(st.averageMasteryScore),
          dominantErrorType: null,
        });
      } else {
        buckets.set(key, {
          groupType: 'enrichment',
          skillId: target.skillId,
          skillCode: target.skillCode,
          skillTitle: target.skillTitle,
          unitTitle: target.unitTitle,
          errorCounts: new Map([['rule_application', 1]]),
          students: [
            {
              studentId: st.studentId,
              fullName: st.fullName,
              gradeLevel: st.gradeLevel,
              currentMasteryScore: Math.round(st.averageMasteryScore),
              dominantErrorType: null,
            },
          ],
        });
      }
    }
  }

  // Sort remediation first (by largest student count), enrichment last
  const sorted = Array.from(buckets.values()).sort((a, b) => {
    const rank = (t: InterventionGroupType) =>
      t === 'remediation' ? 0 : t === 'reinforcement' ? 1 : 2;
    if (rank(a.groupType) !== rank(b.groupType)) {
      return rank(a.groupType) - rank(b.groupType);
    }
    return b.students.length - a.students.length;
  });

  return sorted.map((bucket, idx) => {
    let dominantErrorType = 'rule_application';
    let bestCount = -1;
    for (const [err, cnt] of bucket.errorCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        dominantErrorType = err;
      }
    }

    const errorLabel =
      ERROR_TYPE_LABELS[dominantErrorType as ErrorType] ?? 'تطبيق القاعدة اللغوية';

    const prefix =
      bucket.groupType === 'remediation'
        ? 'مجموعة العلاج المركّز'
        : bucket.groupType === 'reinforcement'
        ? 'مجموعة التثبيت التطبيقي'
        : 'مجموعة الإثراء والتحدي';

    const recommendedInstructionsAr =
      bucket.groupType === 'remediation'
        ? `مراجعة الشرح المختصر لمهارة «${bucket.skillTitle}» ومعالجة نمط الخطأ الشائع (${errorLabel}) عبر جلسة علاجية ثم التحقق المستقل.`
        : bucket.groupType === 'reinforcement'
        ? `تطبيقات موجهة لتثبيت مهارة «${bucket.skillTitle}» ورفع الإتقان فوق ٨٥٪ مع الانتباه إلى ${errorLabel}.`
        : `أنشطة إثرائية متقدمة وتحدي تطبيقات عليا في مهارة «${bucket.skillTitle}» لتعزيز التميز اللغوي.`;

    return {
      groupId: `grp-${idx + 1}-${bucket.skillId}`,
      groupNameAr: `${prefix} (${idx + 1}): ${bucket.skillTitle}`,
      groupType: bucket.groupType,
      targetSkillId: bucket.skillId,
      targetSkillCode: bucket.skillCode,
      targetSkillTitle: bucket.skillTitle,
      unitTitle: bucket.unitTitle,
      dominantErrorType,
      recommendedInstructionsAr,
      targetMasteryScore: bucket.groupType === 'enrichment' ? 90 : 85,
      students: bucket.students.sort((a, b) => a.currentMasteryScore - b.currentMasteryScore),
    };
  });
}

// ============================================================
// 2. TABLE-OF-SPECIFICATIONS EXAM BLUEPRINT ENGINE
// ============================================================

export type CognitiveBucket = 'recall_comprehension' | 'application' | 'analysis';

export interface CognitiveDistributionInput {
  recallComprehensionPct: number;
  applicationPct: number;
  analysisPct: number;
}

export interface ExamQuestionCandidate {
  id: number;
  unitCode: string;
  unitTitle: string;
  subjectCode: string;
  skillId: number;
  skillTitle: string;
  microSkillTag: string | null;
  cognitiveLevel: string;
  difficultyLevel: number;
  questionType: string;
  questionText: string;
}

export interface BlueprintUnitRow {
  unitCode: string;
  unitTitle: string;
  subjectCode: string;
  weightPct: number;
  recallCount: number;
  applicationCount: number;
  analysisCount: number;
  totalQuestions: number;
  totalMarks: number;
}

export interface AssembledExamBlueprint {
  selectedQuestionIds: number[];
  blueprintRows: BlueprintUnitRow[];
  summary: {
    totalQuestions: number;
    totalMarks: number;
    actualRecallCount: number;
    actualApplicationCount: number;
    actualAnalysisCount: number;
    requestedCount: number;
  };
}

export function mapCognitiveLevelToBucket(level: string): CognitiveBucket {
  if (level === 'recall' || level === 'comprehension') return 'recall_comprehension';
  if (level === 'application') return 'application';
  return 'analysis'; // analysis | synthesis | evaluation
}

export function validateCognitiveDistribution(dist: CognitiveDistributionInput): boolean {
  const sum = dist.recallComprehensionPct + dist.applicationPct + dist.analysisPct;
  return (
    dist.recallComprehensionPct >= 0 &&
    dist.applicationPct >= 0 &&
    dist.analysisPct >= 0 &&
    sum === 100
  );
}

export function assembleExamFromBlueprint(params: {
  selectedUnitCodes: string[];
  questionPool: ExamQuestionCandidate[];
  totalQuestions: number;
  marksPerQuestion?: number;
  cognitiveDistribution: CognitiveDistributionInput;
  seedOffset?: number;
}): AssembledExamBlueprint {
  const {
    selectedUnitCodes,
    questionPool,
    totalQuestions,
    marksPerQuestion = 1,
    cognitiveDistribution,
    seedOffset = 0,
  } = params;

  const uniqueUnits = Array.from(new Set(selectedUnitCodes));
  const filteredPool = questionPool.filter((q) => uniqueUnits.includes(q.unitCode));

  if (filteredPool.length === 0 || uniqueUnits.length === 0) {
    return {
      selectedQuestionIds: [],
      blueprintRows: [],
      summary: {
        totalQuestions: 0,
        totalMarks: 0,
        actualRecallCount: 0,
        actualApplicationCount: 0,
        actualAnalysisCount: 0,
        requestedCount: totalQuestions,
      },
    };
  }

  const effectiveTotal = Math.min(totalQuestions, filteredPool.length);

  // Target counts per cognitive bucket
  const targetRecall = Math.round((effectiveTotal * cognitiveDistribution.recallComprehensionPct) / 100);
  const targetApp = Math.round((effectiveTotal * cognitiveDistribution.applicationPct) / 100);
  const targetAnalysis = Math.max(0, effectiveTotal - targetRecall - targetApp);

  const bucketTargets: Record<CognitiveBucket, number> = {
    recall_comprehension: targetRecall,
    application: targetApp,
    analysis: targetAnalysis,
  };

  // Group pool by unit and sort deterministically (spread across skills & rotated by seedOffset)
  const poolByUnit = new Map<string, ExamQuestionCandidate[]>();
  for (const unitCode of uniqueUnits) {
    const unitQs = filteredPool
      .filter((q) => q.unitCode === unitCode)
      .sort((a, b) => a.skillId - b.skillId || a.difficultyLevel - b.difficultyLevel || a.id - b.id);
    if (unitQs.length > 0) {
      const shift = seedOffset % unitQs.length;
      const rotated = shift === 0 ? unitQs : [...unitQs.slice(shift), ...unitQs.slice(0, shift)];
      poolByUnit.set(unitCode, rotated);
    }
  }

  const activeUnitCodes = Array.from(poolByUnit.keys());
  const basePerUnit = Math.floor(effectiveTotal / activeUnitCodes.length);
  let remainder = effectiveTotal % activeUnitCodes.length;

  const unitQuota = new Map<string, number>();
  for (const code of activeUnitCodes) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    unitQuota.set(code, Math.min(basePerUnit + extra, poolByUnit.get(code)!.length));
  }

  // Redistribute any shortfall if one unit had fewer questions than its even share
  let allocated = Array.from(unitQuota.values()).reduce((acc, n) => acc + n, 0);
  while (allocated < effectiveTotal) {
    let progressed = false;
    for (const code of activeUnitCodes) {
      const cur = unitQuota.get(code) ?? 0;
      const cap = poolByUnit.get(code)!.length;
      if (cur < cap && allocated < effectiveTotal) {
        unitQuota.set(code, cur + 1);
        allocated += 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  const chosenIds = new Set<number>();
  const chosenQuestions: ExamQuestionCandidate[] = [];
  const bucketPicked: Record<CognitiveBucket, number> = {
    recall_comprehension: 0,
    application: 0,
    analysis: 0,
  };

  // Pass 1: Respect both unit quotas and cognitive bucket quotas, preferring distinct skills per unit
  for (const code of activeUnitCodes) {
    const quota = unitQuota.get(code) ?? 0;
    const candidates = poolByUnit.get(code) ?? [];
    const usedSkillsInUnit = new Set<number>();
    let pickedForUnit = 0;

    // Prefer buckets that still need questions, and skills not yet picked
    const pickFromCandidates = (requireNeedBucket: boolean, requireDistinctSkill: boolean) => {
      for (const cand of candidates) {
        if (pickedForUnit >= quota) break;
        if (chosenIds.has(cand.id)) continue;
        if (requireDistinctSkill && usedSkillsInUnit.has(cand.skillId)) continue;
        const b = mapCognitiveLevelToBucket(cand.cognitiveLevel);
        if (requireNeedBucket && bucketPicked[b] >= bucketTargets[b]) continue;

        chosenIds.add(cand.id);
        chosenQuestions.push(cand);
        usedSkillsInUnit.add(cand.skillId);
        bucketPicked[b] += 1;
        pickedForUnit += 1;
      }
    };

    pickFromCandidates(true, true);
    pickFromCandidates(true, false);
    pickFromCandidates(false, true);
    pickFromCandidates(false, false);
  }

  // Build Table of Specifications rows per unit
  const unitMetaByCode = new Map<string, { unitTitle: string; subjectCode: string }>();
  for (const q of filteredPool) {
    if (!unitMetaByCode.has(q.unitCode)) {
      unitMetaByCode.set(q.unitCode, { unitTitle: q.unitTitle, subjectCode: q.subjectCode });
    }
  }

  const finalTotal = chosenQuestions.length;
  const blueprintRows: BlueprintUnitRow[] = activeUnitCodes.map((code) => {
    const unitQs = chosenQuestions.filter((q) => q.unitCode === code);
    const meta = unitMetaByCode.get(code) ?? { unitTitle: code, subjectCode: 'GR' };
    const recallCount = unitQs.filter(
      (q) => mapCognitiveLevelToBucket(q.cognitiveLevel) === 'recall_comprehension'
    ).length;
    const applicationCount = unitQs.filter(
      (q) => mapCognitiveLevelToBucket(q.cognitiveLevel) === 'application'
    ).length;
    const analysisCount = unitQs.filter(
      (q) => mapCognitiveLevelToBucket(q.cognitiveLevel) === 'analysis'
    ).length;

    return {
      unitCode: code,
      unitTitle: meta.unitTitle,
      subjectCode: meta.subjectCode,
      weightPct: finalTotal > 0 ? Math.round((unitQs.length / finalTotal) * 100) : 0,
      recallCount,
      applicationCount,
      analysisCount,
      totalQuestions: unitQs.length,
      totalMarks: unitQs.length * marksPerQuestion,
    };
  });

  return {
    selectedQuestionIds: chosenQuestions.map((q) => q.id),
    blueprintRows,
    summary: {
      totalQuestions: finalTotal,
      totalMarks: finalTotal * marksPerQuestion,
      actualRecallCount: bucketPicked.recall_comprehension,
      actualApplicationCount: bucketPicked.application,
      actualAnalysisCount: bucketPicked.analysis,
      requestedCount: totalQuestions,
    },
  };
}

// ============================================================
// 3. FAIR 3-CATEGORY WEEKLY MASTERY CHALLENGE ENGINE
// ============================================================

export interface WeeklyStudentActivityInput {
  studentId: number;
  displayName: string; // First + Last name only (zero email/PII)
  gradeLevel: number;
  classroomName: string | null;
  // This week (last 7 days)
  thisWeekResponses: number;
  thisWeekCorrect: number;
  thisWeekVerifiedSkills: number;
  thisWeekLabSolved: number;
  thisWeekSpacedReviewsPassed: number;
  thisWeekActiveDays: number;
  // Previous week (days 8..14 ago) for fair growth calculation
  prevWeekAccuracyPct: number | null;
  prevWeekVerifiedSkills: number;
}

export interface WeeklyChallengeEntry {
  studentId: number;
  displayName: string;
  gradeLevel: number;
  classroomName: string | null;
  weeklyAccuracyPct: number;
  accuracyDeltaPct: number;
  thisWeekVerifiedSkills: number;
  thisWeekLabSolved: number;
  thisWeekSpacedReviewsPassed: number;
  thisWeekActiveDays: number;
  improvementScore: number;
  verifiedMasteryScore: number;
  retentionScore: number;
  totalPoints: number;
  badgeTitleAr: string;
}

export interface WeeklyChallengeResult {
  mostImproved: WeeklyChallengeEntry[];
  topVerifiedMastery: WeeklyChallengeEntry[];
  retentionChampions: WeeklyChallengeEntry[];
  allEntriesCount: number;
  myStanding: {
    entry: WeeklyChallengeEntry | null;
    improvementRank: number | null;
    masteryRank: number | null;
    retentionRank: number | null;
    nextStepHintAr: string;
    nextActionTarget: 'spaced_rep' | 'sentence_lab' | 'units';
  };
}

export function computeWeeklyChallengeRankings(params: {
  students: WeeklyStudentActivityInput[];
  currentStudentId: number | null;
  limitPerCategory?: number;
}): WeeklyChallengeResult {
  const { students, currentStudentId, limitPerCategory = 10 } = params;

  const entries: WeeklyChallengeEntry[] = students.map((st) => {
    const weeklyAccuracyPct =
      st.thisWeekResponses > 0
        ? Math.round((st.thisWeekCorrect / st.thisWeekResponses) * 100)
        : 0;

    // Positive growth compared to previous week (or baseline 50% if newly active this week)
    const baselinePrev =
      st.prevWeekAccuracyPct !== null ? st.prevWeekAccuracyPct : st.thisWeekResponses > 0 ? 50 : 0;
    const accuracyDeltaPct =
      st.thisWeekResponses > 0 ? Math.max(0, weeklyAccuracyPct - baselinePrev) : 0;

    const newlyClosedGapBonus =
      st.thisWeekVerifiedSkills > st.prevWeekVerifiedSkills
        ? (st.thisWeekVerifiedSkills - st.prevWeekVerifiedSkills) * 20
        : st.thisWeekVerifiedSkills * 10;

    const improvementScore = Math.round(
      accuracyDeltaPct * 2 + newlyClosedGapBonus + (st.thisWeekResponses > 0 ? Math.min(20, st.thisWeekResponses * 2) : 0)
    );

    const verifiedMasteryScore = Math.round(
      st.thisWeekVerifiedSkills * 30 +
        st.thisWeekLabSolved * 12 +
        (st.thisWeekResponses >= 3 ? Math.round(weeklyAccuracyPct * 0.3) : 0)
    );

    const retentionScore = Math.round(
      st.thisWeekSpacedReviewsPassed * 25 + Math.min(7, st.thisWeekActiveDays) * 10
    );

    const totalPoints = improvementScore + verifiedMasteryScore + retentionScore;

    let badgeTitleAr = 'بداية واعدة';
    if (improvementScore >= verifiedMasteryScore && improvementScore >= retentionScore && improvementScore >= 40) {
      badgeTitleAr = 'نجم التطوّر الأسبوعي';
    } else if (retentionScore >= verifiedMasteryScore && retentionScore >= 35) {
      badgeTitleAr = 'بطل تثبيت الذاكرة';
    } else if (verifiedMasteryScore >= 45) {
      badgeTitleAr = 'رائد الإتقان المتحقق';
    } else if (totalPoints > 0) {
      badgeTitleAr = 'متقدّم بثبات';
    }

    return {
      studentId: st.studentId,
      displayName: st.displayName,
      gradeLevel: st.gradeLevel,
      classroomName: st.classroomName,
      weeklyAccuracyPct,
      accuracyDeltaPct,
      thisWeekVerifiedSkills: st.thisWeekVerifiedSkills,
      thisWeekLabSolved: st.thisWeekLabSolved,
      thisWeekSpacedReviewsPassed: st.thisWeekSpacedReviewsPassed,
      thisWeekActiveDays: st.thisWeekActiveDays,
      improvementScore,
      verifiedMasteryScore,
      retentionScore,
      totalPoints,
      badgeTitleAr,
    };
  });

  const byImprovement = [...entries].sort(
    (a, b) =>
      b.improvementScore - a.improvementScore ||
      b.accuracyDeltaPct - a.accuracyDeltaPct ||
      b.totalPoints - a.totalPoints
  );
  const byMastery = [...entries].sort(
    (a, b) =>
      b.verifiedMasteryScore - a.verifiedMasteryScore ||
      b.thisWeekVerifiedSkills - a.thisWeekVerifiedSkills ||
      b.weeklyAccuracyPct - a.weeklyAccuracyPct
  );
  const byRetention = [...entries].sort(
    (a, b) =>
      b.retentionScore - a.retentionScore ||
      b.thisWeekSpacedReviewsPassed - a.thisWeekSpacedReviewsPassed ||
      b.thisWeekActiveDays - a.thisWeekActiveDays
  );

  const myEntry = currentStudentId
    ? entries.find((e) => e.studentId === currentStudentId) ?? null
    : null;

  const findRank = (list: WeeklyChallengeEntry[]) => {
    if (!currentStudentId) return null;
    const idx = list.findIndex((e) => e.studentId === currentStudentId);
    return idx >= 0 ? idx + 1 : null;
  };

  let nextStepHintAr =
    'ابدأ بحل تمرينين في مختبر الإعراب البصري أو إتمام مهارة مصغّرة لتسجيل أول نقاطك هذا الأسبوع.';
  let nextActionTarget: 'spaced_rep' | 'sentence_lab' | 'units' = 'units';

  if (myEntry) {
    if (myEntry.thisWeekSpacedReviewsPassed === 0) {
      nextStepHintAr =
        'أتمّ مراجعة واحدة من «التكرار المتباعد» لكسب ٢٥ نقطة فورية في مسار أبطال تثبيت الذاكرة.';
      nextActionTarget = 'spaced_rep';
    } else if (myEntry.thisWeekLabSolved < 2) {
      nextStepHintAr =
        'أكمل جملتين في «مختبر الإعراب البصري» لتعزيز رصيدك في مسار رواد الإتقان المتحقق (+٢٤ نقطة).';
      nextActionTarget = 'sentence_lab';
    } else {
      nextStepHintAr =
        'أنت في مسار تصاعدي رائع! اجتياز تحقق مستقل لمهارة مصغّرة جديدة سيقفز بترتيبك في مسار التطور والإتقان (+٥٠ نقطة).';
      nextActionTarget = 'units';
    }
  }

  return {
    mostImproved: byImprovement.slice(0, limitPerCategory),
    topVerifiedMastery: byMastery.slice(0, limitPerCategory),
    retentionChampions: byRetention.slice(0, limitPerCategory),
    allEntriesCount: entries.length,
    myStanding: {
      entry: myEntry,
      improvementRank: findRank(byImprovement),
      masteryRank: findRank(byMastery),
      retentionRank: findRank(byRetention),
      nextStepHintAr,
      nextActionTarget,
    },
  };
}

// ============================================================
// 4. PARENT 10-MINUTE WEEKLY DIGEST & HOME MICRO-PLAN ENGINE
// ============================================================

export interface ParentWeeklyDigestInput {
  studentName: string;
  gradeLevel: number;
  thisWeekAnswered: number;
  lastWeekAnswered: number;
  thisWeekAccuracyPct: number;
  lastWeekAccuracyPct: number;
  thisWeekVerifiedTitles: string[];
  thisWeekSpacedReviewsPassed: number;
  thisWeekLabSolved: number;
  activeDaysThisWeek: number;
  priorityGap: {
    skillTitle: string;
    unitTitle: string | null;
    subjectCode: string;
    masteryScore: number;
    dominantErrorType: string | null;
  } | null;
  upcomingDueReviewsCount: number;
}

export interface HomePlanStep {
  stepNumber: 1 | 2 | 3;
  durationMinutes: number;
  titleAr: string;
  activityAr: string;
  parentTipAr: string;
}

export interface ParentWeeklyDigestDto {
  weekRangeLabelAr: string;
  headlineAr: string;
  encouragementNoteAr: string;
  metrics: {
    thisWeekAnswered: number;
    answeredDelta: number;
    thisWeekAccuracyPct: number;
    accuracyDeltaPct: number;
    thisWeekVerifiedCount: number;
    thisWeekSpacedReviewsPassed: number;
    thisWeekLabSolved: number;
    activeDaysThisWeek: number;
    upcomingDueReviewsCount: number;
  };
  masteredThisWeekTitles: string[];
  focusAreaTitleAr: string;
  focusUnitTitleAr: string | null;
  tenMinutePlan: HomePlanStep[];
}

export function buildParentWeeklyDigest(
  input: ParentWeeklyDigestInput,
  now: Date = new Date()
): ParentWeeklyDigestDto {
  const weekStart = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) =>
    d.toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' });
  const weekRangeLabelAr = `${fmt(weekStart)} – ${fmt(now)}`;

  const answeredDelta = input.thisWeekAnswered - input.lastWeekAnswered;
  const accuracyDeltaPct =
    input.lastWeekAnswered > 0
      ? input.thisWeekAccuracyPct - input.lastWeekAccuracyPct
      : input.thisWeekAccuracyPct > 0
      ? input.thisWeekAccuracyPct
      : 0;

  let headlineAr = `أسبوع هادئ وبداية مهيّأة لبناء العادة اللغوية مع ${input.studentName}`;
  let encouragementNoteAr =
    'الالتزام بعشر دقائق منتظمة ثلاث مرات أسبوعيًا يصنع فرقًا ملموسًا في الطلاقة النحوية والإملائية دون أي ضغط.';

  if (input.thisWeekVerifiedTitles.length > 0) {
    headlineAr = `إنجاز رائع هذا الأسبوع: أتقن ${input.studentName} ${input.thisWeekVerifiedTitles.length} مهارات بتحقق مستقل`;
    encouragementNoteAr =
      'الاحتفاء بما أُتقن أولًا يعزّز ثقة الابن بنفسه ويجعله أكثر إقبالًا على معالجة المهارة التالية بهدوء.';
  } else if (input.thisWeekAnswered >= 5) {
    headlineAr = `مثابرة متميزة لـ ${input.studentName} هذا الأسبوع (${input.thisWeekAnswered} تمرينًا بدقة ${input.thisWeekAccuracyPct}٪)`;
    encouragementNoteAr =
      accuracyDeltaPct > 0
        ? `ارتفعت دقة الإجابات بمقدار +${accuracyDeltaPct}٪ مقارنة بالأسبوع الماضي — مؤشر ممتاز على رسوخ الفهم.`
        : 'التدريب المستمر يبني الملكة اللغوية تدريجيًا؛ استمروا بالتشجيع الهادئ ومراجعة الأمثلة اليومية.';
  }

  const gap = input.priorityGap;
  const focusAreaTitleAr = gap
    ? gap.skillTitle
    : 'تثبيت المهارات المكتسبة والتطبيق القرائي الحر';
  const focusUnitTitleAr = gap?.unitTitle ?? null;

  const tenMinutePlan = buildTailoredTenMinuteSteps(gap);

  return {
    weekRangeLabelAr,
    headlineAr,
    encouragementNoteAr,
    metrics: {
      thisWeekAnswered: input.thisWeekAnswered,
      answeredDelta,
      thisWeekAccuracyPct: input.thisWeekAccuracyPct,
      accuracyDeltaPct,
      thisWeekVerifiedCount: input.thisWeekVerifiedTitles.length,
      thisWeekSpacedReviewsPassed: input.thisWeekSpacedReviewsPassed,
      thisWeekLabSolved: input.thisWeekLabSolved,
      activeDaysThisWeek: input.activeDaysThisWeek,
      upcomingDueReviewsCount: input.upcomingDueReviewsCount,
    },
    masteredThisWeekTitles: input.thisWeekVerifiedTitles.slice(0, 5),
    focusAreaTitleAr,
    focusUnitTitleAr,
    tenMinutePlan,
  };
}

function buildTailoredTenMinuteSteps(
  gap: ParentWeeklyDigestInput['priorityGap']
): HomePlanStep[] {
  if (!gap) {
    return [
      {
        stepNumber: 1,
        durationMinutes: 3,
        titleAr: 'قراءة جهرية قصيرة لفقرة مشوّقة',
        activityAr:
          'اطلب من الابن قراءة ٥ أسطر من قصة أو مقال مناسب لعمره بصوت واضح مع مراعاة علامات الترقيم.',
        parentTipAr: 'أثنِ على وضوح القراءة وسلامة النطق قبل أي ملاحظة.',
      },
      {
        stepNumber: 2,
        durationMinutes: 4,
        titleAr: 'لعبة «صائد الجمل» في مختبر الإعراب',
        activityAr:
          'شارك الابن في حل جملتين داخل «مختبر الإعراب البصري» واسأله: لماذا اخترت هذه العلامة؟',
        parentTipAr: 'دعه يشرح لك القاعدة كأنه المعلم؛ الشرح يرسّخ الفهم ضعفَي الحفظ.',
      },
      {
        stepNumber: 3,
        durationMinutes: 3,
        titleAr: 'تثبيت سريع وتلخيص شفهى',
        activityAr:
          'اطلب منه جملة واحدة من تأليفه يستخدم فيها كلمة جديدة تعلّمها هذا الأسبوع.',
        parentTipAr: 'اختم الجلسة بمدح الجهد والاستمرارية لا الدرجة فقط.',
      },
    ];
  }

  if (gap.subjectCode === 'SP') {
    return [
      {
        stepNumber: 1,
        durationMinutes: 3,
        titleAr: `مراجعة سريعة لقاعدة «${gap.skillTitle}»`,
        activityAr:
          'اقرآ معًا القاعدة المختصرة داخل المنصة واستخرجا ٣ كلمات يومية تنطبق عليها القاعدة (مثل لافتة أو عنوان قصة).',
        parentTipAr: 'اربط الرسم الإملائي بالنطق الواضح والوقف الهادئ على آخر الكلمة.',
      },
      {
        stepNumber: 2,
        durationMinutes: 4,
        titleAr: 'إملاء منزلي مصغّر (٣ جمل فقط)',
        activityAr:
          `أملِ عليه ٣ جمل قصيرة تحتوي على كلمات مرتبطة بـ «${gap.skillTitle}»، ثم راجعاها سويًا بابتسامة.`,
        parentTipAr: 'عند أي خطأ، اطلب منه اكتشاف السبب بنفسه بدل تصحيح الكلمة فورًا.',
      },
      {
        stepNumber: 3,
        durationMinutes: 3,
        titleAr: 'تطبيق تفاعلي سريع في المنصة',
        activityAr:
          'يحل الابن تمرينًا واحدًا من مختبر الإملاء البصري أو مراجعة التكرار المتباعد لتأكيد ثبات الرسم الصحيح.',
        parentTipAr: 'تكفي ١٠ دقائق هادئة لتثبيت القاعدة دون ملل.',
      },
    ];
  }

  if (gap.subjectCode === 'RH') {
    return [
      {
        stepNumber: 1,
        durationMinutes: 3,
        titleAr: `تذوّق مثال حي لـ «${gap.skillTitle}»`,
        activityAr:
          'اقرآ معًا جملة أدبية أو بيتًا قصيرًا من أمثلة الوحدة واسأل الابن: ما الصورة الجميلة التي تخيّلتها هنا؟',
        parentTipAr: 'البلاغة ذوق وتخيّل قبل أن تكون حفظ مصطلحات.',
      },
      {
        stepNumber: 2,
        durationMinutes: 4,
        titleAr: 'تحويل جملة عادية إلى تعبير جميل',
        activityAr:
          'ابدآ بجملة عادية مثل «الكتاب مفيد» وحاولا معًا تحويلها إلى تعبير بلاغي مشوّق.',
        parentTipAr: 'شجّع أي محاولة إبداعية حتى لو كانت بسيطة.',
      },
      {
        stepNumber: 3,
        durationMinutes: 3,
        titleAr: 'تثبيت في مختبر البلاغة التفاعلي',
        activityAr:
          'يختار الابن تمرينًا واحدًا في مختبر البلاغة ويقرأ سبب جمال التعبير بصوت عالٍ.',
        parentTipAr: 'اربط بين التذوق الجمالي وفهم المعنى.',
      },
    ];
  }

  // Grammar (GR) & Morphology (MO) default tailored plan
  const errorHint =
    gap.dominantErrorType && ERROR_TYPE_LABELS[gap.dominantErrorType as ErrorType]
      ? `مع تركيز لطيف على جانب: ${ERROR_TYPE_LABELS[gap.dominantErrorType as ErrorType]}.`
      : 'مع التركيز على فهم المعنى قبل العلامة.';

  return [
    {
      stepNumber: 1,
      durationMinutes: 3,
      titleAr: `حوار قصير حول «${gap.skillTitle}»`,
      activityAr:
        `اطلب من الابن أن يشرح لك ببساطة فكرة «${gap.skillTitle}» بمثال واحد من حياته اليومية، ${errorHint}`,
      parentTipAr: 'تقمّص دور المستمع الفضولي؛ شرح الطالب للقاعدة يكشف الفهم الحقيقي.',
    },
    {
      stepNumber: 2,
      durationMinutes: 4,
      titleAr: 'تفكيك جملتين في مختبر الإعراب البصري',
      activityAr:
        'افتحا معًا تمرينين في «مختبر الإعراب البصري» المرتبط بنفس الوحدة، ودعه يلوّن الكلمات ويبرّر اختيار العلامة.',
      parentTipAr: 'اسأله «كيف عرفت؟» بدل «هل أنت متأكد؟» لتقوية التفكير النحوي.',
    },
    {
      stepNumber: 3,
      durationMinutes: 3,
      titleAr: 'تأليف جملة واحدة وتشجيع ختامي',
      activityAr:
        `اطلب منه تأليف جملة صحيحة واحدة تطبق «${gap.skillTitle}» ونطق حركة آخر الكلمة بوضوح.`,
      parentTipAr: 'سجّل تقدّمه بالثناء على التزامه اليومي الهادئ.',
    },
  ];
}
