import type { UserRole } from './rbac.ts';
import type { ErrorType, GradeBand } from './questions.ts';
import type {
  ExecutiveDomainMetricDto,
  ExecutiveRemediationImpactDto,
  ExecutiveReportDto,
} from './types.ts';

export type GradeBandFilter = 'all' | GradeBand;

/**
 * Strict Guardian-Student isolation invariant:
 * - `parent` may ONLY view students explicitly linked via `students.guardian_user_id === actorUserId`.
 * - `platform_super_admin` may preview the Parent Portal inside the active organization.
 * - All other roles (teacher, student, organization_admin, academic_supervisor) are denied access
 *   to the Parent Portal endpoint (they have their own scoped workspaces).
 */
export function canViewParentChild(params: {
  actorRole: UserRole;
  actorUserId: number;
  studentGuardianUserId: number | null;
}): boolean {
  if (params.actorRole === 'platform_super_admin') {
    return true;
  }
  if (params.actorRole === 'parent') {
    return (
      params.studentGuardianUserId !== null &&
      params.studentGuardianUserId === params.actorUserId
    );
  }
  return false;
}

export function matchesGradeBand(gradeLevel: number, gradeBand: GradeBandFilter): boolean {
  if (gradeBand === 'all') return true;
  switch (gradeBand) {
    case '1-3':
      return gradeLevel >= 1 && gradeLevel <= 3;
    case '4-6':
      return gradeLevel >= 4 && gradeLevel <= 6;
    case '7-9':
      return gradeLevel >= 7 && gradeLevel <= 9;
    case '10-12':
      return gradeLevel >= 10 && gradeLevel <= 12;
    default:
      return true;
  }
}

export interface HomeSupportTipInput {
  studentName: string;
  verifiedCount: number;
  foundationSkills: Array<{
    title: string;
    subjectNameAr: string;
    prerequisiteTitle?: string | null;
  }>;
  activeRemediationErrors: string[];
  pendingAssignmentsCount: number;
  overdueAssignmentsCount: number;
  totalAttempts: number;
}

const ERROR_HOME_GUIDANCE: Record<ErrorType, string> = {
  concept_misunderstanding:
    'راجعوا المفهوم الأساسي بمثال يومي بسيط قبل البدء بالتمارين؛ الفهم الهادئ يرسّخ المهارة سريعًا.',
  rule_application:
    'شجّعوا الابن على قراءة القاعدة بصوت مسموع وتطبيقها على جملتين قصيرتين قبل حل الواجب.',
  discrimination_error:
    'المقارنة السريعة بين مثالين متشابهين (مثل التاء المربوطة والمفتوحة أو المفرد والمثنى) تصنع فرقًا واضحًا.',
  inference_error:
    'اسألوا الابن أثناء القراءة: «ماذا نفهم من هذه الجملة؟» لتعزيز الاستنتاج والتفكير الهادئ.',
  prompt_reading_error:
    'ذكّروا الابن بقراءة المطلوب في السؤال مرتين بتمهّل قبل اختيار الإجابة.',
  orthographic_linguistic_error:
    'إملاء ثلاث كلمات يوميًا من النص المقروء يعزز الثقة الإملائية ويحوّل التدريب إلى عادة ممتعة.',
  prerequisite_gap:
    'البدء بجلسة قصيرة على المهارة التأسيسية السابقة يفتح الطريق لإتقان المهارة الحالية بسلاسة.',
};

/**
 * Generates constructive, reassuring, non-punitive Arabic home guidance for parents.
 * Never uses negative or punitive phrasing.
 */
export function computeParentHomeSupportTips(input: HomeSupportTipInput): string[] {
  const tips: string[] = [];

  if (input.verifiedCount > 0) {
    tips.push(
      `احتفوا بإنجاز ${input.studentName}: حقّق إتقانًا مستقلًا متحققًا في ${input.verifiedCount} مهارة لغوية، والتشجيع الإيجابي يرفع ثقته في التحديات القادمة.`
    );
  } else if (input.totalAttempts === 0) {
    tips.push(
      `خصصوا ١٠ دقائق هادئة للبدء بأول جلسة تدريبية مع ${input.studentName}؛ البداية القصيرة والمنتظمة تبني عادة تعلّم مستمرة.`
    );
  }

  if (input.foundationSkills.length > 0) {
    const first = input.foundationSkills[0];
    if (first.prerequisiteTitle) {
      tips.push(
        `في مجال ${first.subjectNameAr}، التركيز أولًا على المهارة التأسيسية «${first.prerequisiteTitle}» سيسهّل إتقان «${first.title}» بخطوات واثقة.`
      );
    } else {
      tips.push(
        `تحتاج مهارة «${first.title}» (${first.subjectNameAr}) إلى جلسة دعم هادئة ومراجعة أمثلتها خطوة بخطوة في المنزل.`
      );
    }
  }

  const seenErrors = new Set<string>();
  for (const err of input.activeRemediationErrors) {
    if (seenErrors.has(err)) continue;
    seenErrors.add(err);
    const guide = ERROR_HOME_GUIDANCE[err as ErrorType];
    if (guide) {
      tips.push(guide);
      if (tips.length >= 4) break;
    }
  }

  if (input.overdueAssignmentsCount > 0) {
    tips.push(
      `يوجد ${input.overdueAssignmentsCount} واجب مهاري ينتظر الإكمال؛ تقسيمه على جلستين قصيرتين يساعد على إنجازه دون ضغط.`
    );
  } else if (input.pendingAssignmentsCount > 0) {
    tips.push(
      `متابعة إنجاز الواجبات المهارية الحالية (${input.pendingAssignmentsCount}) في وقتها يدعم استمرارية التقدم داخل الفصل.`
    );
  }

  if (tips.length === 0) {
    tips.push(
      `استمروا في تخصيص ١٠–١٥ دقيقة قراءة وتدريبًا لطيفًا أسبوعيًا للحفاظ على ثبات المهارات العربية لدى ${input.studentName}.`
    );
  }

  return tips.slice(0, 4);
}

export interface RemediationEffectivenessInput {
  status: string;
  preScore: number | null;
  postScore: number | null;
  currentMasteryScore: number;
}

export function computeRemediationEffectiveness(
  plans: RemediationEffectivenessInput[]
): ExecutiveRemediationImpactDto {
  const totalPlans = plans.length;
  let activePlans = 0;
  let completedPlans = 0;
  let dismissedPlans = 0;
  let improvedPlansCount = 0;

  const preScores: number[] = [];
  const postScores: number[] = [];
  const deltas: number[] = [];

  for (const plan of plans) {
    if (plan.status === 'active' || plan.status === 'in_progress') {
      activePlans += 1;
    } else if (plan.status === 'completed') {
      completedPlans += 1;
    } else if (plan.status === 'dismissed') {
      dismissedPlans += 1;
    }

    const pre = plan.preScore;
    const effectivePost = plan.postScore !== null ? plan.postScore : plan.currentMasteryScore;

    if (pre !== null) {
      preScores.push(pre);
      postScores.push(effectivePost);
      const delta = effectivePost - pre;
      deltas.push(delta);
      if (delta >= 5) {
        improvedPlansCount += 1;
      }
    }
  }

  const avg = (arr: number[]) =>
    arr.length === 0 ? 0 : Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10;

  const actionableTotal = totalPlans - dismissedPlans;
  const completionRate =
    actionableTotal > 0 ? Math.round((completedPlans / actionableTotal) * 100) : 0;

  return {
    totalPlans,
    activePlans,
    completedPlans,
    dismissedPlans,
    completionRate,
    averagePreScore: avg(preScores),
    averagePostScore: avg(postScores),
    averageMasteryGain: avg(deltas),
    improvedPlansCount,
  };
}

export interface DomainSubjectRef {
  id: number;
  code: string;
  nameAr: string;
  publishedSkillsCount: number;
}

export interface DomainMasteryRecordInput {
  subjectId: number;
  studentId: number;
  masteryScore: number;
  verificationStatus: string;
}

export function computeDomainReportSummaries(
  domainSubjects: DomainSubjectRef[],
  masteryRows: DomainMasteryRecordInput[]
): ExecutiveDomainMetricDto[] {
  const grouped = new Map<
    number,
    {
      students: Set<number>;
      scores: number[];
      verifiedCount: number;
      candidateCount: number;
      inProgressCount: number;
      foundationNeededCount: number;
    }
  >();

  for (const row of masteryRows) {
    let bucket = grouped.get(row.subjectId);
    if (!bucket) {
      bucket = {
        students: new Set<number>(),
        scores: [],
        verifiedCount: 0,
        candidateCount: 0,
        inProgressCount: 0,
        foundationNeededCount: 0,
      };
      grouped.set(row.subjectId, bucket);
    }

    bucket.students.add(row.studentId);
    bucket.scores.push(row.masteryScore);

    if (row.verificationStatus === 'verified') {
      bucket.verifiedCount += 1;
    } else if (row.verificationStatus === 'candidate') {
      bucket.candidateCount += 1;
    } else if (row.verificationStatus === 'foundation_needed') {
      bucket.foundationNeededCount += 1;
    } else if (row.verificationStatus === 'in_progress') {
      bucket.inProgressCount += 1;
    }
  }

  return domainSubjects.map((subj) => {
    const bucket = grouped.get(subj.id);
    const recordsCount = bucket?.scores.length ?? 0;
    const avgMastery =
      recordsCount > 0 && bucket
        ? Math.round(bucket.scores.reduce((s, v) => s + v, 0) / recordsCount)
        : 0;

    return {
      subjectId: subj.id,
      subjectCode: subj.code,
      subjectNameAr: subj.nameAr,
      publishedSkillsCount: subj.publishedSkillsCount,
      practicedStudentsCount: bucket?.students.size ?? 0,
      masteryRecordsCount: recordsCount,
      verifiedCount: bucket?.verifiedCount ?? 0,
      candidateCount: bucket?.candidateCount ?? 0,
      inProgressCount: bucket?.inProgressCount ?? 0,
      foundationNeededCount: bucket?.foundationNeededCount ?? 0,
      averageMasteryScore: avgMastery,
    };
  });
}

/**
 * Neutralizes CSV formula injection (Excel/Sheets cells beginning with =, +, -, @, tab, CR)
 * and properly escapes quotes and commas according to RFC 4180.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsFormulaNeutralization = /^[=+\-@\t\r]/.test(raw);
  const safe = needsFormulaNeutralization ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatExecutiveReportCsv(report: ExecutiveReportDto): string {
  const lines: string[] = [];

  lines.push(
    [
      'تقرير الإشراف الأكاديمي وإدارة المدرسة',
      report.organizationName,
      `المرحلة: ${report.gradeBand}`,
      `تاريخ التوليد: ${report.generatedAt.slice(0, 10)}`,
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );
  lines.push('');

  // Section 1: Domains
  lines.push('=== أداء المجالات اللغوية الثمانية ===');
  lines.push(
    [
      'رمز المجال',
      'المجال اللغوي',
      'المهارات المنشورة',
      'الطلاب المتدربون',
      'متوسط الإتقان %',
      'إتقان متحقق',
      'جاهز للتحقق',
      'يحتاج تأسيس',
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );

  for (const d of report.domains) {
    lines.push(
      [
        d.subjectCode,
        d.subjectNameAr,
        d.publishedSkillsCount,
        d.practicedStudentsCount,
        d.averageMasteryScore,
        d.verifiedCount,
        d.candidateCount,
        d.foundationNeededCount,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  lines.push('');

  // Section 2: Classrooms
  lines.push('=== مقارنة الفصول الدراسية ===');
  lines.push(
    [
      'الفصل الدراسي',
      'الصف',
      'المعلم',
      'الطلاب',
      'متوسط الإتقان %',
      'مهارات متحققة',
      'نسبة إكمال الواجبات %',
      'خطط علاجية نشطة',
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );

  for (const c of report.classrooms) {
    lines.push(
      [
        c.classroomName,
        c.gradeLevel,
        c.teacherName ?? 'غير مسند',
        c.studentCount,
        c.averageMasteryScore,
        c.verifiedSkillsCount,
        c.assignmentCompletionRate,
        c.activeRemediationCount,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}
