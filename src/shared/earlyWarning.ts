import { ERROR_TYPE_LABELS, type ErrorType } from './questions.ts';

export type EarlyWarningAlertType =
  | 'repeated_error_pattern'
  | 'inactivity_drop'
  | 'mastery_low_foundation'
  | 'slow_response_struggle'
  | 'low_oral_fluency'
  | 'writing_rubric_deficit'
  | 'audio_dictation_deficit';

export type EarlyWarningSeverity = 'critical' | 'high' | 'medium';

export interface StudentOralFluencySignal {
  latestWcpm: number;
  benchmarkWcpm: number;
  accuracyPct: number;
  benchmarkStatus: string; // 'above_benchmark' | 'on_benchmark' | 'needs_support'
  attemptsCount: number;
  passageTitleAr: string;
  recommendedSkillId?: number | null;
  recommendedSkillTitle?: string | null;
}

export interface StudentWritingDeficitSignal {
  latestSubmissionId: number;
  promptTitleAr: string;
  effectiveScore: number;
  status: string;
  weakestCriterionKey: string | null;
  weakestCriterionLabelAr: string | null;
  weakestCriterionScore: number | null;
  weakestCriterionMax: number;
  needsRevisionCount: number;
  recommendedSkillId?: number | null;
  recommendedSkillTitle?: string | null;
}

export interface StudentDictationDeficitSignal {
  attemptsCount: number;
  averageAccuracyPct: number;
  latestAccuracyPct: number;
  dominantErrorCategory: string | null;
  dominantErrorLabelAr: string | null;
  dominantErrorCount: number;
  recommendedSkillId?: number | null;
  recommendedSkillTitle?: string | null;
}

export interface StudentTelemetryInput {
  studentProfileId: number;
  studentUserId: number;
  studentName: string;
  classroomId: number;
  classroomName: string;
  gradeLevel: number;
  averageMasteryScore: number;
  foundationNeededCount: number;
  lowestMasterySkillId: number | null;
  lowestMasterySkillTitle: string | null;
  totalAttempts: number;
  overallAccuracyPercent: number;
  lastActivityAt: Date | null;
  avgResponseTimeMs: number | null;
  repeatedErrors: Array<{
    errorType: string;
    occurrences: number;
    topSkillId: number | null;
    topSkillTitle: string | null;
  }>;
  oralFluency?: StudentOralFluencySignal | null;
  writingDeficit?: StudentWritingDeficitSignal | null;
  dictationDeficit?: StudentDictationDeficitSignal | null;
}

export interface ComputedEarlyWarningAlert {
  alertKey: string;
  studentProfileId: number;
  studentUserId: number;
  studentName: string;
  classroomId: number;
  classroomName: string;
  alertType: EarlyWarningAlertType;
  severity: EarlyWarningSeverity;
  titleAr: string;
  evidenceSummaryAr: string;
  recommendedActionAr: string;
  recommendedSkillId: number | null;
  recommendedSkillTitle: string | null;
  metrics: Record<string, number | string>;
}

export const ALERT_TYPE_LABELS: Record<EarlyWarningAlertType, string> = {
  repeated_error_pattern: 'تكرار نمط خطأ لغوي',
  inactivity_drop: 'تراجع المواظبة والانقطاع',
  mastery_low_foundation: 'تعثر تأسيسي في الإتقان',
  slow_response_struggle: 'بطء حاد في الاستجابة مع تعثر',
  low_oral_fluency: 'انخفاض الطلاقة القرائية (WCPM)',
  writing_rubric_deficit: 'تعثر في معايير الكتابة والتعبير',
  audio_dictation_deficit: 'أخطاء متكررة في الإملاء الصوتي',
};

export const ALERT_SEVERITY_LABELS: Record<
  EarlyWarningSeverity,
  { labelAr: string; toneClass: string }
> = {
  critical: { labelAr: 'حرج — تدخل فوري', toneClass: 'text-[#BE123C]' },
  high: { labelAr: 'أولوية عالية', toneClass: 'text-[#B45309]' },
  medium: { labelAr: 'يحتاج متابعة', toneClass: 'text-[#0369A1]' },
};

function getErrorTypeLabelAr(rawType: string): string {
  const known = ERROR_TYPE_LABELS[rawType as ErrorType];
  return known ?? rawType;
}

/**
 * Pure deterministic Early Warning Radar engine for Arabic teachers & supervisors.
 * Evaluates 7 transparent, evidence-backed pedagogical risk triggers without inventing data:
 * 1) repeated_error_pattern, 2) inactivity_drop, 3) mastery_low_foundation, 4) slow_response_struggle,
 * 5) low_oral_fluency (WCPM), 6) writing_rubric_deficit, 7) audio_dictation_deficit.
 * Uses deterministic per-(student, cause) alert keys to prevent duplicate open alerts.
 */
export function evaluateEarlyWarningSignals(input: {
  students: StudentTelemetryInput[];
  classroomMedianResponseMs?: number | null;
  now?: Date;
}): ComputedEarlyWarningAlert[] {
  const now = input.now ?? new Date();
  const alertsByKey = new Map<string, ComputedEarlyWarningAlert>();

  const pushUnique = (alert: ComputedEarlyWarningAlert) => {
    if (!alertsByKey.has(alert.alertKey)) {
      alertsByKey.set(alert.alertKey, alert);
    }
  };

  // Compute reference response time median from active students if not supplied
  const validTimes = input.students
    .map((s) => s.avgResponseTimeMs)
    .filter((v): v is number => typeof v === 'number' && v > 0)
    .sort((a, b) => a - b);

  const medianResponseMs =
    input.classroomMedianResponseMs ??
    (validTimes.length > 0 ? validTimes[Math.floor(validTimes.length / 2)] : 28_000);

  for (const st of input.students) {
    // Rule 1: Same Arabic error pattern repeated >= 3 times
    const topRepeated = st.repeatedErrors
      .filter((e) => e.occurrences >= 3)
      .sort((a, b) => b.occurrences - a.occurrences)[0];

    if (topRepeated) {
      const errorLabel = getErrorTypeLabelAr(topRepeated.errorType);
      pushUnique({
        alertKey: `student:${st.studentProfileId}:repeated_error:${topRepeated.errorType}`,
        studentProfileId: st.studentProfileId,
        studentUserId: st.studentUserId,
        studentName: st.studentName,
        classroomId: st.classroomId,
        classroomName: st.classroomName,
        alertType: 'repeated_error_pattern',
        severity: topRepeated.occurrences >= 5 ? 'critical' : 'high',
        titleAr: `تكرار خطأ «${errorLabel}» (${topRepeated.occurrences} مرات)`,
        evidenceSummaryAr: `تكرّر نفس نمط الخطأ العربي لدى ${st.studentName} في ${topRepeated.occurrences} محاولات حديثة${
          topRepeated.topSkillTitle ? ` ضمن مهارة «${topRepeated.topSkillTitle}»` : ''
        }.`,
        recommendedActionAr: 'إسناد جلسة علاجية مركّزة على القاعدة المسبّبة للخطأ المتكرر.',
        recommendedSkillId: topRepeated.topSkillId ?? st.lowestMasterySkillId,
        recommendedSkillTitle: topRepeated.topSkillTitle ?? st.lowestMasterySkillTitle,
        metrics: {
          errorType: topRepeated.errorType,
          occurrences: topRepeated.occurrences,
        },
      });
    }

    // Rule 2: Inactivity / drop in engagement (>= 7 days without practice)
    const daysSinceLastActivity = st.lastActivityAt
      ? Math.floor((now.getTime() - st.lastActivityAt.getTime()) / (1000 * 60 * 60 * 24))
      : null;

    if (daysSinceLastActivity !== null && daysSinceLastActivity >= 7) {
      pushUnique({
        alertKey: `student:${st.studentProfileId}:inactivity`,
        studentProfileId: st.studentProfileId,
        studentUserId: st.studentUserId,
        studentName: st.studentName,
        classroomId: st.classroomId,
        classroomName: st.classroomName,
        alertType: 'inactivity_drop',
        severity: daysSinceLastActivity >= 14 ? 'critical' : 'high',
        titleAr: `انقطاع عن التدريب منذ ${daysSinceLastActivity} يومًا`,
        evidenceSummaryAr: `لم يسجّل ${st.studentName} أي نشاط تدريبي في اللغة العربية منذ ${daysSinceLastActivity} يومًا، مما يهدد تثبيت المهارات المكتسبة.`,
        recommendedActionAr: 'إرسال تذكير تحفيزي وإسناد واجب قصير (٥ دقائق) لاستعادة المواظبة.',
        recommendedSkillId: st.lowestMasterySkillId,
        recommendedSkillTitle: st.lowestMasterySkillTitle,
        metrics: {
          daysInactive: daysSinceLastActivity,
          totalAttempts: st.totalAttempts,
        },
      });
    }

    // Rule 3: Low foundational mastery (< 55% average across >= 3 attempts OR >= 2 foundation_needed skills)
    if (
      (st.totalAttempts >= 3 && st.averageMasteryScore < 55) ||
      st.foundationNeededCount >= 2
    ) {
      pushUnique({
        alertKey: `student:${st.studentProfileId}:low_foundation`,
        studentProfileId: st.studentProfileId,
        studentUserId: st.studentUserId,
        studentName: st.studentName,
        classroomId: st.classroomId,
        classroomName: st.classroomName,
        alertType: 'mastery_low_foundation',
        severity: 'critical',
        titleAr: `تعثّر تأسيسي في الإتقان (${Math.round(st.averageMasteryScore)}%)`,
        evidenceSummaryAr: `متوسط إتقان ${st.studentName} بلغ ${Math.round(
          st.averageMasteryScore
        )}% مع وجود ${st.foundationNeededCount} مهارة في مستوى «تحتاج تأسيسًا».`,
        recommendedActionAr:
          'توجيه الطالب لخوض التشخيص التكيفي الجذري وإسناد خطة علاجية للمتطلب السابق.',
        recommendedSkillId: st.lowestMasterySkillId,
        recommendedSkillTitle: st.lowestMasterySkillTitle,
        metrics: {
          averageMasteryScore: Math.round(st.averageMasteryScore),
          foundationNeededCount: st.foundationNeededCount,
        },
      });
    }

    // Rule 4: Slow response struggle (>= 2x median or >= 60s per question AND accuracy < 65%)
    const slowThresholdMs = Math.max(60_000, Math.round(medianResponseMs * 2));
    if (
      st.totalAttempts >= 3 &&
      typeof st.avgResponseTimeMs === 'number' &&
      st.avgResponseTimeMs >= slowThresholdMs &&
      st.overallAccuracyPercent < 65
    ) {
      const avgSec = Math.round(st.avgResponseTimeMs / 1000);
      pushUnique({
        alertKey: `student:${st.studentProfileId}:slow_response`,
        studentProfileId: st.studentProfileId,
        studentUserId: st.studentUserId,
        studentName: st.studentName,
        classroomId: st.classroomId,
        classroomName: st.classroomName,
        alertType: 'slow_response_struggle',
        severity: 'medium',
        titleAr: `بطء استجابة ملحوظ (${avgSec} ثانية/سؤال) مع دقة ${st.overallAccuracyPercent}%`,
        evidenceSummaryAr: `يستغرق ${st.studentName} متوسط ${avgSec} ثانية للإجابة عن السؤال الواحد مع دقة ${st.overallAccuracyPercent}%، مما يشير إلى صعوبة في القراءة أو فهم المطلوب.`,
        recommendedActionAr:
          'استخدام قارئ الفهم القرائي بالتشكيل الكامل وتخفيف طول الجلسة التدريبية.',
        recommendedSkillId: st.lowestMasterySkillId,
        recommendedSkillTitle: st.lowestMasterySkillTitle,
        metrics: {
          avgResponseSeconds: avgSec,
          overallAccuracyPercent: st.overallAccuracyPercent,
        },
      });
    }

    // Rule 5: Low Oral Reading Fluency (WCPM below 85% of stage norm, accuracy < 80%, or needs_support)
    const orf = st.oralFluency;
    if (
      orf &&
      (orf.benchmarkStatus === 'needs_support' ||
        orf.latestWcpm < Math.round(orf.benchmarkWcpm * 0.85) ||
        orf.accuracyPct < 80)
    ) {
      const isCritical =
        orf.latestWcpm < Math.round(orf.benchmarkWcpm * 0.65) || orf.accuracyPct < 70;
      pushUnique({
        alertKey: `student:${st.studentProfileId}:low_oral_fluency`,
        studentProfileId: st.studentProfileId,
        studentUserId: st.studentUserId,
        studentName: st.studentName,
        classroomId: st.classroomId,
        classroomName: st.classroomName,
        alertType: 'low_oral_fluency',
        severity: isCritical ? 'critical' : 'high',
        titleAr: `انخفاض الطلاقة القرائية (${orf.latestWcpm} WCPM مقابل ${orf.benchmarkWcpm})`,
        evidenceSummaryAr: `سجّل ${st.studentName} سرعة ${orf.latestWcpm} كلمة صحيحة/دقيقة بدقة ${orf.accuracyPct}% في نص «${orf.passageTitleAr}»، دون العتبة المرحلية التأسيسية (${orf.benchmarkWcpm} كلمة/دقيقة).`,
        recommendedActionAr:
          'تخصيص قراءة جهرية مكررة لفقرة مضبوطة بالشكل (٥ دقائق يوميًا) ومتابعة الأنشطة المنزلية مع ولي الأمر.',
        recommendedSkillId: orf.recommendedSkillId ?? st.lowestMasterySkillId,
        recommendedSkillTitle: orf.recommendedSkillTitle ?? st.lowestMasterySkillTitle,
        metrics: {
          latestWcpm: orf.latestWcpm,
          benchmarkWcpm: orf.benchmarkWcpm,
          accuracyPct: orf.accuracyPct,
          attemptsCount: orf.attemptsCount,
        },
      });
    }

    // Rule 6: Writing Rubric Deficit (low rubric score < 65, criterion <= 10/20, or needs_revision)
    const wr = st.writingDeficit;
    if (
      wr &&
      (wr.effectiveScore < 65 ||
        wr.status === 'needs_revision' ||
        wr.needsRevisionCount >= 2 ||
        (wr.weakestCriterionScore !== null && wr.weakestCriterionScore <= 10))
    ) {
      const isCritical = wr.effectiveScore < 50 || wr.needsRevisionCount >= 2;
      const weakLabel = wr.weakestCriterionLabelAr ?? 'معايير البناء واللغة';
      pushUnique({
        alertKey: `student:${st.studentProfileId}:writing_rubric_deficit`,
        studentProfileId: st.studentProfileId,
        studentUserId: st.studentUserId,
        studentName: st.studentName,
        classroomId: st.classroomId,
        classroomName: st.classroomName,
        alertType: 'writing_rubric_deficit',
        severity: isCritical ? 'critical' : 'high',
        titleAr: `تعثّر في معايير الكتابة (${wr.effectiveScore}/100 · أضعف معيار: ${weakLabel})`,
        evidenceSummaryAr: `حصل ${st.studentName} على ${wr.effectiveScore}/100 في موضوع «${wr.promptTitleAr}»${
          wr.weakestCriterionScore !== null
            ? ` مع تراجع معيار «${weakLabel}» إلى ${wr.weakestCriterionScore}/${wr.weakestCriterionMax}`
            : ''
        }${wr.needsRevisionCount > 0 ? ` (${wr.needsRevisionCount} مسودات بانتظار التحسين)` : ''}.`,
        recommendedActionAr: `توجيه الطالب لمراجعة معيار «${weakLabel}» وإعادة تحرير المسودة بمساعدة القوالب المنظمة في ورشة الكتابة.`,
        recommendedSkillId: wr.recommendedSkillId ?? st.lowestMasterySkillId,
        recommendedSkillTitle: wr.recommendedSkillTitle ?? st.lowestMasterySkillTitle,
        metrics: {
          effectiveScore: wr.effectiveScore,
          weakestCriterion: weakLabel,
          weakestCriterionScore: wr.weakestCriterionScore ?? 0,
          needsRevisionCount: wr.needsRevisionCount,
        },
      });
    }

    // Rule 7: Audio Dictation Deficit (latest < 70%, avg < 75% across >=2 attempts, or >=3 recurring orthographic errors)
    const dict = st.dictationDeficit;
    if (
      dict &&
      (dict.latestAccuracyPct < 70 ||
        (dict.attemptsCount >= 2 && dict.averageAccuracyPct < 75) ||
        dict.dominantErrorCount >= 3)
    ) {
      const isCritical = dict.latestAccuracyPct < 55 || dict.dominantErrorCount >= 4;
      const errLabel = dict.dominantErrorLabelAr ?? 'الرسم الإملائي';
      pushUnique({
        alertKey: `student:${st.studentProfileId}:audio_dictation_deficit`,
        studentProfileId: st.studentProfileId,
        studentUserId: st.studentUserId,
        studentName: st.studentName,
        classroomId: st.classroomId,
        classroomName: st.classroomName,
        alertType: 'audio_dictation_deficit',
        severity: isCritical ? 'critical' : 'high',
        titleAr: `تعثّر في الإملاء الصوتي (دقة ${dict.latestAccuracyPct}% · ${errLabel})`,
        evidenceSummaryAr: `بلغت دقة الإملاء الصوتي لدى ${st.studentName} ${dict.latestAccuracyPct}% (بمتوسط ${dict.averageAccuracyPct}% عبر ${dict.attemptsCount} محاولات)${
          dict.dominantErrorCount > 0
            ? ` مع تكرار أخطاء «${errLabel}» (${dict.dominantErrorCount} مرات)`
            : ''
        }.`,
        recommendedActionAr: `إسناد تدريب إملائي علاجي مركّز على «${errLabel}» ثم إعادة تمرين الإملاء الصوتي.`,
        recommendedSkillId: dict.recommendedSkillId ?? st.lowestMasterySkillId,
        recommendedSkillTitle: dict.recommendedSkillTitle ?? st.lowestMasterySkillTitle,
        metrics: {
          latestAccuracyPct: dict.latestAccuracyPct,
          averageAccuracyPct: dict.averageAccuracyPct,
          attemptsCount: dict.attemptsCount,
          dominantErrorCount: dict.dominantErrorCount,
        },
      });
    }
  }

  const severityRank: Record<EarlyWarningSeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
  };

  return Array.from(alertsByKey.values()).sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      a.studentName.localeCompare(b.studentName, 'ar')
  );
}
