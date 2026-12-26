import {
  GRAMMAR_TIERS,
  GRAMMAR_TIER_LABELS,
  TRACK_LABELS,
  TRACK_TYPES,
  type GrammarTier,
  type TrackType,
} from './skills.ts';
import { sanitizeCsvCell } from './reportsAnalytics.ts';
import type {
  GrammarTierProgressDto,
  OrganizationSubscriptionDetailDto,
  TrackRoadmapItemDto,
  TrackSkillNodeDto,
} from './types.ts';

export type SubscriptionPlanCode = 'school_pilot' | 'school_standard' | 'school_enterprise';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'cancelled';
export type BillingCycle = 'monthly' | 'annual';

export interface SubscriptionPlanSpec {
  code: SubscriptionPlanCode;
  nameAr: string;
  audienceAr: string;
  defaultStudentSeats: number;
  defaultTeacherSeats: number;
  annualReferenceSar: number;
  monthlyReferenceSar: number;
  includedTracksAr: string;
  reportingScopeAr: string;
}

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlanSpec[] = [
  {
    code: 'school_pilot',
    nameAr: 'الباقة التجريبية (Pilot)',
    audienceAr: 'للمدارس في مرحلة التشغيل التجريبي وتقييم الأثر',
    defaultStudentSeats: 250,
    defaultTeacherSeats: 25,
    annualReferenceSar: 0,
    monthlyReferenceSar: 0,
    includedTracksAr: 'المسارات الثلاثة + خريطة المهارات المركزية',
    reportingScopeAr: 'لوحة المعلم + بوابة ولي الأمر + التقارير التنفيذية',
  },
  {
    code: 'school_standard',
    nameAr: 'الباقة القياسية (Standard)',
    audienceAr: 'للمدارس الأهلية والعالمية المتكاملة (الصفوف ١–١٢)',
    defaultStudentSeats: 800,
    defaultTeacherSeats: 60,
    annualReferenceSar: 24000,
    monthlyReferenceSar: 2400,
    includedTracksAr: 'جميع المسارات الثلاثة + النحو المتدرج وبناء الملكات',
    reportingScopeAr: 'تقارير الإشراف الأكاديمي + تصدير CSV + سجل المراجعة',
  },
  {
    code: 'school_enterprise',
    nameAr: 'الباقة المؤسسية (Enterprise)',
    audienceAr: 'لمجموعات المدارس والمجمعات التعليمية الكبرى',
    defaultStudentSeats: 3000,
    defaultTeacherSeats: 250,
    annualReferenceSar: 72000,
    monthlyReferenceSar: 7000,
    includedTracksAr: 'جميع المسارات + أولوية إضافة المهارات وبنك الأسئلة الخاص',
    reportingScopeAr: 'تحليلات متعددة المدارس + دعم مؤسسي مخصص',
  },
] as const;

export const SUBSCRIPTION_PLAN_MAP: Record<SubscriptionPlanCode, SubscriptionPlanSpec> = {
  school_pilot: SUBSCRIPTION_PLANS[0],
  school_standard: SUBSCRIPTION_PLANS[1],
  school_enterprise: SUBSCRIPTION_PLANS[2],
};

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trial: 'فترة تجريبية',
  active: 'نشط',
  past_due: 'مستحق التجديد',
  cancelled: 'ملغى',
};

export const BILLING_CYCLE_LABELS: Record<BillingCycle, string> = {
  monthly: 'شهري',
  annual: 'سنوي',
};

export const TRACK_DESCRIPTIONS: Record<
  TrackType,
  {
    subtitleAr: string;
    pedagogyAr: string;
    outcomeAr: string;
  }
> = {
  micro_skills: {
    subtitleAr: 'تدريب تكيفي دقيق على المهارات القابلة للقياس',
    pedagogyAr:
      'يعالج كل مهارة لغوية بوحدة قصيرة مركزة مع صعوبة متدرجة وتشخيص فوري للأخطاء وتحقق مستقل من الإتقان.',
    outcomeAr: 'إغلاق الفجوات المهارية السريعة وبناء ثقة مستمرة في القراءة والكتابة والإملاء.',
  },
  linguistic_foundations: {
    subtitleAr: 'بناء تراكمي محكم للملكات اللغوية والبيانية عبر شبيهات المتون',
    pedagogyAr:
      'يجمع المهارات التأسيسية العميقة في الفهم القرائي والمفردات والصرف والبلاغة والتعبير بأسلوب شبيهات المتون الميسّرة وفق تدرّج بنائي مرتبط برموز المهارات.',
    outcomeAr: 'تنمية الذائقة اللغوية والقدرة على التحليل والتعبير السليم عبر المراحل الدراسية.',
  },
  graded_grammar: {
    subtitleAr: 'منهج نحوي متدرّج عبر 3 مستويات منضبطة: تأسيسي، متوسط، متقدم',
    pedagogyAr:
      'يبني الكفاية النحوية خطوة بخطوة: تأسيسي ثم متوسط ثم متقدم، مع ربط كل مهارة بمتطلباتها السابقة لمنع التعثر التراكمي.',
    outcomeAr: 'تطبيق نحوي صحيح وإعراب واعٍ ينعكس مباشرةً على الكتابة والتحدث السليم.',
  },
};

export interface SeatUtilizationResult {
  used: number;
  limit: number;
  remaining: number;
  percent: number;
  status: 'healthy' | 'warning' | 'exceeded';
}

export function computeSeatUtilization(used: number, limit: number): SeatUtilizationResult {
  const safeUsed = Math.max(0, Math.floor(used));
  const safeLimit = Math.max(1, Math.floor(limit));
  const percent = Math.round((safeUsed / safeLimit) * 100);
  const remaining = Math.max(0, safeLimit - safeUsed);
  const status: SeatUtilizationResult['status'] =
    safeUsed >= safeLimit ? 'exceeded' : percent >= 80 ? 'warning' : 'healthy';

  return {
    used: safeUsed,
    limit: safeLimit,
    remaining,
    percent,
    status,
  };
}

export function canAddSeatForRole(params: {
  role: string;
  isNewSeatForRole: boolean;
  currentStudents: number;
  seatLimitStudents: number;
  currentTeachers: number;
  seatLimitTeachers: number;
  subscriptionStatus: string;
}): { allowed: boolean; reason?: string } {
  if (params.subscriptionStatus === 'cancelled') {
    return {
      allowed: false,
      reason:
        'اشتراك هذه المؤسسة متوقف حاليًا ولا يمكن إضافة أعضاء جدد. يرجى التواصل مع مدير المنصة لإعادة التفعيل.',
    };
  }

  if (!params.isNewSeatForRole) {
    return { allowed: true };
  }

  if (params.role === 'student' && params.currentStudents >= params.seatLimitStudents) {
    return {
      allowed: false,
      reason: `تم بلوغ الحد الأقصى لمقاعد الطلاب في الباقة الحالية (${params.currentStudents} من ${params.seatLimitStudents}). يرجى ترقية الباقة أو زيادة السعة من لوحة الاشتراكات.`,
    };
  }

  if (params.role === 'teacher' && params.currentTeachers >= params.seatLimitTeachers) {
    return {
      allowed: false,
      reason: `تم بلوغ الحد الأقصى لمقاعد المعلمين في الباقة الحالية (${params.currentTeachers} من ${params.seatLimitTeachers}). يرجى ترقية الباقة أو زيادة السعة من لوحة الاشتراكات.`,
    };
  }

  return { allowed: true };
}

export function computeGradedGrammarProgression(
  grammarSkills: TrackSkillNodeDto[]
): GrammarTierProgressDto[] {
  const tierOrder: readonly GrammarTier[] = GRAMMAR_TIERS;
  const tiers: GrammarTierProgressDto[] = [];
  let previousTierReady = true;

  for (let i = 0; i < tierOrder.length; i += 1) {
    const tier = tierOrder[i];
    const matched = grammarSkills
      .filter((s) => (s.grammarTier ?? 'foundational') === tier)
      .sort((a, b) => a.minGrade - b.minGrade || a.skillCode.localeCompare(b.skillCode));

    const totalSkills = matched.length;
    const verifiedSkills = matched.filter((s) => s.verificationStatus === 'verified').length;
    const practicedSkills = matched.filter((s) => s.attemptsCount > 0).length;
    const averageMasteryScore =
      totalSkills > 0
        ? Math.round(matched.reduce((sum, s) => sum + s.masteryScore, 0) / totalSkills)
        : 0;
    const completionPercent =
      totalSkills > 0 ? Math.round((verifiedSkills / totalSkills) * 100) : 0;

    // Tier 1 (foundational) is always recommended immediately.
    // Higher tiers highlight as unlocked once the prior tier reaches >= 50% verified or >= 65% avg mastery (or if prior tier has no skills).
    const isRecommendedUnlocked = i === 0 || previousTierReady;

    tiers.push({
      tier,
      labelAr: GRAMMAR_TIER_LABELS[tier],
      orderIndex: i + 1,
      totalSkills,
      verifiedSkills,
      practicedSkills,
      averageMasteryScore,
      completionPercent,
      isRecommendedUnlocked,
      skills: matched,
    });

    previousTierReady =
      totalSkills === 0 || completionPercent >= 50 || averageMasteryScore >= 65;
  }

  return tiers;
}

export function computeTrackRoadmapSummary(
  allTrackSkills: TrackSkillNodeDto[]
): TrackRoadmapItemDto[] {
  return TRACK_TYPES.map((trackType) => {
    const skillsInTrack = allTrackSkills
      .filter((s) => s.trackType === trackType)
      .sort((a, b) => a.minGrade - b.minGrade || a.skillCode.localeCompare(b.skillCode));

    const totalSkills = skillsInTrack.length;
    const verifiedSkills = skillsInTrack.filter((s) => s.verificationStatus === 'verified').length;
    const inProgressSkills = skillsInTrack.filter(
      (s) =>
        s.verificationStatus === 'in_progress' ||
        s.verificationStatus === 'candidate' ||
        s.verificationStatus === 'foundation_needed'
    ).length;

    const averageMasteryScore =
      totalSkills > 0
        ? Math.round(skillsInTrack.reduce((sum, s) => sum + s.masteryScore, 0) / totalSkills)
        : 0;
    const completionPercent =
      totalSkills > 0 ? Math.round((verifiedSkills / totalSkills) * 100) : 0;

    // Pick next recommended skill: foundation_needed -> candidate -> in_progress -> first unverified with published questions
    const recommendedSkill =
      skillsInTrack.find(
        (s) => s.verificationStatus === 'foundation_needed' && s.publishedQuestionCount > 0
      ) ??
      skillsInTrack.find(
        (s) => s.verificationStatus === 'candidate' && s.publishedQuestionCount > 0
      ) ??
      skillsInTrack.find(
        (s) => s.verificationStatus === 'in_progress' && s.publishedQuestionCount > 0
      ) ??
      skillsInTrack.find(
        (s) => s.verificationStatus !== 'verified' && s.publishedQuestionCount > 0
      ) ??
      null;

    const meta = TRACK_DESCRIPTIONS[trackType];

    return {
      trackType,
      labelAr: TRACK_LABELS[trackType].labelAr,
      shortAr: TRACK_LABELS[trackType].shortAr,
      subtitleAr: meta.subtitleAr,
      pedagogyAr: meta.pedagogyAr,
      outcomeAr: meta.outcomeAr,
      totalSkills,
      verifiedSkills,
      inProgressSkills,
      averageMasteryScore,
      completionPercent,
      recommendedSkillId: recommendedSkill?.skillId ?? null,
      recommendedSkillTitle: recommendedSkill?.title ?? null,
      skills: skillsInTrack,
      grammarTiers:
        trackType === 'graded_grammar' ? computeGradedGrammarProgression(skillsInTrack) : [],
    };
  });
}

export function formatCommercialSubscriptionsCsv(
  items: OrganizationSubscriptionDetailDto[]
): string {
  const lines: string[] = [];
  lines.push(
    [
      'اسم المؤسسة',
      'رمز المدرسة',
      'الباقة',
      'دورة الفوترة',
      'الحالة',
      'الطلاب المستخدمون',
      'حد مقاعد الطلاب',
      'نسبة إشغال الطلاب %',
      'المعلمون المستخدمون',
      'حد مقاعد المعلمين',
      'نسبة إشغال المعلمين %',
      'القيمة السنوية المرجعية (ر.س)',
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );

  for (const item of items) {
    const plan = SUBSCRIPTION_PLAN_MAP[item.planCode as SubscriptionPlanCode];
    lines.push(
      [
        item.organizationName,
        item.schoolCode,
        plan?.nameAr ?? item.planCode,
        BILLING_CYCLE_LABELS[item.billingCycle as BillingCycle] ?? item.billingCycle,
        SUBSCRIPTION_STATUS_LABELS[item.status as SubscriptionStatus] ?? item.status,
        item.studentSeats.used,
        item.studentSeats.limit,
        item.studentSeats.percent,
        item.teacherSeats.used,
        item.teacherSeats.limit,
        item.teacherSeats.percent,
        plan?.annualReferenceSar ?? 0,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}
