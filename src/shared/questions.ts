export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'fill_blank'
  | 'matching'
  | 'ordering'
  | 'error_spotting'
  | 'classification'
  | 'text_analysis'
  | 'short_answer'
  | 'free_writing';

export type ErrorType =
  | 'concept_misunderstanding'
  | 'rule_application'
  | 'discrimination_error'
  | 'inference_error'
  | 'prompt_reading_error'
  | 'orthographic_linguistic_error'
  | 'prerequisite_gap';

export type QuestionReviewStatus = 'pending_review' | 'approved' | 'needs_revision' | 'rejected';

export type QuestionPublishStatus = 'draft' | 'published' | 'archived';

export type GradeBand = '1-3' | '4-6' | '7-9' | '10-12';

export const QUESTION_TYPES: readonly QuestionType[] = [
  'mcq',
  'true_false',
  'fill_blank',
  'matching',
  'ordering',
  'error_spotting',
  'classification',
  'text_analysis',
  'short_answer',
  'free_writing',
] as const;

export const QUESTION_TYPE_LABELS: Record<
  QuestionType,
  { labelAr: string; isObjective: boolean; hintAr: string }
> = {
  mcq: {
    labelAr: 'اختيار من متعدد',
    isObjective: true,
    hintAr: 'خيارات محددة مع تشخيص نوع الخطأ لكل مشتِّت',
  },
  true_false: {
    labelAr: 'صح وخطأ',
    isObjective: true,
    hintAr: 'تقييم دقة عبارة لغوية أو نحوية',
  },
  fill_blank: {
    labelAr: 'إكمال الفراغ',
    isObjective: true,
    hintAr: 'إجابة نصية قصيرة مع دعم تطبيع التشكيل أو الصرامة الإملائية',
  },
  matching: {
    labelAr: 'توصيل',
    isObjective: true,
    hintAr: 'ربط عناصر العمود الأول بما يناسبها في العمود الثاني',
  },
  ordering: {
    labelAr: 'ترتيب',
    isObjective: true,
    hintAr: 'إعادة ترتيب جمل أو كلمات أو خطوات بتسلسل صحيح',
  },
  error_spotting: {
    labelAr: 'تحديد موضع الخطأ',
    isObjective: true,
    hintAr: 'اكتشاف الجزء غير الصحيح نحويًا أو إملائيًا في الجملة',
  },
  classification: {
    labelAr: 'تصنيف',
    isObjective: true,
    hintAr: 'توزيع مفردات أو أمثلة على فئات لغوية محددة',
  },
  text_analysis: {
    labelAr: 'تحليل نص',
    isObjective: false,
    hintAr: 'سؤال تحليلي مرتبط بنص مع معايير تصحيح (Rubric)',
  },
  short_answer: {
    labelAr: 'إجابة قصيرة',
    isObjective: false,
    hintAr: 'إجابة مفتوحة موجزة تُقيَّم وفق معايير واضحة ومراجعة بشرية عند الحاجة',
  },
  free_writing: {
    labelAr: 'كتابة نص حر',
    isObjective: false,
    hintAr: 'تعبير كتابي حر يعتمد على Rubric ومراجعة بشرية',
  },
};

export const ERROR_TYPES: readonly ErrorType[] = [
  'concept_misunderstanding',
  'rule_application',
  'discrimination_error',
  'inference_error',
  'prompt_reading_error',
  'orthographic_linguistic_error',
  'prerequisite_gap',
] as const;

export const ERROR_TYPE_LABELS: Record<ErrorType, string> = {
  concept_misunderstanding: 'خطأ في فهم المفهوم',
  rule_application: 'خطأ في تطبيق القاعدة',
  discrimination_error: 'خطأ في التمييز',
  inference_error: 'خطأ في الاستنتاج',
  prompt_reading_error: 'خطأ في قراءة المطلوب',
  orthographic_linguistic_error: 'خطأ لغوي أو إملائي',
  prerequisite_gap: 'ضعف في مهارة سابقة',
};

export const REVIEW_STATUSES: readonly QuestionReviewStatus[] = [
  'pending_review',
  'approved',
  'needs_revision',
  'rejected',
] as const;

export const REVIEW_STATUS_LABELS: Record<QuestionReviewStatus, string> = {
  pending_review: 'بانتظار المراجعة البشرية',
  approved: 'معتمد تربويًا',
  needs_revision: 'يحتاج إلى تعديل',
  rejected: 'مرفوض',
};

export const QUESTION_PUBLISH_STATUSES: readonly QuestionPublishStatus[] = [
  'draft',
  'published',
  'archived',
] as const;

export const QUESTION_PUBLISH_LABELS: Record<QuestionPublishStatus, string> = {
  draft: 'مسودة',
  published: 'منشور في البنك',
  archived: 'مؤرشف',
};

export const GRADE_BANDS: readonly GradeBand[] = ['1-3', '4-6', '7-9', '10-12'] as const;

export const GRADE_BAND_LABELS: Record<GradeBand, string> = {
  '1-3': 'الصفوف الأولية (١–٣)',
  '4-6': 'الصفوف العليا الابتدائية (٤–٦)',
  '7-9': 'المرحلة المتوسطة (٧–٩)',
  '10-12': 'المرحلة الثانوية (١٠–١٢)',
};

/**
 * Editorial safety invariant (Section 5):
 * No question—especially any AI-generated question—may be published without
 * explicit human review approval.
 */
export function canPublishQuestion(params: {
  reviewStatus: string;
  aiGenerated: boolean;
  reviewedByUserId: number | null;
}): { allowed: boolean; reason?: string } {
  if (params.reviewStatus !== 'approved') {
    return {
      allowed: false,
      reason: 'لا يمكن نشر السؤال قبل مروره بالمراجعة التربوية واعتماده بشريًا.',
    };
  }
  if (params.aiGenerated && params.reviewedByUserId === null) {
    return {
      allowed: false,
      reason: 'لا يجوز نشر أي سؤال مولَّد بالذكاء الاصطناعي قبل مراجعته واعتماده من مراجع بشري.',
    };
  }
  return { allowed: true };
}
