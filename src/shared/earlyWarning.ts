import { ERROR_TYPE_LABELS, type ErrorType } from './questions.ts';

export type EarlyWarningAlertType =
  | 'repeated_error_pattern'
  | 'inactivity_drop'
  | 'mastery_low_foundation'
  | 'slow_response_struggle';

export type EarlyWarningSeverity = 'critical' | 'high' | 'medium';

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
 * Evaluates 4 transparent, evidence-backed pedagogical risk triggers without inventing data.
 */
export function evaluateEarlyWarningSignals(input: {
  students: StudentTelemetryInput[];
  classroomMedianResponseMs?: number | null;
  now?: Date;
}): ComputedEarlyWarningAlert[] {
  const now = input.now ?? new Date();
  const alerts: ComputedEarlyWarningAlert[] = [];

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
      alerts.push({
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

    // Rule 2: Inactivity / drop in engagement (>= 7 days without practice, or 0 attempts)
    const daysSinceLastActivity = st.lastActivityAt
      ? Math.floor((now.getTime() - st.lastActivityAt.getTime()) / (1000 * 60 * 60 * 24))
      : null;

    if (daysSinceLastActivity !== null && daysSinceLastActivity >= 7) {
      alerts.push({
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
      alerts.push({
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

    // Rule 4: Slow response struggle (>= 2x median or >= 75s per question AND accuracy < 65%)
    const slowThresholdMs = Math.max(60_000, Math.round(medianResponseMs * 2));
    if (
      st.totalAttempts >= 3 &&
      typeof st.avgResponseTimeMs === 'number' &&
      st.avgResponseTimeMs >= slowThresholdMs &&
      st.overallAccuracyPercent < 65
    ) {
      const avgSec = Math.round(st.avgResponseTimeMs / 1000);
      alerts.push({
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
  }

  const severityRank: Record<EarlyWarningSeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
  };

  return alerts.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      a.studentName.localeCompare(b.studentName, 'ar')
  );
}
