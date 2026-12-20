import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import {
  buildSampleQti21ZipBytes,
  isUnsafeZipEntryPath,
  parseQti21AssessmentItemXml,
  parseQti21ZipBuffer,
  sanitizeQtiText,
} from '../src/shared/qti21.ts';

test('QTI v2.1 sample package round-trips MCQ, True/False, and Fill-in-the-Blank items cleanly', () => {
  const sampleZip = buildSampleQti21ZipBytes({ unitTitle: 'وحدة الفاعل' });
  const result = parseQti21ZipBuffer(sampleZip, {
    defaultDifficultyLevel: 3,
    defaultGradeBand: '4-6',
  });

  assert.equal(result.errors.length, 0);
  assert.equal(result.items.length, 3);
  assert.equal(result.manifestTitle, 'وحدة الفاعل');

  const [mcq, tf, fib] = result.items;
  assert.equal(mcq.questionType, 'mcq');
  assert.equal(mcq.options.length, 4);
  assert.equal(mcq.answerKeyJson.correctOptionKey, 'B');
  assert.equal(mcq.difficultyLevel, 3);
  assert.equal(mcq.gradeBand, '4-6');

  assert.equal(tf.questionType, 'true_false');
  assert.equal(tf.options.length, 2);
  assert.equal(tf.answerKeyJson.correctOptionKey, 'TRUE');

  assert.equal(fib.questionType, 'fill_blank');
  assert.ok(fib.questionText.includes('____'));
  assert.deepEqual(fib.answerKeyJson.acceptedAnswers, ['المعلمون', 'المعلمونَ']);
});

test('QTI v2.1 parses matchInteraction, orderInteraction, and extendedTextInteraction', () => {
  const matchXml = `<?xml version="1.0" encoding="UTF-8"?>
  <assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1" identifier="M1" title="توصيل">
    <responseDeclaration identifier="RESPONSE" cardinality="multiple" baseType="directedPair">
      <correctResponse>
        <value>A1 B1</value>
        <value>A2 B2</value>
      </correctResponse>
    </responseDeclaration>
    <itemBody>
      <matchInteraction responseIdentifier="RESPONSE">
        <prompt>صل كل كلمة بعلامة رفعها الصحيحة:</prompt>
        <simpleMatchSet>
          <simpleAssociableChoice identifier="A1">الطالبان</simpleAssociableChoice>
          <simpleAssociableChoice identifier="A2">المجتهدون</simpleAssociableChoice>
        </simpleMatchSet>
        <simpleMatchSet>
          <simpleAssociableChoice identifier="B1">الألف</simpleAssociableChoice>
          <simpleAssociableChoice identifier="B2">الواو</simpleAssociableChoice>
        </simpleMatchSet>
      </matchInteraction>
    </itemBody>
  </assessmentItem>`;

  const orderXml = `<?xml version="1.0" encoding="UTF-8"?>
  <assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1" identifier="O1" title="ترتيب">
    <responseDeclaration identifier="RESPONSE" cardinality="ordered" baseType="identifier">
      <correctResponse>
        <value>S2</value>
        <value>S1</value>
        <value>S3</value>
      </correctResponse>
    </responseDeclaration>
    <itemBody>
      <orderInteraction responseIdentifier="RESPONSE">
        <prompt>رتّب الكلمات لتكوين جملة فعلية صحيحة:</prompt>
        <simpleChoice identifier="S1">الطالبُ</simpleChoice>
        <simpleChoice identifier="S2">قرأَ</simpleChoice>
        <simpleChoice identifier="S3">القصةَ</simpleChoice>
      </orderInteraction>
    </itemBody>
  </assessmentItem>`;

  const shortAnswerXml = `<?xml version="1.0" encoding="UTF-8"?>
  <assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1" identifier="E1" title="إجابة قصيرة">
    <responseDeclaration identifier="RESPONSE" cardinality="single" baseType="string">
      <correctResponse>
        <value>المبتدأ اسم مرفوع يُبدأ به الكلام.</value>
      </correctResponse>
    </responseDeclaration>
    <itemBody>
      <extendedTextInteraction responseIdentifier="RESPONSE">
        <prompt>عرّف المبتدأ واذكر مثالاً عليه من إنشائك.</prompt>
      </extendedTextInteraction>
    </itemBody>
  </assessmentItem>`;

  const m = parseQti21AssessmentItemXml(matchXml, 'match.xml');
  assert.equal(m.questionType, 'matching');
  assert.deepEqual(m.answerKeyJson.correctPairs, { L1: 'R1', L2: 'R2' });

  const o = parseQti21AssessmentItemXml(orderXml, 'order.xml');
  assert.equal(o.questionType, 'ordering');
  assert.deepEqual(o.answerKeyJson.correctOrder, ['2', '1', '3']);
  assert.equal(o.options.length, 3);

  const e = parseQti21AssessmentItemXml(shortAnswerXml, 'essay.xml');
  assert.equal(e.questionType, 'short_answer');
  assert.equal(e.answerKeyJson.modelAnswer, 'المبتدأ اسم مرفوع يُبدأ به الكلام.');
  assert.ok(e.rubricJson !== null);
});

test('QTI v2.1 security guards block XXE DOCTYPE/ENTITY, Zip Slip paths, and HTML/script injection', () => {
  assert.equal(isUnsafeZipEntryPath('../evil.xml'), true);
  assert.equal(isUnsafeZipEntryPath('/etc/passwd'), true);
  assert.equal(isUnsafeZipEntryPath('items/../../secret.xml'), true);
  assert.equal(isUnsafeZipEntryPath('items/q1.xml'), false);

  const xxeXml = `<?xml version="1.0"?>
  <!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
  <assessmentItem identifier="XXE"><itemBody><p>&xxe;</p></itemBody></assessmentItem>`;

  assert.throws(() => parseQti21AssessmentItemXml(xxeXml, 'xxe.xml'), /DOCTYPE\/ENTITY/);

  const zipSlipArchive = zipSync({
    '../escape.xml': strToU8('<assessmentItem identifier="X"></assessmentItem>'),
  });
  assert.throws(() => parseQti21ZipBuffer(zipSlipArchive), /Path Traversal/);

  const sanitized = sanitizeQtiText('<p>ما إعراب <b>الفاعل</b>؟<script>alert(1)</script></p>');
  assert.equal(sanitized, 'ما إعراب الفاعل؟');
  assert.ok(!sanitized.includes('<script'));
  assert.ok(!sanitized.includes('alert(1)'));
});
