import { asc, eq, inArray } from 'drizzle-orm';
import { db, pool } from '../src/db/index.ts';
import { questions, skills, skillUnits, subjects } from '../src/db/schema.ts';
import {
  auditSkillQuestionsQa,
  generateStagedSkillBatch,
} from '../src/repositories/bankDepthRepository.ts';
import {
  computeSkillMatrixGap,
  resolveProductionStageForUnit,
  TARGET_QUESTIONS_PER_SKILL,
} from '../src/shared/questionBankQa.ts';

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {};
  for (const raw of argv) {
    if (raw.startsWith('--')) {
      const idx = raw.indexOf('=');
      if (idx > 2) {
        args[raw.slice(2, idx)] = raw.slice(idx + 1);
      } else {
        args[raw.slice(2)] = 'true';
      }
    }
  }
  return {
    stage: args.stage || 'stage_1_reading_spelling',
    units: args.units ? args.units.split(',').map((s) => s.trim()).filter(Boolean) : [],
    concurrency: Math.max(1, Math.min(8, Number(args.concurrency || 4))),
    batchSize: Math.max(4, Math.min(8, Number(args.batchSize || 8))),
    maxRoundsPerSkill: Math.max(1, Math.min(5, Number(args.maxRounds || 4))),
    actorUserId: Number(args.actorUserId || 1),
  };
}

async function processSkillToTarget(params: {
  skillId: number;
  skillCode: string;
  skillTitle: string;
  batchSize: number;
  maxRounds: number;
  actorUserId: number;
}): Promise<{
  skillCode: string;
  created: number;
  qaPassed: number;
  dupRejected: number;
  finalActiveCount: number;
  errors: string[];
}> {
  const { skillId, skillCode, batchSize, maxRounds, actorUserId } = params;
  let created = 0;
  let qaPassed = 0;
  let dupRejected = 0;
  const errors: string[] = [];

  // Ensure baseline questions have fingerprints & QA reports
  await auditSkillQuestionsQa(skillId);

  for (let round = 1; round <= maxRounds; round += 1) {
    const existing = await db
      .select({
        questionType: questions.questionType,
        difficultyLevel: questions.difficultyLevel,
        reviewStatus: questions.reviewStatus,
        publishStatus: questions.publishStatus,
      })
      .from(questions)
      .where(eq(questions.skillId, skillId));

    const gap = computeSkillMatrixGap(existing, {
      batchSize,
      targetTotal: TARGET_QUESTIONS_PER_SKILL,
    });

    if (gap.nextBatchSlots.length === 0) {
      return {
        skillCode,
        created,
        qaPassed,
        dupRejected,
        finalActiveCount: gap.currentApprovedCount + gap.currentPendingCount,
        errors,
      };
    }

    try {
      const res = await generateStagedSkillBatch({
        skillId,
        batchSize: Math.min(batchSize, gap.nextBatchSlots.length),
        actorUserId,
        actorRole: 'platform_super_admin',
      });
      created += res.createdCount;
      qaPassed += res.qaPassedCount;
      dupRejected += res.duplicateRejectedCount;

      if (res.createdCount === 0) {
        // Avoid spinning if a round produced zero unique items
        break;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`round ${round}: ${msg}`);
      // Brief pause before retrying next round on transient error
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  const finalRows = await db
    .select({
      reviewStatus: questions.reviewStatus,
      publishStatus: questions.publishStatus,
    })
    .from(questions)
    .where(eq(questions.skillId, skillId));

  const finalActiveCount = finalRows.filter(
    (q) =>
      (q.reviewStatus === 'approved' && q.publishStatus === 'published') ||
      q.reviewStatus === 'pending_review' ||
      q.reviewStatus === 'needs_revision'
  ).length;

  return { skillCode, created, qaPassed, dupRejected, finalActiveCount, errors };
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;

  async function loop() {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => loop());
  await Promise.all(workers);
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();

  const unitRows = await db
    .select({
      unit: skillUnits,
      subjectCode: subjects.code,
    })
    .from(skillUnits)
    .innerJoin(subjects, eq(skillUnits.subjectId, subjects.id))
    .orderBy(asc(skillUnits.sortOrder), asc(skillUnits.id));

  const targetUnits = unitRows.filter(({ unit, subjectCode }) => {
    if (opts.units.length > 0) {
      return opts.units.includes(unit.unitCode);
    }
    return resolveProductionStageForUnit(subjectCode, unit.unitCode) === opts.stage;
  });

  if (targetUnits.length === 0) {
    console.error('No matching units found for args:', opts);
    process.exitCode = 1;
    return;
  }

  const unitIds = targetUnits.map((u) => u.unit.id);
  const targetSkills = await db
    .select({
      id: skills.id,
      unitId: skills.unitId,
      skillCode: skills.skillCode,
      title: skills.title,
      unitOrder: skills.unitOrder,
    })
    .from(skills)
    .where(inArray(skills.unitId, unitIds))
    .orderBy(asc(skills.unitId), asc(skills.unitOrder), asc(skills.id));

  console.log(
    `[StageRunner] Targeting ${targetUnits.length} unit(s), ${targetSkills.length} micro-skill(s), concurrency=${opts.concurrency}, batchSize=${opts.batchSize}`
  );

  const results = await runPool(targetSkills, opts.concurrency, async (sk) => {
    const r = await processSkillToTarget({
      skillId: sk.id,
      skillCode: sk.skillCode,
      skillTitle: sk.title,
      batchSize: opts.batchSize,
      maxRounds: opts.maxRoundsPerSkill,
      actorUserId: opts.actorUserId,
    });
    console.log(
      `  ✓ ${r.skillCode}: +${r.created} created (${r.qaPassed} QA-pass, ${r.dupRejected} dup-blocked) -> total active ${r.finalActiveCount}/25${r.errors.length > 0 ? ` [errs: ${r.errors.length}]` : ''}`
    );
    return r;
  });

  const totals = results.reduce(
    (acc, r) => ({
      created: acc.created + r.created,
      qaPassed: acc.qaPassed + r.qaPassed,
      dupRejected: acc.dupRejected + r.dupRejected,
      reached25: acc.reached25 + (r.finalActiveCount >= TARGET_QUESTIONS_PER_SKILL ? 1 : 0),
      errors: acc.errors + r.errors.length,
    }),
    { created: 0, qaPassed: 0, dupRejected: 0, reached25: 0, errors: 0 }
  );

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `[StageRunner DONE in ${elapsedSec}s] skills=${results.length} reached25=${totals.reached25}/${results.length} created=${totals.created} qaPassed=${totals.qaPassed} dupRejected=${totals.dupRejected} errors=${totals.errors}`
  );
}

main()
  .catch((err) => {
    console.error('[StageRunner FATAL]', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
