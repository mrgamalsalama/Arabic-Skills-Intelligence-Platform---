import { XMLParser } from 'fast-xml-parser';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ErrorType, GradeBand, QuestionType } from './questions.ts';

export const QTI_MAX_ZIP_BYTES = 4 * 1024 * 1024; // 4 MB raw zip archive
export const QTI_MAX_FILES = 150;
export const QTI_MAX_SINGLE_FILE_BYTES = 512 * 1024; // 512 KB per decompressed entry
export const QTI_MAX_TOTAL_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB total decompressed
export const QTI_MAX_IMPORT_ITEMS = 80;

export interface ParsedQtiOptionDraft {
  optionKey: string;
  optionText: string;
  isCorrect: boolean;
  distractorErrorType: ErrorType | null;
  feedbackText: string | null;
  sortOrder: number;
}

export interface ParsedQtiQuestionDraft {
  sourceFile: string;
  qtiIdentifier: string;
  qtiTitle: string | null;
  questionText: string;
  questionType: QuestionType;
  difficultyLevel: number;
  gradeBand: GradeBand;
  expectedTimeSec: number;
  explanation: string;
  rationaleCorrect: string | null;
  expectedErrorType: ErrorType;
  commonWrongReasons: string[];
  hints: string[];
  answerKeyJson: Record<string, unknown>;
  rubricJson: Record<string, unknown> | null;
  options: ParsedQtiOptionDraft[];
  warnings: string[];
}

export interface QtiParseErrorItem {
  fileName: string;
  message: string;
}

export interface QtiZipParseResult {
  manifestTitle: string | null;
  totalXmlFilesScanned: number;
  items: ParsedQtiQuestionDraft[];
  warnings: string[];
  errors: QtiParseErrorItem[];
}

export interface QtiParseOptions {
  defaultDifficultyLevel?: number;
  defaultGradeBand?: GradeBand;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  textNodeName: '#text',
  processEntities: false,
  htmlEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
});

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function isUnsafeZipEntryPath(entryName: string): boolean {
  if (!entryName || entryName.length > 300) return true;
  if (entryName.includes('\0')) return true;
  if (entryName.startsWith('/') || entryName.startsWith('\\')) return true;
  if (/^[a-zA-Z]:/.test(entryName)) return true;
  const normalized = entryName.replace(/\\/g, '/');
  const segments = normalized.split('/');
  return segments.some((seg) => seg === '..');
}

function normalizeZipPath(pathStr: string): string {
  return pathStr
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+/g, '/')
    .trim();
}

export function decodeSafeXmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      if (!Number.isFinite(code) || code < 9 || code > 0x10ffff) return '';
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code < 9 || code > 0x10ffff) return '';
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    });
}

/**
 * Strips any raw XML/HTML markup safely to clean plain text (preserving Arabic diacritics & line breaks).
 */
export function sanitizeQtiText(raw: string): string {
  const withoutDangerous = raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const withBreaks = withoutDangerous
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|blockquote|h[1-6]|tr)>/gi, '\n')
    .replace(/<textEntryInteraction\b[^>]*\/?>(?:<\/textEntryInteraction>)?/gi, ' ____ ');

  const stripped = withBreaks.replace(/<[^>]+>/g, ' ');
  const decoded = decodeSafeXmlEntities(stripped);

  return decoded
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([،.؛؟!:])/g, '$1')
    .trim();
}

/**
 * Recursively collects plain text from a parsed fast-xml-parser node,
 * optionally skipping specific interaction tags when extracting question stems.
 */
function extractNodeText(
  node: unknown,
  options?: {
    skipKeys?: ReadonlySet<string>;
    replaceTextEntryWithBlank?: boolean;
  }
): string {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return sanitizeQtiText(String(node));
  }
  if (Array.isArray(node)) {
    return node
      .map((child) => extractNodeText(child, options))
      .filter((s) => s.length > 0)
      .join(' ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const parts: string[] = [];

    for (const [key, val] of Object.entries(obj)) {
      if (key.startsWith('@_')) continue;
      if (key === 'script' || key === 'style') continue;
      if (options?.replaceTextEntryWithBlank && key === 'textEntryInteraction') {
        parts.push('____');
        continue;
      }
      if (options?.skipKeys?.has(key)) continue;

      if (key === '#text') {
        const cleaned = sanitizeQtiText(String(val));
        if (cleaned) parts.push(cleaned);
      } else {
        const nested = extractNodeText(val, options);
        if (nested) parts.push(nested);
      }
    }

    return parts
      .join(' ')
      .replace(/\s+([،.؛؟!:])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  return '';
}

/**
 * Recursively searches for the first node(s) matching a QTI tag name inside a subtree.
 */
function findNodesByTag(node: unknown, targetTag: string, results: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (!node || typeof node !== 'object') return results;
  if (Array.isArray(node)) {
    for (const item of node) {
      findNodesByTag(item, targetTag, results);
    }
    return results;
  }
  const obj = node as Record<string, unknown>;
  for (const [key, val] of Object.entries(obj)) {
    if (key.startsWith('@_') || key === '#text') continue;
    if (key === targetTag) {
      for (const match of toArray(val)) {
        if (match && typeof match === 'object') {
          results.push(match as Record<string, unknown>);
        } else {
          results.push({ '#text': String(match ?? '') });
        }
      }
    } else {
      findNodesByTag(val, targetTag, results);
    }
  }
  return results;
}

interface ParsedResponseDecl {
  identifier: string;
  cardinality: string;
  correctValues: string[];
  mappedValues: Array<{ key: string; score: number }>;
}

function parseResponseDeclarations(itemNode: Record<string, unknown>): Map<string, ParsedResponseDecl> {
  const map = new Map<string, ParsedResponseDecl>();
  const decls = toArray(itemNode.responseDeclaration as Record<string, unknown> | Record<string, unknown>[]);

  for (const decl of decls) {
    if (!decl || typeof decl !== 'object') continue;
    const identifier = String(decl['@_identifier'] ?? 'RESPONSE').trim() || 'RESPONSE';
    const cardinality = String(decl['@_cardinality'] ?? 'single').trim().toLowerCase();

    const correctValues: string[] = [];
    const correctResp = decl.correctResponse as Record<string, unknown> | undefined;
    if (correctResp && typeof correctResp === 'object') {
      for (const v of toArray(correctResp.value)) {
        const text = extractNodeText(v);
        if (text) correctValues.push(text);
      }
    }

    const mappedValues: Array<{ key: string; score: number }> = [];
    const mapping = decl.mapping as Record<string, unknown> | undefined;
    if (mapping && typeof mapping === 'object') {
      for (const entry of toArray(mapping.mapEntry as Record<string, unknown> | Record<string, unknown>[])) {
        if (!entry || typeof entry !== 'object') continue;
        const mapKey = sanitizeQtiText(String(entry['@_mapKey'] ?? ''));
        const score = Number(entry['@_mappedValue'] ?? 0);
        if (mapKey) {
          mappedValues.push({ key: mapKey, score: Number.isFinite(score) ? score : 0 });
        }
      }
    }

    map.set(identifier, { identifier, cardinality, correctValues, mappedValues });
  }

  return map;
}

function isBooleanChoicePair(choices: Array<{ text: string }>): boolean {
  if (choices.length !== 2) return false;
  const norm = choices.map((c) => c.text.replace(/[\u064B-\u065F\u0670]/g, '').trim().toLowerCase());
  const trueWords = new Set(['صح', 'صواب', 'صحيحة', 'صحيح', 'نعم', 'true']);
  const falseWords = new Set(['خطأ', 'خطا', 'خاطئة', 'خاطئ', 'لا', 'false']);
  const hasTrue = norm.some((w) => trueWords.has(w));
  const hasFalse = norm.some((w) => falseWords.has(w));
  return hasTrue && hasFalse;
}

function isTrueLabel(text: string): boolean {
  const norm = text.replace(/[\u064B-\u065F\u0670]/g, '').trim().toLowerCase();
  return new Set(['صح', 'صواب', 'صحيحة', 'صحيح', 'نعم', 'true']).has(norm);
}

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function extractFeedbackExplanation(itemNode: Record<string, unknown>): string | null {
  const feedbacks: string[] = [];
  for (const modal of toArray(itemNode.modalFeedback)) {
    const txt = extractNodeText(modal);
    if (txt) feedbacks.push(txt);
  }
  const itemBody = itemNode.itemBody;
  if (itemBody) {
    for (const block of findNodesByTag(itemBody, 'feedbackBlock')) {
      const txt = extractNodeText(block);
      if (txt) feedbacks.push(txt);
    }
  }
  const joined = feedbacks.join(' ').trim();
  return joined.length >= 6 ? joined.slice(0, 1800) : null;
}

function assertSafeXmlContent(xmlText: string, fileName: string): void {
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error(
      `تم رفض الملف (${fileName}) لأسباب أمنية لاحتوائه على تعريفات XML غير مسموحة (DOCTYPE/ENTITY).`
    );
  }
}

export function parseQti21AssessmentItemXml(
  xmlText: string,
  sourceFile: string,
  options?: QtiParseOptions
): ParsedQtiQuestionDraft {
  assertSafeXmlContent(xmlText, sourceFile);

  const defaultDifficulty = Math.min(5, Math.max(1, Math.round(options?.defaultDifficultyLevel ?? 2)));
  const defaultGradeBand: GradeBand = options?.defaultGradeBand ?? '4-6';

  const parsed = xmlParser.parse(xmlText) as Record<string, unknown>;
  const itemNode = parsed.assessmentItem as Record<string, unknown> | undefined;
  if (!itemNode || typeof itemNode !== 'object') {
    throw new Error('الملف لا يحتوي على عنصر QTI v2.1 قياسي (<assessmentItem>).');
  }

  const qtiIdentifier = sanitizeQtiText(String(itemNode['@_identifier'] ?? sourceFile)) || sourceFile;
  const qtiTitle = sanitizeQtiText(String(itemNode['@_title'] ?? '')) || null;
  const responseDecls = parseResponseDeclarations(itemNode);
  const itemBody = itemNode.itemBody as Record<string, unknown> | undefined;

  if (!itemBody || typeof itemBody !== 'object') {
    throw new Error('عنصر QTI لا يحتوي على جسم السؤال (<itemBody>).');
  }

  const feedbackExplanation = extractFeedbackExplanation(itemNode);
  const warnings: string[] = [];

  const choiceInteractions = findNodesByTag(itemBody, 'choiceInteraction');
  const textEntryInteractions = findNodesByTag(itemBody, 'textEntryInteraction');
  const matchInteractions = findNodesByTag(itemBody, 'matchInteraction');
  const orderInteractions = findNodesByTag(itemBody, 'orderInteraction');
  const extendedTextInteractions = findNodesByTag(itemBody, 'extendedTextInteraction');

  const interactionSkipKeys = new Set([
    'choiceInteraction',
    'matchInteraction',
    'orderInteraction',
    'extendedTextInteraction',
    'feedbackBlock',
    'feedbackInline',
  ]);

  const bodyStem = extractNodeText(itemBody, {
    skipKeys: interactionSkipKeys,
    replaceTextEntryWithBlank: true,
  });

  // 1. choiceInteraction -> mcq or true_false
  if (choiceInteractions.length > 0) {
    const interaction = choiceInteractions[0];
    const respId = String(interaction['@_responseIdentifier'] ?? 'RESPONSE').trim() || 'RESPONSE';
    const promptText = extractNodeText(interaction.prompt);
    const questionText = [bodyStem, promptText]
      .filter((part, idx, arr) => part.length > 0 && (idx === 0 || !arr[0].includes(part)))
      .join('\n')
      .trim() || qtiTitle || '';

    if (questionText.length < 8) {
      throw new Error('نص السؤال في choiceInteraction قصير جدًا (أقل من ٨ أحرف).');
    }

    const rawChoices = toArray(
      interaction.simpleChoice as Record<string, unknown> | Record<string, unknown>[]
    )
      .map((choice, idx) => ({
        qtiId: String(choice?.['@_identifier'] ?? `CHOICE_${idx + 1}`).trim(),
        text: extractNodeText(choice, { skipKeys: new Set(['feedbackInline', 'feedbackBlock']) }),
        feedback: extractNodeText(choice?.feedbackInline ?? choice?.feedbackBlock) || null,
      }))
      .filter((c) => c.text.length > 0);

    if (rawChoices.length < 2) {
      throw new Error('سؤال الاختيار يجب أن يحتوي على خيارين نصيين على الأقل.');
    }

    const decl = responseDecls.get(respId) ?? responseDecls.values().next().value;
    let correctIds = decl?.correctValues ?? [];
    if (correctIds.length === 0 && decl?.mappedValues.length) {
      const positive = decl.mappedValues.filter((m) => m.score > 0).sort((a, b) => b.score - a.score);
      if (positive.length > 0) correctIds = [positive[0].key];
    }

    if (correctIds.length > 1) {
      warnings.push(
        'السؤال في ملف QTI يقبل أكثر من إجابة صحيحة؛ تم اعتماد أول إجابة صحيحة للمراجعة التربوية.'
      );
    }

    const primaryCorrectId = correctIds[0] ?? null;
    const isTrueFalse = isBooleanChoicePair(rawChoices);
    const questionType: QuestionType = isTrueFalse ? 'true_false' : 'mcq';

    const mappedOptions: ParsedQtiOptionDraft[] = rawChoices.slice(0, 8).map((c, idx) => {
      const optionKey = isTrueFalse
        ? isTrueLabel(c.text)
          ? 'TRUE'
          : 'FALSE'
        : OPTION_KEYS[idx] ?? `O${idx + 1}`;
      const isCorrect = primaryCorrectId !== null && c.qtiId === primaryCorrectId;
      return {
        optionKey,
        optionText: c.text.slice(0, 400),
        isCorrect,
        distractorErrorType: isCorrect ? null : 'concept_misunderstanding',
        feedbackText: c.feedback ? c.feedback.slice(0, 400) : null,
        sortOrder: idx + 1,
      };
    });

    if (!mappedOptions.some((o) => o.isCorrect)) {
      mappedOptions[0].isCorrect = true;
      mappedOptions[0].distractorErrorType = null;
      warnings.push(
        'لم يُعثر على مفتاح إجابة مطابق في ملف QTI؛ تم تعيين الخيار الأول مؤقتًا ويلزم التحقق منه قبل الاعتماد.'
      );
    }

    const correctOpt = mappedOptions.find((o) => o.isCorrect) ?? mappedOptions[0];

    return {
      sourceFile,
      qtiIdentifier,
      qtiTitle,
      questionText: questionText.slice(0, 2500),
      questionType,
      difficultyLevel: defaultDifficulty,
      gradeBand: defaultGradeBand,
      expectedTimeSec: isTrueFalse ? 30 : 45,
      explanation:
        feedbackExplanation ??
        `الإجابة الصحيحة هي «${correctOpt.optionText}» وفق معطيات ملف QTI المستورد.`,
      rationaleCorrect: `الخيار الصحيح: ${correctOpt.optionText}`,
      expectedErrorType: 'concept_misunderstanding',
      commonWrongReasons: [],
      hints: [],
      answerKeyJson: { correctOptionKey: correctOpt.optionKey },
      rubricJson: null,
      options: mappedOptions,
      warnings,
    };
  }

  // 2. textEntryInteraction -> fill_blank
  if (textEntryInteractions.length > 0) {
    const interaction = textEntryInteractions[0];
    const respId = String(interaction['@_responseIdentifier'] ?? 'RESPONSE').trim() || 'RESPONSE';
    const decl = responseDecls.get(respId) ?? responseDecls.values().next().value;

    const acceptedSet = new Set<string>();
    for (const v of decl?.correctValues ?? []) {
      const clean = sanitizeQtiText(v);
      if (clean) acceptedSet.add(clean);
    }
    for (const m of decl?.mappedValues ?? []) {
      if (m.score > 0) {
        const clean = sanitizeQtiText(m.key);
        if (clean) acceptedSet.add(clean);
      }
    }

    const acceptedAnswers = Array.from(acceptedSet).slice(0, 10);
    if (acceptedAnswers.length === 0) {
      throw new Error('سؤال إكمال الفراغ (textEntryInteraction) لا يحتوي على إجابات مقبولة في correctResponse.');
    }

    const stemText = bodyStem || qtiTitle || '';
    const questionText = stemText.includes('____') ? stemText : `${stemText} ____`.trim();
    if (questionText.length < 8) {
      throw new Error('نص سؤال إكمال الفراغ قصير جدًا.');
    }

    return {
      sourceFile,
      qtiIdentifier,
      qtiTitle,
      questionText: questionText.slice(0, 2500),
      questionType: 'fill_blank',
      difficultyLevel: defaultDifficulty,
      gradeBand: defaultGradeBand,
      expectedTimeSec: 45,
      explanation:
        feedbackExplanation ??
        `الإجابة الصحيحة لإكمال الفراغ هي: «${acceptedAnswers[0]}».`,
      rationaleCorrect: `الإجابة المقبولة: ${acceptedAnswers.join(' / ')}`,
      expectedErrorType: 'orthographic_linguistic_error',
      commonWrongReasons: [],
      hints: [],
      answerKeyJson: {
        acceptedAnswers,
        strictOrthography: false,
      },
      rubricJson: null,
      options: [],
      warnings,
    };
  }

  // 3. matchInteraction -> matching
  if (matchInteractions.length > 0) {
    const interaction = matchInteractions[0];
    const respId = String(interaction['@_responseIdentifier'] ?? 'RESPONSE').trim() || 'RESPONSE';
    const promptText = extractNodeText(interaction.prompt);
    const questionText =
      [bodyStem, promptText].filter(Boolean).join('\n').trim() ||
      qtiTitle ||
      'صل كل عنصر في العمود الأول بما يناسبه في العمود الثاني.';

    const matchSets = toArray(
      interaction.simpleMatchSet as Record<string, unknown> | Record<string, unknown>[]
    );
    if (matchSets.length < 2) {
      throw new Error('سؤال التوصيل (matchInteraction) يجب أن يحتوي على مجموعتي مطابقة (simpleMatchSet).');
    }

    const leftChoices = toArray(
      matchSets[0]?.simpleAssociableChoice as Record<string, unknown> | Record<string, unknown>[]
    )
      .map((c, idx) => ({
        qtiId: String(c?.['@_identifier'] ?? `L${idx + 1}`).trim(),
        key: `L${idx + 1}`,
        text: extractNodeText(c),
      }))
      .filter((c) => c.text.length > 0);

    const rightChoices = toArray(
      matchSets[1]?.simpleAssociableChoice as Record<string, unknown> | Record<string, unknown>[]
    )
      .map((c, idx) => ({
        qtiId: String(c?.['@_identifier'] ?? `R${idx + 1}`).trim(),
        key: `R${idx + 1}`,
        text: extractNodeText(c),
      }))
      .filter((c) => c.text.length > 0);

    if (leftChoices.length < 2 || rightChoices.length < 2) {
      throw new Error('سؤال التوصيل يجب أن يحتوي على عنصرين على الأقل في كل عمود.');
    }

    const leftByQtiId = new Map(leftChoices.map((l) => [l.qtiId, l.key]));
    const rightByQtiId = new Map(rightChoices.map((r) => [r.qtiId, r.key]));
    const decl = responseDecls.get(respId) ?? responseDecls.values().next().value;

    const correctPairs: Record<string, string> = {};
    for (const pairStr of decl?.correctValues ?? []) {
      const parts = pairStr.trim().split(/\s+/);
      if (parts.length >= 2) {
        const lk = leftByQtiId.get(parts[0]);
        const rk = rightByQtiId.get(parts[1]);
        if (lk && rk) correctPairs[lk] = rk;
      }
    }

    if (Object.keys(correctPairs).length === 0) {
      leftChoices.forEach((l, idx) => {
        if (rightChoices[idx]) correctPairs[l.key] = rightChoices[idx].key;
      });
      warnings.push('لم تُحدد أزواج التوصيل الصحيحة في ملف QTI؛ تم افتراض الترتيب المتقابل للمراجعة.');
    }

    return {
      sourceFile,
      qtiIdentifier,
      qtiTitle,
      questionText: questionText.slice(0, 2500),
      questionType: 'matching',
      difficultyLevel: defaultDifficulty,
      gradeBand: defaultGradeBand,
      expectedTimeSec: 60,
      explanation:
        feedbackExplanation ??
        'تمت مطابقة عناصر العمود الأول بما يناسبها لغويًا في العمود الثاني.',
      rationaleCorrect: null,
      expectedErrorType: 'discrimination_error',
      commonWrongReasons: [],
      hints: [],
      answerKeyJson: {
        leftItems: leftChoices.map((l) => ({ key: l.key, text: l.text })),
        rightItems: rightChoices.map((r) => ({ key: r.key, text: r.text })),
        correctPairs,
      },
      rubricJson: null,
      options: [],
      warnings,
    };
  }

  // 4. orderInteraction -> ordering
  if (orderInteractions.length > 0) {
    const interaction = orderInteractions[0];
    const respId = String(interaction['@_responseIdentifier'] ?? 'RESPONSE').trim() || 'RESPONSE';
    const promptText = extractNodeText(interaction.prompt);
    const questionText =
      [bodyStem, promptText].filter(Boolean).join('\n').trim() ||
      qtiTitle ||
      'رتّب العناصر التالية بالتسلسل الصحيح.';

    const rawChoices = toArray(
      interaction.simpleChoice as Record<string, unknown> | Record<string, unknown>[]
    )
      .map((c, idx) => ({
        qtiId: String(c?.['@_identifier'] ?? `${idx + 1}`).trim(),
        key: String(idx + 1),
        text: extractNodeText(c),
      }))
      .filter((c) => c.text.length > 0);

    if (rawChoices.length < 2) {
      throw new Error('سؤال الترتيب (orderInteraction) يجب أن يحتوي على عنصرين على الأقل.');
    }

    const keyByQtiId = new Map(rawChoices.map((c) => [c.qtiId, c.key]));
    const decl = responseDecls.get(respId) ?? responseDecls.values().next().value;
    const mappedOrder = (decl?.correctValues ?? [])
      .map((id) => keyByQtiId.get(id))
      .filter((k): k is string => Boolean(k));

    const correctOrder =
      mappedOrder.length === rawChoices.length ? mappedOrder : rawChoices.map((c) => c.key);
    if (mappedOrder.length !== rawChoices.length) {
      warnings.push('تسلسل الإجابة في orderInteraction غير مكتمل؛ تم اعتماد الترتيب الافتراضي للمراجعة.');
    }

    return {
      sourceFile,
      qtiIdentifier,
      qtiTitle,
      questionText: questionText.slice(0, 2500),
      questionType: 'ordering',
      difficultyLevel: defaultDifficulty,
      gradeBand: defaultGradeBand,
      expectedTimeSec: 60,
      explanation:
        feedbackExplanation ?? 'يعتمد الترتيب الصحيح على التسلسل اللغوي والمنطقي للعناصر.',
      rationaleCorrect: null,
      expectedErrorType: 'rule_application',
      commonWrongReasons: [],
      hints: [],
      answerKeyJson: { correctOrder },
      rubricJson: null,
      options: rawChoices.map((c, idx) => ({
        optionKey: c.key,
        optionText: c.text.slice(0, 400),
        isCorrect: false,
        distractorErrorType: null,
        feedbackText: null,
        sortOrder: idx + 1,
      })),
      warnings,
    };
  }

  // 5. extendedTextInteraction -> short_answer
  if (extendedTextInteractions.length > 0) {
    const interaction = extendedTextInteractions[0];
    const respId = String(interaction['@_responseIdentifier'] ?? 'RESPONSE').trim() || 'RESPONSE';
    const promptText = extractNodeText(interaction.prompt);
    const questionText = [bodyStem, promptText].filter(Boolean).join('\n').trim() || qtiTitle || '';

    if (questionText.length < 8) {
      throw new Error('نص سؤال الإجابة القصيرة (extendedTextInteraction) قصير جدًا.');
    }

    const decl = responseDecls.get(respId) ?? responseDecls.values().next().value;
    const modelAnswer =
      decl?.correctValues.join(' ').trim() ||
      feedbackExplanation ||
      'تُقيَّم إجابة الطالب وفق وضوح الفكرة وسلامة اللغة العربية وتوظيف القاعدة المطلوبة.';

    return {
      sourceFile,
      qtiIdentifier,
      qtiTitle,
      questionText: questionText.slice(0, 2500),
      questionType: 'short_answer',
      difficultyLevel: defaultDifficulty,
      gradeBand: defaultGradeBand,
      expectedTimeSec: 90,
      explanation:
        feedbackExplanation ??
        'سؤال إجابة قصيرة مستورد من QTI v2.1 يُقيَّم وفق معايير Rubric ومراجعة المعلم.',
      rationaleCorrect: modelAnswer.slice(0, 1500),
      expectedErrorType: 'inference_error',
      commonWrongReasons: [],
      hints: [],
      answerKeyJson: { modelAnswer },
      rubricJson: {
        maxScore: 100,
        passingScore: 70,
        requiresHumanReview: true,
        criteria: [
          {
            name: 'صحة الفكرة والمضمون اللغوي',
            description: 'استيفاء المطلوب بدقة لغوية وارتباط بالمهارة.',
            maxPoints: 50,
          },
          {
            name: 'سلامة التعبير وتوظيف القاعدة',
            description: 'صحة الإملاء والنحو ووضوح الصياغة العربية.',
            maxPoints: 50,
          },
        ],
      },
      options: [],
      warnings,
    };
  }

  throw new Error(
    'لم يُعثر على نوع تفاعل QTI v2.1 مدعوم داخل الملف (يدعم: choiceInteraction، textEntryInteraction، matchInteraction، orderInteraction، extendedTextInteraction).'
  );
}

function extractManifestInfo(manifestXml: string): {
  title: string | null;
  itemHrefs: string[];
} {
  assertSafeXmlContent(manifestXml, 'imsmanifest.xml');
  const parsed = xmlParser.parse(manifestXml) as Record<string, unknown>;
  const manifest = parsed.manifest as Record<string, unknown> | undefined;
  if (!manifest || typeof manifest !== 'object') {
    return { title: null, itemHrefs: [] };
  }

  let title: string | null = null;
  const titles = findNodesByTag(manifest.metadata ?? manifest.organizations, 'title');
  if (titles.length > 0) {
    title = extractNodeText(titles[0]) || null;
  }

  const itemHrefs: string[] = [];
  const resources = findNodesByTag(manifest.resources, 'resource');
  for (const res of resources) {
    const type = String(res['@_type'] ?? '').toLowerCase();
    const href = String(res['@_href'] ?? '').trim();
    const isQtiItem =
      type.includes('imsqti_item') ||
      type.includes('imsqti_xmlv2p1') ||
      (!type.includes('imsqti_test') && href.toLowerCase().endsWith('.xml'));

    if (isQtiItem && href) {
      itemHrefs.push(normalizeZipPath(href));
    } else if (isQtiItem) {
      const files = toArray(res.file as Record<string, unknown> | Record<string, unknown>[]);
      for (const f of files) {
        const fHref = String(f?.['@_href'] ?? '').trim();
        if (fHref.toLowerCase().endsWith('.xml')) {
          itemHrefs.push(normalizeZipPath(fHref));
        }
      }
    }
  }

  return { title, itemHrefs };
}

/**
 * Safely parses an IMS QTI v2.1 .zip archive entirely in memory with strict
 * Zip-Bomb, Zip-Slip, XXE, and HTML-sanitization guards.
 */
export function parseQti21ZipBuffer(
  zipBytes: Uint8Array,
  options?: QtiParseOptions
): QtiZipParseResult {
  if (!(zipBytes instanceof Uint8Array) || zipBytes.byteLength === 0) {
    throw new Error('ملف الحزمة (.zip) فارغ أو غير صالح.');
  }
  if (zipBytes.byteLength > QTI_MAX_ZIP_BYTES) {
    throw new Error('حجم ملف QTI يتجاوز الحد الأقصى المسموح به (٤ ميجابايت).');
  }

  let inspectedFiles = 0;
  let estimatedTotalUncompressed = 0;
  const unsafePaths: string[] = [];
  let exceededLimitsReason: string | null = null;

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zipBytes, {
      filter(file) {
        if (file.name.endsWith('/')) return false;
        inspectedFiles += 1;
        if (inspectedFiles > QTI_MAX_FILES) {
          exceededLimitsReason = `تحتوي الحزمة على عدد ملفات يتجاوز الحد المسموح (${QTI_MAX_FILES} ملفًا).`;
          return false;
        }
        if (isUnsafeZipEntryPath(file.name)) {
          unsafePaths.push(file.name);
          return false;
        }
        if (file.originalSize > QTI_MAX_SINGLE_FILE_BYTES) {
          exceededLimitsReason = `يتجاوز أحد الملفات داخل الحزمة (${file.name}) الحد الأقصى المسموح لحجم الملف الواحد (٥١٢ كيلوبايت).`;
          return false;
        }
        estimatedTotalUncompressed += file.originalSize;
        if (estimatedTotalUncompressed > QTI_MAX_TOTAL_UNCOMPRESSED_BYTES) {
          exceededLimitsReason = 'الحجم الكلي للملفات بعد فك الضغط يتجاوز الحد الآمن (١٠ ميجابايت).';
          return false;
        }
        return file.name.toLowerCase().endsWith('.xml');
      },
    });
  } catch (err) {
    throw new Error('تعذّر قراءة ملف الحزمة؛ تأكد من أنه ملف ZIP صالح بصيغة QTI v2.1.', {
      cause: err,
    });
  }

  if (unsafePaths.length > 0) {
    throw new Error('تم رفض الحزمة لاحتوائها على مسارات ملفات غير آمنة (Path Traversal).');
  }
  if (exceededLimitsReason) {
    throw new Error(exceededLimitsReason);
  }

  // Re-verify actual decompressed bytes after extraction
  let actualTotalBytes = 0;
  const normalizedEntries = new Map<string, Uint8Array>();
  for (const [rawPath, bytes] of Object.entries(entries)) {
    if (bytes.byteLength > QTI_MAX_SINGLE_FILE_BYTES) {
      throw new Error(`يتجاوز الملف (${rawPath}) الحد الأقصى الآمن بعد فك الضغط.`);
    }
    actualTotalBytes += bytes.byteLength;
    if (actualTotalBytes > QTI_MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('الحجم الفعلي للملفات بعد فك الضغط يتجاوز الحد الآمن (١٠ ميجابايت).');
    }
    normalizedEntries.set(normalizeZipPath(rawPath), bytes);
  }

  const warnings: string[] = [];
  const errors: QtiParseErrorItem[] = [];
  let manifestTitle: string | null = null;
  let orderedItemPaths: string[] = [];

  // Locate imsmanifest.xml (at root or nested inside single top folder)
  const manifestPath = Array.from(normalizedEntries.keys()).find(
    (p) => p.toLowerCase() === 'imsmanifest.xml' || p.toLowerCase().endsWith('/imsmanifest.xml')
  );

  if (manifestPath) {
    const manifestDir = manifestPath.includes('/')
      ? manifestPath.slice(0, manifestPath.lastIndexOf('/') + 1)
      : '';
    try {
      const manifestXml = strFromU8(normalizedEntries.get(manifestPath)!);
      const manifestInfo = extractManifestInfo(manifestXml);
      manifestTitle = manifestInfo.title;
      for (const href of manifestInfo.itemHrefs) {
        const directMatch = normalizedEntries.has(href)
          ? href
          : normalizedEntries.has(`${manifestDir}${href}`)
          ? `${manifestDir}${href}`
          : null;
        if (directMatch && !orderedItemPaths.includes(directMatch)) {
          orderedItemPaths.push(directMatch);
        }
      }
    } catch (err) {
      errors.push({
        fileName: manifestPath,
        message: err instanceof Error ? err.message : 'تعذّر قراءة ملف imsmanifest.xml.',
      });
    }
  } else {
    warnings.push(
      'لم يُعثر على ملف imsmanifest.xml؛ تم فحص ملفات XML التي تحتوي على عناصر QTI تلقائيًا.'
    );
  }

  // Fallback: scan all non-manifest XML files containing <assessmentItem
  if (orderedItemPaths.length === 0) {
    orderedItemPaths = Array.from(normalizedEntries.keys())
      .filter((p) => p !== manifestPath && p.toLowerCase().endsWith('.xml'))
      .sort((a, b) => a.localeCompare(b));
  }

  const items: ParsedQtiQuestionDraft[] = [];
  let scannedCount = 0;

  for (const filePath of orderedItemPaths) {
    const bytes = normalizedEntries.get(filePath);
    if (!bytes) continue;
    const xmlText = strFromU8(bytes);

    if (!/<\s*(?:[a-zA-Z0-9_-]+:)?assessmentItem\b/i.test(xmlText)) {
      continue;
    }

    scannedCount += 1;
    if (items.length >= QTI_MAX_IMPORT_ITEMS) {
      warnings.push(
        `تم التوقف عند الحد الأقصى للاستيراد في الدفعة الواحدة (${QTI_MAX_IMPORT_ITEMS} سؤالاً).`
      );
      break;
    }

    try {
      const draft = parseQti21AssessmentItemXml(xmlText, filePath, options);
      items.push(draft);
    } catch (err) {
      errors.push({
        fileName: filePath,
        message: err instanceof Error ? err.message : 'تعذّر تحليل عنصر QTI داخل الملف.',
      });
    }
  }

  if (items.length === 0 && errors.length === 0) {
    errors.push({
      fileName: 'archive.zip',
      message:
        'لم يُعثر على أي أسئلة بصيغة QTI v2.1 (<assessmentItem>) داخل الملف المضغوط.',
    });
  }

  return {
    manifestTitle,
    totalXmlFilesScanned: scannedCount,
    items,
    warnings,
    errors,
  };
}

/**
 * Generates a ready-to-import, standards-compliant Arabic IMS QTI v2.1 .zip sample package
 * containing imsmanifest.xml + 3 Arabic assessment items (MCQ, True/False, Fill-in-the-Blank).
 */
export function buildSampleQti21ZipBytes(meta?: {
  unitTitle?: string;
  skillTitle?: string;
}): Uint8Array {
  const packageTitle =
    meta?.unitTitle || meta?.skillTitle || 'حزمة أسئلة عربية نموذجية بصيغة QTI v2.1';

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
          xmlns:imsqti="http://www.imsglobal.org/xsd/imsqti_v2p1"
          identifier="ARABIC_SKILLS_QTI21_SAMPLE">
  <metadata>
    <schema>IMS Content</schema>
    <schemaversion>1.1.3</schemaversion>
    <title>${packageTitle.replace(/[<>&]/g, '')}</title>
  </metadata>
  <organizations/>
  <resources>
    <resource identifier="RES_Q1" type="imsqti_item_xmlv2p1" href="items/q1_mcq.xml">
      <file href="items/q1_mcq.xml"/>
    </resource>
    <resource identifier="RES_Q2" type="imsqti_item_xmlv2p1" href="items/q2_true_false.xml">
      <file href="items/q2_true_false.xml"/>
    </resource>
    <resource identifier="RES_Q3" type="imsqti_item_xmlv2p1" href="items/q3_fill_blank.xml">
      <file href="items/q3_fill_blank.xml"/>
    </resource>
  </resources>
</manifest>`;

  const q1McqXml = `<?xml version="1.0" encoding="UTF-8"?>
<assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1"
                identifier="AR_QTI_MCQ_01"
                title="تحديد الفاعل وعلامة رفعه"
                adaptive="false"
                timeDependent="false">
  <responseDeclaration identifier="RESPONSE" cardinality="single" baseType="identifier">
    <correctResponse>
      <value>CHOICE_B</value>
    </correctResponse>
  </responseDeclaration>
  <itemBody>
    <p>في جملة: «أنجزَ المهندسانِ المشروعَ بإتقانٍ»، ما الفاعل وما علامة رفعه؟</p>
    <choiceInteraction responseIdentifier="RESPONSE" shuffle="false" maxChoices="1">
      <prompt>اختر الإجابة الصحيحة:</prompt>
      <simpleChoice identifier="CHOICE_A">المشروعَ — وعلامة رفعه الفتحة</simpleChoice>
      <simpleChoice identifier="CHOICE_B">المهندسانِ — وعلامة رفعه الألف لأنه مثنى</simpleChoice>
      <simpleChoice identifier="CHOICE_C">أنجزَ — وعلامة رفعه الضمة</simpleChoice>
      <simpleChoice identifier="CHOICE_D">إتقانٍ — وعلامة رفعه الكسرة</simpleChoice>
    </choiceInteraction>
  </itemBody>
  <modalFeedback outcomeIdentifier="FEEDBACK" identifier="EXPLAIN" showHide="show">
    «المهندسانِ» هو مَن قام بفعل الإنجاز، ولأنه مثنى فإن علامة رفعه الألف نيابةً عن الضمة.
  </modalFeedback>
</assessmentItem>`;

  const q2TrueFalseXml = `<?xml version="1.0" encoding="UTF-8"?>
<assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1"
                identifier="AR_QTI_TF_02"
                title="قاعدة كتابة همزة الوصل في أمر الثلاثي"
                adaptive="false"
                timeDependent="false">
  <responseDeclaration identifier="RESPONSE" cardinality="single" baseType="identifier">
    <correctResponse>
      <value>TRUE_CHOICE</value>
    </correctResponse>
  </responseDeclaration>
  <itemBody>
    <p>تُكتب همزة فعل الأمر من الفعل الثلاثي مثل «اكتبْ» و«اقرأْ» همزة وصلٍ دائمًا.</p>
    <choiceInteraction responseIdentifier="RESPONSE" shuffle="false" maxChoices="1">
      <simpleChoice identifier="TRUE_CHOICE">صحيحة</simpleChoice>
      <simpleChoice identifier="FALSE_CHOICE">خاطئة</simpleChoice>
    </choiceInteraction>
  </itemBody>
  <modalFeedback outcomeIdentifier="FEEDBACK" identifier="EXPLAIN" showHide="show">
    أمر الفعل الثلاثي المبدوء بهمزة مثل (كتب -> اكتب، قرأ -> اقرأ) همزته همزة وصلٍ قياسية.
  </modalFeedback>
</assessmentItem>`;

  const q3FillBlankXml = `<?xml version="1.0" encoding="UTF-8"?>
<assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1"
                identifier="AR_QTI_FIB_03"
                title="إكمال الجملة باسم مرفوع"
                adaptive="false"
                timeDependent="false">
  <responseDeclaration identifier="RESPONSE" cardinality="single" baseType="string">
    <correctResponse>
      <value>المعلمون</value>
      <value>المعلمونَ</value>
    </correctResponse>
  </responseDeclaration>
  <itemBody>
    <p>أكمل الفراغ بجمع مذكر سالم مناسب ليكون فاعلاً مرفوعًا: يشرحُ <textEntryInteraction responseIdentifier="RESPONSE" expectedLength="15"/> الدرسَ بوضوحٍ.</p>
  </itemBody>
  <modalFeedback outcomeIdentifier="FEEDBACK" identifier="EXPLAIN" showHide="show">
    يُرفع جمع المذكر السالم بالواو نيابةً عن الضمة عندما يقع فاعلاً، فنقول: «يشرحُ المعلمون الدرسَ».
  </modalFeedback>
</assessmentItem>`;

  return zipSync(
    {
      'imsmanifest.xml': strToU8(manifestXml),
      'items/q1_mcq.xml': strToU8(q1McqXml),
      'items/q2_true_false.xml': strToU8(q2TrueFalseXml),
      'items/q3_fill_blank.xml': strToU8(q3FillBlankXml),
    },
    { level: 6 }
  );
}
