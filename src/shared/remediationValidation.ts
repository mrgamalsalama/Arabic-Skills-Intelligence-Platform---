import crypto from 'node:crypto';

export const ALLOWED_REMEDIATION_PLAN_TYPES = [
  'remediation',
  'reinforcement',
  'enrichment',
] as const;
export type RemediationPlanType = (typeof ALLOWED_REMEDIATION_PLAN_TYPES)[number];

export const WRITABLE_REMEDIATION_STATUSES = [
  'active',
  'in_progress',
  'completed',
  'dismissed',
] as const;
export type WritableRemediationStatus = (typeof WRITABLE_REMEDIATION_STATUSES)[number];

export const READABLE_REMEDIATION_STATUSES = [
  'active',
  'in_progress',
  'pending',
  'completed',
  'dismissed',
] as const;
export type ReadableRemediationStatus = (typeof READABLE_REMEDIATION_STATUSES)[number];

export const OPEN_REMEDIATION_STATUSES = ['active', 'in_progress'] as const;
export const LEGACY_OPEN_REMEDIATION_STATUSES = ['active', 'in_progress', 'pending'] as const;

export const ALLOWED_CLOSURE_TYPES = [
  'remediation_completed',
  'remediation_and_verified',
  'independent_verification_only',
  'manual_teacher_completed',
  'dismissed_by_staff',
] as const;
export type RemediationClosureType = (typeof ALLOWED_CLOSURE_TYPES)[number];

export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class DomainValidationError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'VALIDATION_ERROR') {
    super(message);
    this.name = 'DomainValidationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class IdempotencyConflictError extends DomainValidationError {
  constructor(
    message = 'مفتاح منع التكرار (idempotencyKey) مُستخدم مسبقًا لطلب ببيانات مختلفة؛ يرجى إنشاء مفتاح جديد.'
  ) {
    super(message, 409, 'IDEMPOTENCY_CONFLICT');
    this.name = 'IdempotencyConflictError';
  }
}

export function assertValidPlanType(raw: unknown): RemediationPlanType {
  if (
    typeof raw === 'string' &&
    (ALLOWED_REMEDIATION_PLAN_TYPES as readonly string[]).includes(raw)
  ) {
    return raw as RemediationPlanType;
  }
  throw new DomainValidationError(
    `نوع الخطة غير معتمد. القيم المسموحة فقط: ${ALLOWED_REMEDIATION_PLAN_TYPES.join(', ')}.`,
    400,
    'INVALID_PLAN_TYPE'
  );
}

export function assertWritableRemediationStatus(raw: unknown): WritableRemediationStatus {
  if (raw === 'pending') {
    throw new DomainValidationError(
      'لا يجوز إنشاء خطة جديدة أو تحويل حالة خطة قائمة إلى pending؛ هذه الحالة للقراءة التاريخية فقط.',
      400,
      'PENDING_STATUS_FORBIDDEN'
    );
  }
  if (
    typeof raw === 'string' &&
    (WRITABLE_REMEDIATION_STATUSES as readonly string[]).includes(raw)
  ) {
    return raw as WritableRemediationStatus;
  }
  throw new DomainValidationError(
    `حالة الخطة غير صالحة. القيم المسموحة للكتابة: ${WRITABLE_REMEDIATION_STATUSES.join(', ')}.`,
    400,
    'INVALID_REMEDIATION_STATUS'
  );
}

/**
 * Strictly validates a score (preScore, postScore, verificationScore):
 * - null / undefined -> null
 * - finite numeric value in [0, 100] -> normalized 2-decimal string (e.g. "85.00")
 * - rejects empty strings, booleans, non-numeric strings, NaN, ±Infinity, < 0, > 100
 */
export function parseValidatedScore(
  raw: unknown,
  fieldName: 'preScore' | 'postScore' | 'verificationScore'
): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === 'boolean') {
    throw new DomainValidationError(
      `قيمة ${fieldName} غير صالحة: يجب أن تكون رقمًا بين 0 و100.`,
      400,
      'INVALID_SCORE_VALUE'
    );
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '' || !/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
      throw new DomainValidationError(
        `قيمة ${fieldName} غير رقمية: يجب أن تكون رقمًا صالحًا بين 0 و100.`,
        400,
        'INVALID_SCORE_VALUE'
      );
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      throw new DomainValidationError(
        `قيمة ${fieldName} خارج النطاق المقبول [0, 100].`,
        400,
        'SCORE_OUT_OF_RANGE'
      );
    }
    return parsed.toFixed(2);
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || raw > 100) {
      throw new DomainValidationError(
        `قيمة ${fieldName} خارج النطاق المقبول [0, 100].`,
        400,
        'SCORE_OUT_OF_RANGE'
      );
    }
    return raw.toFixed(2);
  }
  throw new DomainValidationError(
    `قيمة ${fieldName} غير صالحة: يجب أن تكون رقمًا بين 0 و100.`,
    400,
    'INVALID_SCORE_VALUE'
  );
}

export function parseNumericScoreOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean') return null;
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return num;
}

/**
 * Enforces the exact status <-> closureType <-> score consistency matrix
 * matching `chk_remediation_status_closure_consistency` in PostgreSQL.
 */
export function assertValidPlanStatusClosure(params: {
  status: WritableRemediationStatus;
  closureType: RemediationClosureType | null;
  postScore: string | number | null;
  verificationScore: string | number | null;
}): void {
  const { status, closureType } = params;
  const hasPost = params.postScore !== null && params.postScore !== undefined;
  const hasVerification =
    params.verificationScore !== null && params.verificationScore !== undefined;

  if (status === 'active' || status === 'in_progress') {
    if (closureType !== null) {
      throw new DomainValidationError(
        'الخطة المفتوحة لا يجوز أن تحمل سبب إغلاق (closure_type).',
        400,
        'INVALID_STATUS_CLOSURE_PAIR'
      );
    }
    return;
  }

  if (status === 'dismissed') {
    if (closureType !== 'dismissed_by_staff') {
      throw new DomainValidationError(
        'حالة dismissed تتطلب closure_type = dismissed_by_staff حصرًا.',
        400,
        'INVALID_STATUS_CLOSURE_PAIR'
      );
    }
    return;
  }

  if (status === 'completed') {
    if (closureType === 'remediation_completed') {
      if (!hasPost || hasVerification) {
        throw new DomainValidationError(
          'إغلاق remediation_completed يتطلب post_score صالحًا مع verification_score = null.',
          400,
          'INVALID_STATUS_CLOSURE_PAIR'
        );
      }
      return;
    }
    if (closureType === 'remediation_and_verified') {
      if (!hasPost || !hasVerification) {
        throw new DomainValidationError(
          'إغلاق remediation_and_verified يتطلب وجود post_score وverification_score معًا.',
          400,
          'INVALID_STATUS_CLOSURE_PAIR'
        );
      }
      return;
    }
    if (closureType === 'independent_verification_only') {
      if (hasPost || !hasVerification) {
        throw new DomainValidationError(
          'إغلاق independent_verification_only يتطلب post_score = null وverification_score صالحًا.',
          400,
          'INVALID_STATUS_CLOSURE_PAIR'
        );
      }
      return;
    }
    if (closureType === 'manual_teacher_completed') {
      return;
    }
    throw new DomainValidationError(
      'حالة completed تتطلب closure_type صالحًا (remediation_completed | remediation_and_verified | independent_verification_only | manual_teacher_completed).',
      400,
      'INVALID_STATUS_CLOSURE_PAIR'
    );
  }
}

export function assertMandatoryIdempotencyKey(raw: unknown): string {
  if (typeof raw !== 'string' || !UUID_V4_REGEX.test(raw.trim())) {
    throw new DomainValidationError(
      'مفتاح منع التكرار (idempotencyKey) إلزامي ويجب أن يكون بصيغة UUID v4 صالحة.',
      400,
      'MISSING_OR_INVALID_IDEMPOTENCY_KEY'
    );
  }
  return raw.trim().toLowerCase();
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalizeValue);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = canonicalizeValue(obj[key]);
    }
    return sorted;
  }
  return value;
}

export function computeDispatchRequestFingerprint(payload: Record<string, unknown>): string {
  const canonicalJson = JSON.stringify(canonicalizeValue(payload));
  return crypto.createHash('sha256').update(canonicalJson).digest('hex');
}
