import { relations, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. organizations (Multi-Tenant root entity)
export const organizations = pgTable(
  'organizations',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    schoolCode: text('school_code').notNull().unique(),
    city: text('city'),
    stageSummary: text('stage_summary').default('1-12'),
    status: text('status').notNull().default('active'), // active | suspended | trial
    settingsJson: jsonb('settings_json').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_organizations_status').on(table.status)]
);

// 2. users (Synchronized with Firebase Authentication)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID (or pending:<email> before first sign-in)
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    avatarUrl: text('avatar_url'),
    platformRole: text('platform_role').notNull().default('standard'), // standard | platform_super_admin
    status: text('status').notNull().default('active'), // active | invited | disabled
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_email').on(table.email),
    index('idx_users_platform_role').on(table.platformRole),
  ]
);

// 3. organization_members (Tenant membership + Role-Based Access Control)
export const organizationMembers = pgTable(
  'organization_members',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // organization_admin | academic_supervisor | teacher | student | parent
    status: text('status').notNull().default('active'), // active | invited | suspended
    delegatedPermissionsJson: jsonb('delegated_permissions_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    invitedByUserId: integer('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_org_members_org_user').on(table.organizationId, table.userId),
    index('idx_org_members_org_role').on(table.organizationId, table.role),
    index('idx_org_members_user').on(table.userId),
  ]
);

// 4. students (Tenant-scoped student profiles)
export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberId: integer('member_id')
      .notNull()
      .references(() => organizationMembers.id, { onDelete: 'cascade' }),
    gradeLevel: integer('grade_level').notNull().default(4), // 1..12
    studentCode: text('student_code'),
    guardianUserId: integer('guardian_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    primaryTrack: text('primary_track').notNull().default('micro_skills'), // micro_skills | linguistic_foundations | graded_grammar
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_students_org_user').on(table.organizationId, table.userId),
    index('idx_students_org_grade').on(table.organizationId, table.gradeLevel),
  ]
);

// 5. teachers (Tenant-scoped teacher profiles)
export const teachers = pgTable(
  'teachers',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberId: integer('member_id')
      .notNull()
      .references(() => organizationMembers.id, { onDelete: 'cascade' }),
    specialization: text('specialization').default('اللغة العربية'),
    employeeCode: text('employee_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_teachers_org_user').on(table.organizationId, table.userId),
    index('idx_teachers_org').on(table.organizationId),
  ]
);

// 6. classrooms (Tenant-scoped classes)
export const classrooms = pgTable(
  'classrooms',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    gradeLevel: integer('grade_level').notNull(), // 1..12
    academicYear: text('academic_year').notNull().default('1447-1448'),
    teacherId: integer('teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('active'), // active | archived
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_classrooms_org').on(table.organizationId),
    index('idx_classrooms_org_teacher').on(table.organizationId, table.teacherId),
  ]
);

// 7. enrollments (Student <-> Classroom mapping strictly within an organization)
export const enrollments = pgTable(
  'enrollments',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classroomId: integer('classroom_id')
      .notNull()
      .references(() => classrooms.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('active'), // active | withdrawn
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_enrollments_classroom_student').on(table.classroomId, table.studentId),
    index('idx_enrollments_org').on(table.organizationId),
  ]
);

// 8. subjects (Core Arabic Language Domains: RD, VC, GR, MO, SP, WR, RH, LC)
export const subjects = pgTable(
  'subjects',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(), // RD, VC, GR, MO, SP, WR, RH, LC
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    description: text('description').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_subjects_sort').on(table.sortOrder)]
);

// 8b. skill_units (Structured learning units grouping sequential micro-skills + capstone mastery exam)
export const skillUnits = pgTable(
  'skill_units',
  {
    id: serial('id').primaryKey(),
    subjectId: integer('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    unitCode: text('unit_code').notNull().unique(), // e.g., GR-UNIT-FAIL
    title: text('title').notNull(), // e.g., وحدة الفاعل
    subtitle: text('subtitle').notNull(), // e.g., ثماني مهارات من التعرف الأولي إلى اختبار الإتقان
    description: text('description').notNull(),
    trackType: text('track_type').notNull().default('graded_grammar'), // micro_skills | linguistic_foundations | graded_grammar
    grammarTier: text('grammar_tier'), // foundational | intermediate | advanced
    minGrade: integer('min_grade').notNull().default(4),
    maxGrade: integer('max_grade').notNull().default(9),
    sortOrder: integer('sort_order').notNull().default(0),
    publishStatus: text('publish_status').notNull().default('published'), // draft | published | archived
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_skill_units_subject').on(table.subjectId),
    index('idx_skill_units_track').on(table.trackType),
    index('idx_skill_units_publish').on(table.publishStatus),
  ]
);

// 9. skills (Central Arabic Skills Map — standalone skills or ordered micro-skills inside a skill_unit)
export const skills = pgTable(
  'skills',
  {
    id: serial('id').primaryKey(),
    subjectId: integer('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    unitId: integer('unit_id').references(() => skillUnits.id, { onDelete: 'set null' }),
    unitOrder: integer('unit_order'), // 1..N sequential order inside unit
    microSkillTag: text('micro_skill_tag'), // e.g., ف-1 .. ف-8
    isUnitMasteryExam: boolean('is_unit_mastery_exam').notNull().default(false),
    skillCode: text('skill_code').notNull().unique(), // e.g., RD-01-02 or GR-FA-01
    title: text('title').notNull(),
    description: text('description').notNull(),
    learningObjectivesJson: jsonb('learning_objectives_json').$type<string[]>().default([]),
    minGrade: integer('min_grade').notNull().default(1),
    maxGrade: integer('max_grade').notNull().default(12),
    cognitiveLevel: text('cognitive_level').notNull().default('comprehension'), // recall | comprehension | application | analysis | synthesis | evaluation
    difficultyLevelsJson: jsonb('difficulty_levels_json').$type<number[]>().default([1, 2, 3]),
    masteryCriteriaJson: jsonb('mastery_criteria_json').$type<Record<string, unknown>>().default({}),
    commonErrorsJson: jsonb('common_errors_json').$type<string[]>().default([]),
    explanationContent: text('explanation_content'),
    trackType: text('track_type').notNull().default('micro_skills'), // micro_skills | linguistic_foundations | graded_grammar
    grammarTier: text('grammar_tier'), // foundational | intermediate | advanced
    publishStatus: text('publish_status').notNull().default('draft'), // draft | in_review | published | archived
    version: integer('version').notNull().default(1),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_skills_subject').on(table.subjectId),
    index('idx_skills_unit').on(table.unitId, table.unitOrder),
    index('idx_skills_publish').on(table.publishStatus),
    index('idx_skills_track').on(table.trackType),
  ]
);

// 10. skill_prerequisites (Directed prerequisite graph between skills)
export const skillPrerequisites = pgTable(
  'skill_prerequisites',
  {
    id: serial('id').primaryKey(),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    prerequisiteSkillId: integer('prerequisite_skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    strength: text('strength').notNull().default('required'), // required | recommended
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_skill_prereq_pair').on(table.skillId, table.prerequisiteSkillId),
    index('idx_skill_prereq_skill').on(table.skillId),
  ]
);

// 11. questions (Central + optional org-scoped Question Bank)
export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }), // NULL means central shared bank
    questionText: text('question_text').notNull(),
    questionType: text('question_type').notNull(), // mcq | true_false | fill_blank | matching | ordering | error_spotting | classification | text_analysis | short_answer | free_writing
    difficultyLevel: integer('difficulty_level').notNull().default(2), // 1..5
    answerKeyJson: jsonb('answer_key_json').$type<Record<string, unknown>>().notNull(),
    explanation: text('explanation').notNull(),
    rationaleCorrect: text('rationale_correct'),
    commonWrongReasonsJson: jsonb('common_wrong_reasons_json').$type<string[]>().default([]),
    expectedErrorType: text('expected_error_type'),
    hintsJson: jsonb('hints_json').$type<string[]>().default([]),
    expectedTimeSec: integer('expected_time_sec').notNull().default(45),
    gradeBand: text('grade_band').notNull().default('4-6'),
    rubricJson: jsonb('rubric_json').$type<Record<string, unknown>>(),
    aiGenerated: boolean('ai_generated').notNull().default(false),
    reviewStatus: text('review_status').notNull().default('pending_review'), // pending_review | approved | needs_revision | rejected
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    publishStatus: text('publish_status').notNull().default('draft'), // draft | published | archived
    fingerprintHash: text('fingerprint_hash'), // normalized Arabic text hash for anti-duplication
    qaReportJson: jsonb('qa_report_json').$type<Record<string, unknown>>(), // 12-rule deterministic Arabic QA report
    productionBatchId: integer('production_batch_id'), // optional link to question_production_batches.id
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_questions_skill_diff').on(table.skillId, table.difficultyLevel),
    index('idx_questions_review_publish').on(table.reviewStatus, table.publishStatus),
    index('idx_questions_org').on(table.organizationId),
    index('idx_questions_fingerprint').on(table.skillId, table.fingerprintHash),
    index('idx_questions_batch').on(table.productionBatchId),
  ]
);

// 12. question_options (Structured answer options & distractor diagnostics)
export const questionOptions = pgTable(
  'question_options',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    optionKey: text('option_key').notNull(),
    optionText: text('option_text').notNull(),
    isCorrect: boolean('is_correct').notNull().default(false),
    distractorErrorType: text('distractor_error_type'),
    feedbackText: text('feedback_text'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [index('idx_question_options_question').on(table.questionId)]
);

// 13. learning_sessions (Adaptive practice, remediation, verification, enrichment sessions)
export const learningSessions = pgTable(
  'learning_sessions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    remediationPlanId: integer('remediation_plan_id').references(
      (): AnyPgColumn => remediationPlans.id,
      { onDelete: 'set null' }
    ),
    sessionType: text('session_type').notNull().default('practice'), // practice | remediation | verification | enrichment
    status: text('status').notNull().default('active'), // active | completed | abandoned
    currentDifficulty: integer('current_difficulty').notNull().default(2),
    summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().default({}),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_learning_sessions_org_student').on(table.organizationId, table.studentId),
    index('idx_learning_sessions_skill').on(table.skillId),
    index('idx_learning_sessions_remediation_plan').on(table.remediationPlanId),
  ]
);

// 14. student_responses (Atomic idempotent response log)
export const studentResponses = pgTable(
  'student_responses',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => learningSessions.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'restrict' }),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    submittedAnswerJson: jsonb('submitted_answer_json').$type<Record<string, unknown>>().notNull(),
    isCorrect: boolean('is_correct').notNull(),
    scoreAwarded: numeric('score_awarded', { precision: 5, scale: 2 }).notNull().default('0'),
    errorType: text('error_type'),
    hintsUsedCount: integer('hints_used_count').notNull().default(0),
    responseTimeMs: integer('response_time_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_student_responses_org_student_skill').on(
      table.organizationId,
      table.studentId,
      table.skillId
    ),
    index('idx_student_responses_session').on(table.sessionId),
  ]
);

// 15. student_skill_mastery (Mastery Engine state per student & skill)
export const studentSkillMastery = pgTable(
  'student_skill_mastery',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    masteryScore: numeric('mastery_score', { precision: 5, scale: 2 }).notNull().default('0'),
    confidenceLevel: numeric('confidence_level', { precision: 5, scale: 2 }).notNull().default('0'),
    attemptsCount: integer('attempts_count').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    verificationStatus: text('verification_status').notNull().default('unverified'), // unverified | foundation_needed | in_progress | candidate | verified
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    lastPracticeAt: timestamp('last_practice_at', { withTimezone: true }),
    nextReviewAt: timestamp('next_review_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_mastery_org_student_skill').on(
      table.organizationId,
      table.studentId,
      table.skillId
    ),
    index('idx_mastery_org_status').on(table.organizationId, table.verificationStatus),
  ]
);

// 16. remediation_plans (Error diagnosis & targeted intervention tracking)
export const remediationPlans = pgTable(
  'remediation_plans',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    prerequisiteSkillId: integer('prerequisite_skill_id').references(() => skills.id, {
      onDelete: 'set null',
    }),
    triggerErrorType: text('trigger_error_type').notNull(),
    assignedByUserId: integer('assigned_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    planType: text('plan_type').notNull().default('remediation'), // remediation | reinforcement | enrichment
    interventionBatchId: integer('intervention_batch_id').references(
      (): AnyPgColumn => interventionBatches.id,
      { onDelete: 'set null' }
    ),
    status: text('status').notNull().default('active'), // active | in_progress | completed | dismissed (legacy read-only: pending)
    interventionNotes: text('intervention_notes'),
    preScore: numeric('pre_score', { precision: 5, scale: 2 }),
    preScoreSource: text('pre_score_source'),
    preScoreLockedAt: timestamp('pre_score_locked_at', { withTimezone: true }),
    postScore: numeric('post_score', { precision: 5, scale: 2 }),
    verificationScore: numeric('verification_score', { precision: 5, scale: 2 }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    closureType: text('closure_type'), // remediation_completed | remediation_and_verified | independent_verification_only | manual_teacher_completed | dismissed_by_staff
    closureReason: text('closure_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_remediation_org_student').on(table.organizationId, table.studentId),
    index('idx_remediation_status').on(table.organizationId, table.status),
    index('idx_remediation_batch').on(table.interventionBatchId),
    unique('uq_remediation_plans_scope').on(
      table.id,
      table.organizationId,
      table.studentId,
      table.skillId
    ),
    uniqueIndex('uq_remediation_open_org_student_skill_type')
      .on(table.organizationId, table.studentId, table.skillId, table.planType)
      .where(sql`${table.status} IN ('active', 'in_progress', 'pending')`),
    check(
      'chk_remediation_plan_type',
      sql`${table.planType} IN ('remediation', 'reinforcement', 'enrichment')`
    ),
    check(
      'chk_remediation_status_allowed',
      sql`${table.status} IN ('active', 'in_progress', 'pending', 'completed', 'dismissed')`
    ),
    check(
      'chk_remediation_pre_score_range',
      sql`${table.preScore} IS NULL OR (${table.preScore} >= 0 AND ${table.preScore} <= 100)`
    ),
    check(
      'chk_remediation_post_score_range',
      sql`${table.postScore} IS NULL OR (${table.postScore} >= 0 AND ${table.postScore} <= 100)`
    ),
    check(
      'chk_remediation_verification_score_range',
      sql`${table.verificationScore} IS NULL OR (${table.verificationScore} >= 0 AND ${table.verificationScore} <= 100)`
    ),
    check(
      'chk_remediation_status_closure_consistency',
      sql`(${table.status} IN ('active', 'in_progress', 'pending') AND ${table.closureType} IS NULL) OR (${table.status} = 'completed' AND ${table.closureType} = 'remediation_completed' AND ${table.postScore} IS NOT NULL AND ${table.verificationScore} IS NULL) OR (${table.status} = 'completed' AND ${table.closureType} = 'remediation_and_verified' AND ${table.postScore} IS NOT NULL AND ${table.verificationScore} IS NOT NULL) OR (${table.status} = 'completed' AND ${table.closureType} = 'independent_verification_only' AND ${table.postScore} IS NULL AND ${table.verificationScore} IS NOT NULL) OR (${table.status} = 'completed' AND ${table.closureType} = 'manual_teacher_completed') OR (${table.status} = 'dismissed' AND ${table.closureType} = 'dismissed_by_staff')`
    ),
  ]
);

// 17. assignments (Teacher-assigned skill targets for classrooms)
export const assignments = pgTable(
  'assignments',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classroomId: integer('classroom_id')
      .notNull()
      .references(() => classrooms.id, { onDelete: 'cascade' }),
    teacherId: integer('teacher_id')
      .notNull()
      .references(() => teachers.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    instructions: text('instructions'),
    targetMasteryScore: integer('target_mastery_score').notNull().default(85),
    dueAt: timestamp('due_at', { withTimezone: true }),
    status: text('status').notNull().default('active'), // draft | active | closed
    dispatchIdempotencyKey: text('dispatch_idempotency_key'),
    dispatchRequestFingerprint: text('dispatch_request_fingerprint'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_assignments_org_classroom').on(table.organizationId, table.classroomId),
    index('idx_assignments_teacher').on(table.teacherId),
    uniqueIndex('uq_assignments_org_dispatch_idempotency')
      .on(table.organizationId, table.dispatchIdempotencyKey)
      .where(sql`${table.dispatchIdempotencyKey} IS NOT NULL`),
  ]
);

// 18. assignment_submissions (Student progress against assignments)
export const assignmentSubmissions = pgTable(
  'assignment_submissions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    assignmentId: integer('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    sessionId: integer('session_id').references(() => learningSessions.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('not_started'), // not_started | in_progress | submitted | reviewed
    achievedScore: numeric('achieved_score', { precision: 5, scale: 2 }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('uq_assignment_submissions_pair').on(table.assignmentId, table.studentId),
    index('idx_assignment_submissions_org').on(table.organizationId),
  ]
);

// 19. ai_feedback (Audited Gemini AI Tutor interactions & quality feedback)
export const aiFeedback = pgTable(
  'ai_feedback',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    studentId: integer('student_id').references(() => students.id, {
      onDelete: 'set null',
    }),
    skillId: integer('skill_id').references(() => skills.id, { onDelete: 'set null' }),
    questionId: integer('question_id').references(() => questions.id, {
      onDelete: 'set null',
    }),
    feedbackType: text('feedback_type').notNull(), // hint | explanation | rule_simplification | teacher_summary
    responseText: text('response_text').notNull(),
    modelName: text('model_name').notNull(),
    qualityRating: integer('quality_rating'), // 1..5
    reportedIssue: text('reported_issue'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_ai_feedback_org_user').on(table.organizationId, table.userId),
    index('idx_ai_feedback_skill').on(table.skillId),
  ]
);

// 20. subscriptions (Commercial SaaS plan & limits per organization)
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    planCode: text('plan_code').notNull().default('school_pilot'), // school_pilot | school_standard | school_enterprise
    status: text('status').notNull().default('active'), // trial | active | past_due | cancelled
    seatLimitStudents: integer('seat_limit_students').notNull().default(250),
    seatLimitTeachers: integer('seat_limit_teachers').notNull().default(25),
    billingCycle: text('billing_cycle').notNull().default('annual'), // monthly | annual
    startsAt: timestamp('starts_at', { withTimezone: true }).defaultNow().notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_subscriptions_org').on(table.organizationId),
    index('idx_subscriptions_status').on(table.status),
  ]
);

// 21. audit_logs (Security, access control & compliance event trail)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_logs_org_created').on(table.organizationId, table.createdAt),
    index('idx_audit_logs_actor').on(table.actorUserId),
  ]
);

// 22. user_onboarding_progress (First-Time Interactive Onboarding Guide state in DB)
export const userOnboardingProgress = pgTable(
  'user_onboarding_progress',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    userRole: text('user_role').notNull(), // platform_super_admin | organization_admin | academic_supervisor | teacher | student | parent
    onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
    onboardingCompletedAt: timestamp('onboarding_completed_at', { withTimezone: true }),
    onboardingLastStep: integer('onboarding_last_step').notNull().default(0),
    onboardingVersion: text('onboarding_version').notNull().default('1.0.0'),
    onboardingSkipped: boolean('onboarding_skipped').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_onboarding_user_org_role').on(
      table.userId,
      table.organizationId,
      table.userRole
    ),
    index('idx_onboarding_user').on(table.userId),
  ]
);

// 23. platform_admin_security (Dedicated Platform Super Admin PIN hash, lockout state, and token revocation)
export const platformAdminSecurity = pgTable(
  'platform_admin_security',
  {
    id: serial('id').primaryKey(),
    ownerEmail: text('owner_email').notNull().unique(),
    pinHash: text('pin_hash').notNull(),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    sessionRevokedBefore: timestamp('session_revoked_before', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_platform_admin_security_email').on(table.ownerEmail)]
);

// 24. diagnostic_assessments (5-Minute Adaptive Diagnostic Placement & Personal Gap Map)
export const diagnosticAssessments = pgTable(
  'diagnostic_assessments',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('in_progress'), // in_progress | completed
    durationLimitSec: integer('duration_limit_sec').notNull().default(300),
    elapsedSec: integer('elapsed_sec').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    overallScore: integer('overall_score').notNull().default(0),
    questionIdsJson: jsonb('question_ids_json').$type<number[]>().notNull().default([]),
    gapMapJson: jsonb('gap_map_json').$type<Record<string, unknown>>(),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_diagnostic_org_student').on(table.organizationId, table.studentId),
    index('idx_diagnostic_org_status').on(table.organizationId, table.status),
  ]
);

// 25. mastery_certificates (Verifiable Unit Mastery Certificates with unique ASIP-XXXX-XXXX code)
export const masteryCertificates = pgTable(
  'mastery_certificates',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    unitId: integer('unit_id')
      .notNull()
      .references(() => skillUnits.id, { onDelete: 'cascade' }),
    certificateCode: text('certificate_code').notNull().unique(),
    recipientName: text('recipient_name').notNull(),
    organizationName: text('organization_name').notNull(),
    unitTitle: text('unit_title').notNull(),
    masteryScore: integer('mastery_score').notNull().default(100),
    verifiedSkillsCount: integer('verified_skills_count').notNull().default(0),
    totalSkillsCount: integer('total_skills_count').notNull().default(0),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('uq_mastery_cert_student_unit').on(
      table.organizationId,
      table.studentId,
      table.unitId
    ),
    index('idx_mastery_cert_code').on(table.certificateCode),
  ]
);

// 26. spaced_repetition_reviews (Smart 3 -> 10 -> 30 -> 60-day retention schedules)
export const spacedRepetitionReviews = pgTable(
  'spaced_repetition_reviews',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    unitId: integer('unit_id').references(() => skillUnits.id, { onDelete: 'set null' }),
    intervalStage: integer('interval_stage').notNull().default(1), // 1=3d, 2=10d, 3=30d, 4=60d
    intervalDays: integer('interval_days').notNull().default(3),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
    retentionScore: integer('retention_score').notNull().default(100),
    consecutivePasses: integer('consecutive_passes').notNull().default(0),
    status: text('status').notNull().default('scheduled'), // scheduled | due | completed
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_spaced_rep_student_skill').on(
      table.organizationId,
      table.studentId,
      table.skillId
    ),
    index('idx_spaced_rep_org_student_due').on(
      table.organizationId,
      table.studentId,
      table.dueAt
    ),
  ]
);

// 27. sentence_lab_attempts (Interactive Arabic Visual Sentence Parsing & Inflection Sandbox)
export const sentenceLabAttempts = pgTable(
  'sentence_lab_attempts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    exerciseCode: text('exercise_code').notNull(),
    mode: text('mode').notNull(), // role_tagging | inflection_marking
    isCorrect: boolean('is_correct').notNull().default(false),
    scoreAwarded: integer('score_awarded').notNull().default(0),
    submittedJson: jsonb('submitted_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_sentence_lab_org_student').on(table.organizationId, table.studentId),
    index('idx_sentence_lab_exercise').on(table.exerciseCode, table.mode),
  ]
);

// 28. exam_blueprints (Table-of-Specifications Exam Generator Archive & Digital Assignment Link)
export const examBlueprints = pgTable(
  'exam_blueprints',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'set null',
    }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    gradeLabel: text('grade_label').notNull().default('عام'),
    totalQuestions: integer('total_questions').notNull().default(15),
    totalMarks: integer('total_marks').notNull().default(15),
    unitCodesJson: jsonb('unit_codes_json').$type<string[]>().notNull().default([]),
    cognitiveDistributionJson: jsonb('cognitive_distribution_json')
      .$type<{ recallComprehensionPct: number; applicationPct: number; analysisPct: number }>()
      .notNull(),
    blueprintTableJson: jsonb('blueprint_table_json')
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    questionIdsJson: jsonb('question_ids_json').$type<number[]>().notNull().default([]),
    passageIdsJson: jsonb('passage_ids_json').$type<number[]>().notNull().default([]),
    assignedAssignmentId: integer('assigned_assignment_id').references(() => assignments.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_exam_blueprints_org').on(table.organizationId, table.createdAt),
    index('idx_exam_blueprints_classroom').on(table.classroomId),
  ]
);

// 29. intervention_batches (Teacher Differentiated Remediation Group Dispatch History)
export const interventionBatches = pgTable(
  'intervention_batches',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classroomId: integer('classroom_id')
      .notNull()
      .references(() => classrooms.id, { onDelete: 'cascade' }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    batchTitle: text('batch_title').notNull(),
    groupsSummaryJson: jsonb('groups_summary_json')
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    remediationPlansCreated: integer('remediation_plans_created').notNull().default(0),
    assignmentsCreated: integer('assignments_created').notNull().default(0),
    dispatchIdempotencyKey: text('dispatch_idempotency_key'),
    dispatchRequestFingerprint: text('dispatch_request_fingerprint'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_intervention_batches_org').on(table.organizationId, table.createdAt),
    index('idx_intervention_batches_classroom').on(table.classroomId),
    uniqueIndex('uq_intervention_batches_org_idempotency')
      .on(table.organizationId, table.dispatchIdempotencyKey)
      .where(sql`${table.dispatchIdempotencyKey} IS NOT NULL`),
  ]
);

// 30. adaptive_diagnostic_sessions (DAG-Aware Adaptive Diagnostic & Root-Cause Sessions)
export const adaptiveDiagnosticSessions = pgTable(
  'adaptive_diagnostic_sessions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    studentId: integer('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectCodeFilter: text('subject_code_filter'),
    maxQuestions: integer('max_questions').notNull().default(10),
    status: text('status').notNull().default('in_progress'), // in_progress | completed
    currentQuestionId: integer('current_question_id').references(() => questions.id, {
      onDelete: 'set null',
    }),
    currentSkillId: integer('current_skill_id').references(() => skills.id, {
      onDelete: 'set null',
    }),
    currentProbeReason: text('current_probe_reason').notNull().default('initial'),
    currentTriggeredBySkillId: integer('current_triggered_by_skill_id'),
    currentDepth: integer('current_depth').notNull().default(0),
    pendingQueueJson: jsonb('pending_queue_json')
      .$type<Array<{ skillId: number; triggeredBySkillId: number; depth: number }>>()
      .notNull()
      .default([]),
    historyJson: jsonb('history_json')
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    reportJson: jsonb('report_json').$type<Record<string, unknown> | null>(),
    overallAccuracyPercent: integer('overall_accuracy_percent'),
    rootGapsCount: integer('root_gaps_count').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_adaptive_diag_student').on(table.studentId, table.startedAt),
    index('idx_adaptive_diag_org').on(table.organizationId, table.status),
  ]
);

// 31. audio_dictation_items (Listening & Audio Dictation Studio Exercises + Hybrid Audio Cache)
export const audioDictationItems = pgTable(
  'audio_dictation_items',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    itemCode: text('item_code').notNull().unique(),
    mode: text('mode').notNull().default('dictation'), // dictation | listening
    title: text('title').notNull(),
    difficultyLevel: integer('difficulty_level').notNull().default(1), // 1..3
    gradeBand: text('grade_band').notNull().default('4-9'),
    targetSkillCode: text('target_skill_code').notNull(),
    vocalizedText: text('vocalized_text').notNull(),
    maxReplays: integer('max_replays').notNull().default(3),
    focusRuleAr: text('focus_rule_ar').notNull(),
    comprehensionQuestionsJson: jsonb('comprehension_questions_json')
      .$type<
        Array<{
          id: string;
          prompt: string;
          options: Array<{ key: string; text: string }>;
          correctKey: string;
          explanation: string;
        }>
      >()
      .notNull()
      .default([]),
    ttsAudioBase64: text('tts_audio_base64'),
    ttsAudioMimeType: text('tts_audio_mime_type'),
    ttsTextHash: text('tts_text_hash'),
    customAudioBase64: text('custom_audio_base64'),
    customAudioMimeType: text('custom_audio_mime_type'),
    customAudioFileName: text('custom_audio_file_name'),
    customAudioUploadedBy: integer('custom_audio_uploaded_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    sortOrder: integer('sort_order').notNull().default(100),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audio_dict_mode_order').on(table.mode, table.sortOrder),
    index('idx_audio_dict_org').on(table.organizationId),
  ]
);

// 32. audio_dictation_attempts (Student Dictation & Listening Submissions)
export const audioDictationAttempts = pgTable(
  'audio_dictation_attempts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    studentId: integer('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: integer('item_id')
      .notNull()
      .references(() => audioDictationItems.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull().default('dictation'),
    submittedText: text('submitted_text'),
    submittedAnswersJson: jsonb('submitted_answers_json')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    accuracyPercent: integer('accuracy_percent').notNull().default(0),
    listenCount: integer('listen_count').notNull().default(1),
    errorSummaryJson: jsonb('error_summary_json')
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audio_attempts_student').on(table.studentId, table.createdAt),
    index('idx_audio_attempts_item').on(table.itemId),
  ]
);

// 33. writing_prompts (Stage 2: Arabic Writing Studio Prompts & Paragraph Scaffolds)
export const writingPrompts = pgTable(
  'writing_prompts',
  {
    id: serial('id').primaryKey(),
    promptCode: text('prompt_code').notNull().unique(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    title: text('title').notNull(),
    genre: text('genre').notNull().default('informative'), // informative | persuasive | descriptive | narrative | functional
    genreLabelAr: text('genre_label_ar').notNull().default('كتابة وظيفية وتفسيرية'),
    gradeBand: text('grade_band').notNull().default('4-6'),
    difficultyLevel: integer('difficulty_level').notNull().default(2),
    targetSkillCode: text('target_skill_code').notNull().default('WR-01'),
    instructions: text('instructions').notNull(),
    scaffoldJson: jsonb('scaffold_json')
      .$type<
        Array<{
          slotTitleAr: string;
          hintAr: string;
          starterAr: string;
        }>
      >()
      .notNull()
      .default([]),
    minWords: integer('min_words').notNull().default(45),
    maxWords: integer('max_words').notNull().default(180),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    sortOrder: integer('sort_order').notNull().default(100),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_writing_prompts_org').on(table.organizationId),
    index('idx_writing_prompts_order').on(table.sortOrder),
  ]
);

// 34. writing_submissions (Stage 2: Student Writing Drafts, Preliminary 5-Criterion Rubric, Teacher Approval)
export const writingSubmissions = pgTable(
  'writing_submissions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    studentId: integer('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    promptId: integer('prompt_id')
      .notNull()
      .references(() => writingPrompts.id, { onDelete: 'cascade' }),
    draftText: text('draft_text').notNull(),
    wordCount: integer('word_count').notNull().default(0),
    localMetricsJson: jsonb('local_metrics_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    aiRubricJson: jsonb('ai_rubric_json').$type<Record<string, unknown> | null>(),
    aiPreliminaryScore: integer('ai_preliminary_score'),
    aiStatus: text('ai_status').notNull().default('completed'), // completed | unavailable
    aiErrorAr: text('ai_error_ar'),
    status: text('status').notNull().default('pending_teacher_review'), // pending_teacher_review | approved | needs_revision
    teacherRubricScoresJson: jsonb('teacher_rubric_scores_json').$type<Record<string, number> | null>(),
    finalApprovedScore: integer('final_approved_score'),
    teacherFeedbackAr: text('teacher_feedback_ar'),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_writing_sub_student').on(table.studentId, table.createdAt),
    index('idx_writing_sub_org_status').on(table.organizationId, table.status),
  ]
);

// 35. reading_passages (Stage 2: Progressive Tashkeel Passages, Contextual Glossary & Evidence Questions)
export const readingPassages = pgTable(
  'reading_passages',
  {
    id: serial('id').primaryKey(),
    passageCode: text('passage_code').notNull().unique(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    title: text('title').notNull(),
    categoryAr: text('category_ar').notNull().default('نص معلوماتي'),
    gradeBand: text('grade_band').notNull().default('4-6'),
    difficultyLevel: integer('difficulty_level').notNull().default(2),
    targetSkillCode: text('target_skill_code').notNull().default('RD-01'),
    sentencesJson: jsonb('sentences_json')
      .$type<Array<{ id: string; vocalizedText: string }>>()
      .notNull()
      .default([]),
    glossaryJson: jsonb('glossary_json')
      .$type<
        Array<{
          term: string;
          meaningAr: string;
          rootAr?: string;
          exampleAr?: string;
        }>
      >()
      .notNull()
      .default([]),
    questionsJson: jsonb('questions_json')
      .$type<
        Array<{
          id: string;
          kind: 'literal' | 'inferential' | 'evidence_highlight';
          prompt: string;
          options?: Array<{ key: string; text: string }>;
          correctKey?: string;
          expectedSentenceIds?: string[];
          explanation: string;
        }>
      >()
      .notNull()
      .default([]),
    wordCount: integer('word_count').notNull().default(0),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    sortOrder: integer('sort_order').notNull().default(100),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_reading_passages_org').on(table.organizationId),
    index('idx_reading_passages_order').on(table.sortOrder),
  ]
);

// 36. reading_annotation_attempts (Stage 2: Student Reading Comprehension & Highlighted Evidence Attempts)
export const readingAnnotationAttempts = pgTable(
  'reading_annotation_attempts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    studentId: integer('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    passageId: integer('passage_id')
      .notNull()
      .references(() => readingPassages.id, { onDelete: 'cascade' }),
    tashkeelMode: text('tashkeel_mode').notNull().default('full'), // full | partial | none
    readingSeconds: integer('reading_seconds').notNull().default(30),
    readingWpm: integer('reading_wpm').notNull().default(60),
    submittedMcqJson: jsonb('submitted_mcq_json')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    submittedEvidenceJson: jsonb('submitted_evidence_json')
      .$type<Record<string, string[]>>()
      .notNull()
      .default({}),
    accuracyPercent: integer('accuracy_percent').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(0),
    resultsJson: jsonb('results_json')
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_reading_attempts_student').on(table.studentId, table.createdAt),
    index('idx_reading_attempts_passage').on(table.passageId),
  ]
);

// 37. morphology_lab_attempts (Stage 3: Arabic Root, Pattern & Augmentation Lab Attempts)
export const morphologyLabAttempts = pgTable(
  'morphology_lab_attempts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    studentId: integer('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id').notNull(),
    submittedRoot: text('submitted_root').notNull(),
    submittedPattern: text('submitted_pattern').notNull(),
    submittedExtraLettersJson: jsonb('submitted_extra_letters_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    isRootCorrect: boolean('is_root_correct').notNull().default(false),
    isPatternCorrect: boolean('is_pattern_correct').notNull().default(false),
    isExtraLettersCorrect: boolean('is_extra_letters_correct').notNull().default(false),
    scorePercent: integer('score_percent').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_morph_attempts_student').on(table.studentId, table.createdAt),
    index('idx_morph_attempts_exercise').on(table.exerciseId),
  ]
);

// 38. early_warning_alerts (Stage 3: Teacher & Supervisor Early Warning Radar)
export const earlyWarningAlerts = pgTable(
  'early_warning_alerts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'set null',
    }),
    studentProfileId: integer('student_profile_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    alertKey: text('alert_key').notNull(),
    alertType: text('alert_type').notNull(), // repeated_error_pattern | inactivity_drop | mastery_low_foundation | slow_response_struggle
    severity: text('severity').notNull().default('high'), // critical | high | medium
    status: text('status').notNull().default('open'), // open | acknowledged | resolved
    titleAr: text('title_ar').notNull(),
    evidenceSummaryAr: text('evidence_summary_ar').notNull(),
    recommendedActionAr: text('recommended_action_ar').notNull(),
    recommendedSkillId: integer('recommended_skill_id').references(() => skills.id, {
      onDelete: 'set null',
    }),
    metricsJson: jsonb('metrics_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    resolutionNoteAr: text('resolution_note_ar'),
    resolvedByUserId: integer('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    lastDetectedAt: timestamp('last_detected_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_early_warning_org_key').on(table.organizationId, table.alertKey),
    index('idx_early_warning_org_status').on(table.organizationId, table.status),
    index('idx_early_warning_classroom').on(table.classroomId),
  ]
);

// 39. question_production_batches (Staged 25-question/skill Bank Depth Production & QA Tracking)
export const questionProductionBatches = pgTable(
  'question_production_batches',
  {
    id: serial('id').primaryKey(),
    unitId: integer('unit_id').references(() => skillUnits.id, { onDelete: 'set null' }),
    skillId: integer('skill_id').references(() => skills.id, { onDelete: 'set null' }),
    stageCode: text('stage_code').notNull().default('stage_1_reading_spelling'),
    targetPerSkill: integer('target_per_skill').notNull().default(25),
    requestedCount: integer('requested_count').notNull().default(0),
    generatedCount: integer('generated_count').notNull().default(0),
    qaPassedCount: integer('qa_passed_count').notNull().default(0),
    duplicateRejectedCount: integer('duplicate_rejected_count').notNull().default(0),
    approvedCount: integer('approved_count').notNull().default(0),
    status: text('status').notNull().default('pending_review'), // generating | pending_review | partially_approved | completed | failed
    modelName: text('model_name'),
    summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().notNull().default({}),
    errorMessage: text('error_message'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_qprod_batches_skill').on(table.skillId),
    index('idx_qprod_batches_unit').on(table.unitId),
    index('idx_qprod_batches_stage').on(table.stageCode, table.status),
  ]
);

// 40. masar_org_configs (3-Tier Governance: Super Admin enables org -> School Admin enables Masar & policies)
export const masarOrgConfigs = pgTable(
  'masar_org_configs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    platformEnabled: boolean('platform_enabled').notNull().default(false),
    platformUpdatedByUserId: integer('platform_updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    platformUpdatedAt: timestamp('platform_updated_at', { withTimezone: true }),
    schoolEnabled: boolean('school_enabled').notNull().default(false),
    schoolUpdatedByUserId: integer('school_updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    schoolUpdatedAt: timestamp('school_updated_at', { withTimezone: true }),
    defaultQuestionCount: integer('default_question_count').notNull().default(36),
    defaultTestMode: text('default_test_mode').notNull().default('comprehensive'), // comprehensive | reading | grammar_spelling
    violationWarningLimit: integer('violation_warning_limit').notNull().default(2), // 2 warnings -> 3rd suspends
    requireCamera: boolean('require_camera').notNull().default(true),
    snapshotIntervalSec: integer('snapshot_interval_sec').notNull().default(45),
    requireFullscreen: boolean('require_fullscreen').notNull().default(true),
    snapshotRetentionDays: integer('snapshot_retention_days').notNull().default(90),
    lastSnapshotPurgeAt: timestamp('last_snapshot_purge_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_masar_org_configs_org').on(table.organizationId),
    index('idx_masar_org_configs_enabled').on(table.platformEnabled, table.schoolEnabled),
  ]
);

// 41. masar_windows (Seasonal Longitudinal Windows: Fall / Winter / Spring)
export const masarWindows = pgTable(
  'masar_windows',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    academicYear: text('academic_year').notNull().default('1447-1448'),
    term: text('term').notNull(), // fall | winter | spring
    titleAr: text('title_ar').notNull(),
    status: text('status').notNull().default('active'), // active | scheduled | closed
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_masar_windows_org_year_term').on(
      table.organizationId,
      table.academicYear,
      table.term
    ),
    index('idx_masar_windows_org_status').on(table.organizationId, table.status),
  ]
);

// 42. masar_proctor_sessions (Teacher-Opened Classroom Session with Secure Passcode)
export const masarProctorSessions = pgTable(
  'masar_proctor_sessions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    windowId: integer('window_id')
      .notNull()
      .references(() => masarWindows.id, { onDelete: 'cascade' }),
    classroomId: integer('classroom_id')
      .notNull()
      .references(() => classrooms.id, { onDelete: 'cascade' }),
    teacherUserId: integer('teacher_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    titleAr: text('title_ar').notNull(),
    testMode: text('test_mode').notNull().default('comprehensive'), // comprehensive | reading | grammar_spelling
    targetQuestionCount: integer('target_question_count').notNull().default(36),
    passcodeHash: text('passcode_hash').notNull(),
    passcodeDisplay: text('passcode_display').notNull(), // Visible ONLY to teacher / school admin / super admin
    passcodeUpdatedAt: timestamp('passcode_updated_at', { withTimezone: true }).defaultNow().notNull(),
    status: text('status').notNull().default('open'), // open | paused | closed
    requireCamera: boolean('require_camera').notNull().default(true),
    requireFullscreen: boolean('require_fullscreen').notNull().default(true),
    violationWarningLimit: integer('violation_warning_limit').notNull().default(2),
    snapshotIntervalSec: integer('snapshot_interval_sec').notNull().default(45),
    openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_masar_sessions_org_status').on(table.organizationId, table.status),
    index('idx_masar_sessions_classroom').on(table.classroomId, table.status),
    index('idx_masar_sessions_teacher').on(table.teacherUserId, table.status),
  ]
);

// 43. masar_attempts (Student Adaptive Attempt & Proctoring State)
export const masarAttempts = pgTable(
  'masar_attempts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    windowId: integer('window_id')
      .notNull()
      .references(() => masarWindows.id, { onDelete: 'cascade' }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => masarProctorSessions.id, { onDelete: 'cascade' }),
    studentUserId: integer('student_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    studentProfileId: integer('student_profile_id').references(() => students.id, {
      onDelete: 'set null',
    }),
    gradeLevel: integer('grade_level').notNull().default(4),
    testMode: text('test_mode').notNull().default('comprehensive'),
    status: text('status').notNull().default('preflight'), // preflight | in_progress | suspended | completed | terminated
    targetQuestionCount: integer('target_question_count').notNull().default(36),
    answeredCount: integer('answered_count').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    currentScaleScore: integer('current_scale_score').notNull().default(185), // 140..260 longitudinal Masar scale
    semTenths: integer('sem_tenths').notNull().default(140), // 14.0 -> converges toward ~3.0
    finalScaleScore: integer('final_scale_score'),
    projectedGrowth: integer('projected_growth'),
    percentileRank: integer('percentile_rank'),
    rapidGuessCount: integer('rapid_guess_count').notNull().default(0),
    rapidGuessFlag: boolean('rapid_guess_flag').notNull().default(false),
    violationCount: integer('violation_count').notNull().default(0),
    suspendCount: integer('suspend_count').notNull().default(0),
    cameraVerified: boolean('camera_verified').notNull().default(false),
    cameraActive: boolean('camera_active').notNull().default(false),
    fullscreenActive: boolean('fullscreen_active').notNull().default(false),
    consentAcceptedAt: timestamp('consent_accepted_at', { withTimezone: true }),
    lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }),
    suspendedReasonAr: text('suspended_reason_ar'),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    resumedByUserId: integer('resumed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resumedAt: timestamp('resumed_at', { withTimezone: true }),
    domainScoresJson: jsonb('domain_scores_json')
      .$type<Record<string, { score: number; answered: number; correct: number; labelAr: string }>>()
      .notNull()
      .default({}),
    readySkillsJson: jsonb('ready_skills_json')
      .$type<
        Array<{
          skillId: number;
          skillCode: string;
          skillTitle: string;
          domainCode: string;
          domainLabelAr: string;
          priority: 'remediate' | 'ready_now' | 'enrich';
          reasonAr: string;
        }>
      >()
      .notNull()
      .default([]),
    attemptNumber: integer('attempt_number').notNull().default(1),
    isInvalidated: boolean('is_invalidated').notNull().default(false),
    invalidationCategory: text('invalidation_category'), // rapid_guessing | technical_outage | camera_issue | integrity_breach | admin_override
    invalidationReasonAr: text('invalidation_reason_ar'),
    invalidatedByUserId: integer('invalidated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    invalidatedAt: timestamp('invalidated_at', { withTimezone: true }),
    retestRequestedByUserId: integer('retest_requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    retestRequestNoteAr: text('retest_request_note_ar'),
    retestRequestedAt: timestamp('retest_requested_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_masar_attempts_session_student_num').on(
      table.sessionId,
      table.studentUserId,
      table.attemptNumber
    ),
    index('idx_masar_attempts_org_window').on(table.organizationId, table.windowId),
    index('idx_masar_attempts_student').on(table.studentUserId, table.status),
    index('idx_masar_attempts_session_status').on(table.sessionId, table.status),
    index('idx_masar_attempts_org_invalidated').on(table.organizationId, table.isInvalidated),
  ]
);

// 44. masar_attempt_items (Item-level CAT trace + empirical response timings)
export const masarAttemptItems = pgTable(
  'masar_attempt_items',
  {
    id: serial('id').primaryKey(),
    attemptId: integer('attempt_id')
      .notNull()
      .references(() => masarAttempts.id, { onDelete: 'cascade' }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    domainCode: text('domain_code').notNull(), // reading | vocabulary | structures | writing_comm
    itemOrder: integer('item_order').notNull(),
    calibratedScale: integer('calibrated_scale').notNull(), // 140..260
    thetaBefore: integer('theta_before').notNull(),
    thetaAfter: integer('theta_after'),
    submittedAnswerJson: jsonb('submitted_answer_json').$type<Record<string, unknown>>(),
    isCorrect: boolean('is_correct'),
    responseTimeMs: integer('response_time_ms'),
    isRapidGuess: boolean('is_rapid_guess').notNull().default(false),
    audioPlayCount: integer('audio_play_count').notNull().default(0),
    lastAudioPlayedAt: timestamp('last_audio_played_at', { withTimezone: true }),
    passageId: integer('passage_id'),
    passageItemOrder: integer('passage_item_order'),
    servedAt: timestamp('served_at', { withTimezone: true }).defaultNow().notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('uq_masar_attempt_items_order').on(table.attemptId, table.itemOrder),
    uniqueIndex('uq_masar_attempt_items_question').on(table.attemptId, table.questionId),
    index('idx_masar_attempt_items_attempt').on(table.attemptId),
    index('idx_masar_attempt_items_passage').on(table.attemptId, table.passageId),
  ]
);

// 45. masar_integrity_events (Integrity Radar Event Stream)
export const masarIntegrityEvents = pgTable(
  'masar_integrity_events',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => masarProctorSessions.id, { onDelete: 'cascade' }),
    attemptId: integer('attempt_id')
      .notNull()
      .references(() => masarAttempts.id, { onDelete: 'cascade' }),
    studentUserId: integer('student_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    severity: text('severity').notNull().default('warning'), // info | warning | critical
    detailAr: text('detail_ar').notNull(),
    actionTaken: text('action_taken').notNull().default('logged'), // logged | warned | suspended | resumed | terminated
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_masar_integrity_session').on(table.sessionId, table.createdAt),
    index('idx_masar_integrity_attempt').on(table.attemptId, table.createdAt),
  ]
);

// 46. masar_camera_snapshots (Compressed Periodic & Violation Verification Snapshots)
export const masarCameraSnapshots = pgTable(
  'masar_camera_snapshots',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => masarProctorSessions.id, { onDelete: 'cascade' }),
    attemptId: integer('attempt_id')
      .notNull()
      .references(() => masarAttempts.id, { onDelete: 'cascade' }),
    studentUserId: integer('student_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    triggerType: text('trigger_type').notNull().default('periodic'), // entry | periodic | violation
    imageDataUrl: text('image_data_url').notNull(),
    brightnessScore: integer('brightness_score').notNull().default(120),
    isDarkFrame: boolean('is_dark_frame').notNull().default(false),
    capturedAt: timestamp('captured_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_masar_snapshots_attempt').on(table.attemptId, table.capturedAt),
    index('idx_masar_snapshots_session').on(table.sessionId, table.capturedAt),
  ]
);

// 47. masar_item_calibrations (Phase 2: Empirical Rasch 1PL IRT Item Calibration & Drift Tracking)
export const masarItemCalibrations = pgTable(
  'masar_item_calibrations',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    heuristicScale: integer('heuristic_scale').notNull(),
    empiricalScale: integer('empirical_scale').notNull(),
    effectiveScale: integer('effective_scale').notNull(),
    exposureCount: integer('exposure_count').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    pValuePct: integer('p_value_pct').notNull().default(50),
    meanThetaCorrect: integer('mean_theta_correct'),
    meanThetaIncorrect: integer('mean_theta_incorrect'),
    discriminationIndex: integer('discrimination_index').notNull().default(0), // hundredths (-100..+100)
    driftPoints: integer('drift_points').notNull().default(0),
    calibrationStatus: text('calibration_status').notNull().default('heuristic_only'), // heuristic_only | preliminary | calibrated | flagged_drift | flagged_low_disc
    lastCalibratedAt: timestamp('last_calibrated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_masar_item_calibrations_question').on(table.questionId),
    index('idx_masar_item_calibrations_status').on(table.calibrationStatus, table.exposureCount),
  ]
);

// 48. masar_student_goals (Stage B: Individual Growth Goal Projection & Student/Parent Commitment Card)
export const masarStudentGoals = pgTable(
  'masar_student_goals',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentUserId: integer('student_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceAttemptId: integer('source_attempt_id')
      .notNull()
      .references(() => masarAttempts.id, { onDelete: 'cascade' }),
    windowId: integer('window_id')
      .notNull()
      .references(() => masarWindows.id, { onDelete: 'cascade' }),
    academicYear: text('academic_year').notNull().default('1447-1448'),
    baselineScore: integer('baseline_score').notNull(),
    projectedTargetScore: integer('projected_target_score').notNull(),
    ambitiousTargetScore: integer('ambitious_target_score').notNull(),
    chosenTargetScore: integer('chosen_target_score').notNull(),
    targetTerm: text('target_term').notNull().default('spring'), // winter | spring
    focusSkillsJson: jsonb('focus_skills_json')
      .$type<
        Array<{
          skillId: number;
          skillTitle: string;
          domainLabelAr: string;
          priority: 'remediate' | 'ready_now' | 'enrich';
        }>
      >()
      .notNull()
      .default([]),
    studentCommitmentNoteAr: text('student_commitment_note_ar'),
    studentCommittedAt: timestamp('student_committed_at', { withTimezone: true }),
    parentCommitmentNoteAr: text('parent_commitment_note_ar'),
    parentCommittedByUserId: integer('parent_committed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    parentCommittedAt: timestamp('parent_committed_at', { withTimezone: true }),
    teacherGuidanceNoteAr: text('teacher_guidance_note_ar'),
    teacherUpdatedByUserId: integer('teacher_updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_masar_student_goals_attempt').on(
      table.organizationId,
      table.studentUserId,
      table.sourceAttemptId
    ),
    index('idx_masar_student_goals_org_student').on(table.organizationId, table.studentUserId),
  ]
);

// 49. masar_reading_passages (Stage D: Extended Vowelized Reading Passages — PIRLS / PISA / NAFS)
export const masarReadingPassages = pgTable(
  'masar_reading_passages',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }), // NULL = Built-in global platform library; non-null = school-owned passage
    passageCode: text('passage_code').notNull().unique(),
    titleAr: text('title_ar').notNull(),
    gradeBand: text('grade_band').notNull(), // '1-3' | '4-6' | '7-9' | '10-12'
    frameworkTag: text('framework_tag').notNull().default('PIRLS'), // 'PIRLS' | 'PISA' | 'NAFS'
    genreAr: text('genre_ar').notNull().default('نص قرائي'),
    passageTextAr: text('passage_text_ar').notNull(),
    wordCount: integer('word_count').notNull().default(40),
    calibratedScale: integer('calibrated_scale').notNull().default(192), // 140..260
    isPublished: boolean('is_published').notNull().default(true),
    isSystemSeeded: boolean('is_system_seeded').notNull().default(false),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedByUserId: integer('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_masar_passages_org_band').on(table.organizationId, table.gradeBand),
    index('idx_masar_passages_band_pub').on(table.gradeBand, table.isPublished),
  ]
);

// 50. masar_reading_passage_items (Ordered Cognitive Questions Linked to an Extended Reading Passage)
export const masarReadingPassageItems = pgTable(
  'masar_reading_passage_items',
  {
    id: serial('id').primaryKey(),
    passageId: integer('passage_id')
      .notNull()
      .references(() => masarReadingPassages.id, { onDelete: 'cascade' }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    itemOrder: integer('item_order').notNull(), // 1..5
    cognitiveLevel: text('cognitive_level').notNull().default('literal'), // literal | inferential | vocabulary_context | critical_eval
    calibratedScale: integer('calibrated_scale').notNull().default(192),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_masar_passage_items_order').on(table.passageId, table.itemOrder),
    uniqueIndex('uq_masar_passage_items_question').on(table.questionId),
    index('idx_masar_passage_items_passage').on(table.passageId),
  ]
);

// 51. user_notification_reads (Persistent read-state for Closed-Loop Role-Aware Notification Center)
export const userNotificationReads = pgTable(
  'user_notification_reads',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    notificationKey: text('notification_key').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_user_notification_reads_key').on(table.userId, table.notificationKey),
    index('idx_user_notification_reads_user_org').on(table.userId, table.organizationId),
  ]
);

// 52. Bundle 3 — Oral Reading Fluency (ORF / WCPM) Attempts
export const oralFluencyAttempts = pgTable(
  'oral_fluency_attempts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    studentUserId: integer('student_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    passageCode: text('passage_code').notNull(),
    passageTitleAr: text('passage_title_ar').notNull(),
    gradeBand: text('grade_band').notNull(), // '1-3' | '4-6' | '7-9' | '10-12'
    wordCount: integer('word_count').notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    wordsCorrect: integer('words_correct').notNull(),
    omittedCount: integer('omitted_count').notNull().default(0),
    substitutedCount: integer('substituted_count').notNull().default(0),
    wcpm: integer('wcpm').notNull(),
    accuracyPct: integer('accuracy_pct').notNull(),
    benchmarkWcpm: integer('benchmark_wcpm').notNull(),
    benchmarkStatus: text('benchmark_status').notNull(), // 'above_benchmark' | 'on_benchmark' | 'needs_support'
    transcriptText: text('transcript_text').notNull().default(''),
    alignmentJson: jsonb('alignment_json')
      .$type<
        Array<{
          targetWord: string;
          spokenWord: string | null;
          status: 'correct' | 'substituted' | 'omitted';
        }>
      >()
      .default([])
      .notNull(),
    feedbackAr: text('feedback_ar').notNull(),
    transcriptionMode: text('transcription_mode').notNull().default('gemini_audio'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_oral_fluency_student_created').on(table.studentUserId, table.createdAt),
    index('idx_oral_fluency_org_created').on(table.organizationId, table.createdAt),
  ]
);

// 53. Bundle 3 — Parent 10-Min Home Micro-Activity Check-Ins
export const parentHomeActivityLogs = pgTable(
  'parent_home_activity_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    parentUserId: integer('parent_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    weekKey: text('week_key').notNull(), // e.g., '2026-W52'
    activityKey: text('activity_key').notNull(),
    activityTitleAr: text('activity_title_ar').notNull(),
    targetSkillTitleAr: text('target_skill_title_ar').notNull(),
    completed: boolean('completed').notNull().default(true),
    engagementRating: text('engagement_rating'), // 'easy' | 'just_right' | 'challenging' | null
    parentNoteAr: text('parent_note_ar'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_parent_home_activity_week').on(
      table.studentId,
      table.weekKey,
      table.activityKey
    ),
    index('idx_parent_home_activity_org_student').on(table.organizationId, table.studentId),
  ]
);

// Relations
export const organizationsRelations = relations(organizations, ({ many, one }) => ({
  members: many(organizationMembers),
  classrooms: many(classrooms),
  subscription: one(subscriptions, {
    fields: [organizations.id],
    references: [subscriptions.organizationId],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(organizationMembers),
  onboardingProgress: many(userOnboardingProgress),
}));

export const organizationMembersRelations = relations(organizationMembers, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationMembers.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [organizationMembers.userId],
    references: [users.id],
  }),
}));

export const subjectsRelations = relations(subjects, ({ many }) => ({
  skills: many(skills),
}));

export const skillsRelations = relations(skills, ({ one, many }) => ({
  subject: one(subjects, {
    fields: [skills.subjectId],
    references: [subjects.id],
  }),
  questions: many(questions),
}));
