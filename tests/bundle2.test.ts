import test from 'node:test';
import assert from 'node:assert/strict';
import { emitMasarLiveSessionEvent, masarLiveBus } from '../src/lib/masarLiveBus.ts';
import { NOTIFICATION_PRIORITY_META } from '../src/shared/notifications.ts';
import {
  assembleExamFromBlueprint,
  type ExamQuestionCandidate,
} from '../src/shared/growthAndExams.ts';
import type { MasarLiveRadarEventDto } from '../src/shared/masar.ts';

test('MasarLiveBus delivers events strictly to subscribers of the matching session and cleans up on unsubscribe', () => {
  masarLiveBus.clearAll();
  const receivedSession10: MasarLiveRadarEventDto[] = [];
  const receivedSession20: MasarLiveRadarEventDto[] = [];

  const unsub10 = masarLiveBus.subscribe(10, (ev) => receivedSession10.push(ev));
  const unsub20 = masarLiveBus.subscribe(20, (ev) => receivedSession20.push(ev));

  assert.equal(masarLiveBus.getSubscriberCount(10), 1);
  assert.equal(masarLiveBus.getSubscriberCount(20), 1);

  emitMasarLiveSessionEvent({
    sessionId: 10,
    organizationId: 5,
    type: 'integrity_event',
    attemptId: 401,
    studentUserId: 99,
  });

  assert.equal(receivedSession10.length, 1);
  assert.equal(receivedSession10[0].type, 'integrity_event');
  assert.equal(receivedSession10[0].attemptId, 401);
  assert.equal(receivedSession10[0].organizationId, 5);
  assert.equal(receivedSession20.length, 0);

  unsub10();
  assert.equal(masarLiveBus.getSubscriberCount(10), 0);

  emitMasarLiveSessionEvent({
    sessionId: 10,
    organizationId: 5,
    type: 'answer_submitted',
    attemptId: 401,
  });
  assert.equal(receivedSession10.length, 1);

  unsub20();
  masarLiveBus.clearAll();
});

test('MasarLiveBus isolates throwing listeners so healthy SSE clients remain unaffected', () => {
  masarLiveBus.clearAll();
  const healthyEvents: MasarLiveRadarEventDto[] = [];

  const unsubBad = masarLiveBus.subscribe(77, () => {
    throw new Error('broken socket');
  });
  const unsubGood = masarLiveBus.subscribe(77, (ev) => healthyEvents.push(ev));

  emitMasarLiveSessionEvent({
    sessionId: 77,
    organizationId: 1,
    type: 'student_joined',
    attemptId: 88,
  });

  assert.equal(healthyEvents.length, 1);
  assert.equal(healthyEvents[0].type, 'student_joined');

  unsubBad();
  unsubGood();
  masarLiveBus.clearAll();
});

test('Notification priority metadata covers urgent, action, and info tiers with Arabic labels', () => {
  for (const priority of ['urgent', 'action', 'info'] as const) {
    const meta = NOTIFICATION_PRIORITY_META[priority];
    assert.ok(meta, `Missing priority meta for ${priority}`);
    assert.ok(meta.labelAr.length >= 2);
    assert.ok(meta.dotClass.length > 0);
    assert.ok(meta.badgeClass.length > 0);
  }
});

test('Exam Blueprint Engine supports all 8 Arabic domains including synthetic DOMAIN-* pools', () => {
  const domains = [
    { code: 'RD', unitCode: 'DOMAIN-RD', title: 'الفهم القرائي' },
    { code: 'VC', unitCode: 'DOMAIN-VC', title: 'المفردات والدلالة' },
    { code: 'GR', unitCode: 'GR-UNIT-01', title: 'النحو والتراكيب' },
    { code: 'MO', unitCode: 'MO-UNIT-01', title: 'الصرف وبنية الكلمة' },
    { code: 'SP', unitCode: 'SP-UNIT-01', title: 'الإملاء والخط' },
    { code: 'RH', unitCode: 'RH-UNIT-01', title: 'البلاغة والتذوّق' },
    { code: 'WR', unitCode: 'DOMAIN-WR', title: 'التعبير والكتابة' },
    { code: 'LC', unitCode: 'DOMAIN-LC', title: 'الاستماع والفهم المسموع' },
  ];

  const pool: ExamQuestionCandidate[] = [];
  let qId = 1;
  const levels = ['comprehension', 'application', 'analysis'];
  for (const dom of domains) {
    for (let i = 0; i < 3; i += 1) {
      pool.push({
        id: qId++,
        unitCode: dom.unitCode,
        unitTitle: dom.title,
        subjectCode: dom.code,
        skillId: qId * 10,
        skillTitle: `مهارة ${dom.code}-${i + 1}`,
        microSkillTag: null,
        cognitiveLevel: levels[i],
        difficultyLevel: i + 1,
        questionType: 'mcq',
        questionText: `سؤال اختباري في مجال ${dom.title} رقم ${i + 1}`,
      });
    }
  }

  const result = assembleExamFromBlueprint({
    selectedUnitCodes: domains.map((d) => d.unitCode),
    questionPool: pool,
    totalQuestions: 16,
    marksPerQuestion: 2,
    cognitiveDistribution: {
      recallComprehensionPct: 30,
      applicationPct: 40,
      analysisPct: 30,
    },
  });

  assert.equal(result.selectedQuestionIds.length, 16);
  const totalMarks = result.blueprintRows.reduce((sum, r) => sum + r.totalMarks, 0);
  assert.equal(totalMarks, 32);
  const poolById = new Map(pool.map((q) => [q.id, q]));
  const coveredSubjects = new Set(
    result.selectedQuestionIds.map((id) => poolById.get(id)?.subjectCode).filter(Boolean)
  );
  assert.equal(coveredSubjects.size, 8);
});
