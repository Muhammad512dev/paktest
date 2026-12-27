#!/usr/bin/env node
/**
 * Repairs data-quality problems in the imported PTB question bank.
 *
 *   1. Subject names that were misspelled in the archive folder names
 *      (Mohashiyat / Sawikis / Hadiqat Ul Adab / Morgh Bani / Ghaza aur Ghaziyat /
 *       Medical Geography) are renamed â€” and merged when the target subject
 *       already exists for that class.
 *   2. Questions whose statement was only punctuation ("." / "=:") get a proper
 *      prompt; the real question is in the options.
 *   3. "medium" is recalculated from the actual script so English questions that
 *      had the same text copied into textUrdu stop showing as "Bilingual".
 *   4. MCQs with fewer than two options become Short Answer (they cannot be answered).
 *
 * Safe to re-run. Apply the same parser fixes (scripts/import_ptb_questions.py) so
 * future imports start clean.
 *
 *   node scripts/fix_ptb_data.cjs --dry-run
 *   node scripts/fix_ptb_data.cjs
 */

const path = require('path');
const fs = require('fs');
const readline = require('readline');
const crypto = require('crypto');

const BACKEND_DIR = path.join(__dirname, '..', 'backend');
process.chdir(BACKEND_DIR);
require(path.join(BACKEND_DIR, 'node_modules', 'dotenv')).config({ path: path.join(BACKEND_DIR, '.env') });
const { PrismaClient } = require(path.join(BACKEND_DIR, 'node_modules', '@prisma', 'client'));

const prisma = new PrismaClient();
const DRY_RUN = process.argv.includes('--dry-run');

// Archive folder name -> correct subject name
const SUBJECT_FIXES = {
  'Ghaza aur Ghaziyat': 'Food and Nutrition',   // ØºØ°Ø§ Ø§ÙˆØ± ØºØ°Ø§Ø¦ÛŒØª
  'Hadiqat Ul Adab': 'Arabic',                  // Ø¹Ø±Ø¨ÛŒ textbook
  'Mohashiyat': 'Economics',                    // Ù…Ø¹Ø§Ø´ÛŒØ§Øª
  'Morgh Bani': 'Poultry Farming',               // Ù…Ø±ØºØ¨Ø§Ù†ÛŒ
  'Sawikis': 'Civics',                          // Ø¹Ù„Ù… Ø´ÛØ±ÛŒØª
  'Medical Geography': 'Physical Geography',    // Ø·Ø¨Ø¹ÛŒ Ø¬ØºØ±Ø§ÙÛŒÛ (folder said "Tahib")
};

const PROMPTS = {
  'Spelling Check': ['Choose the word with the correct spelling:', 'Ø¯Ø±Ø³Øª ÛØ¬Û’ ÙˆØ§Ù„Ø§ Ù„ÙØ¸ Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº:'],
  'Forms of Verbs': ['Choose the correct form of the verb:', 'ÙØ¹Ù„ Ú©ÛŒ Ø¯Ø±Ø³Øª ØµÙˆØ±Øª Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº:'],
  'Words & Opposites': ['Choose the word with the correct opposite:', 'Ø¯Ø±Ø³Øª Ù…ØªØ¶Ø§Ø¯ Ù„ÙØ¸ Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº:'],
  'Singular / Plural': ['Choose the correct plural form:', 'Ø¯Ø±Ø³Øª Ø¬Ù…Ø¹ Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº:'],
  'Masculine / Feminine': ['Choose the correct feminine form:', 'Ø¯Ø±Ø³Øª Ù…ÙˆÙ†Ø« Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº:'],
  'Words / Meanings': ['Choose the correct meaning:', 'Ø¯Ø±Ø³Øª Ù…Ø¹Ù†ÛŒ Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº:'],
  'Pair of Words': ['Choose the correct pair of words:', 'Ø¯Ø±Ø³Øª Ø¬ÙˆÚ‘Ø§ Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº:'],
  'MCQ': ['Choose the correct option:', 'Ø¯Ø±Ø³Øª Ø¬ÙˆØ§Ø¨ Ú©Ø§ Ø§Ù†ØªØ®Ø§Ø¨ Ú©Ø±ÛŒÚº:'],
};

// punctuation / whitespace only (after tags and &nbsp; are removed)
const PUNCT_ONLY = `btrim(regexp_replace(regexp_replace(text,'<[^>]+>','','g'),'&nbsp;','','g')) ~ '^[[:punct:][:space:]]{0,4}$'`;
const IS_ARABIC_SCRIPT = `text ~ '[\\u0600-\\u06FF\\u0750-\\u077F\\uFB50-\\uFDFF\\uFE70-\\uFEFF]'`;

const stats = { subjectRenamed: 0, subjectMerged: 0, questionsRelabelled: 0, promptsAdded: 0, mediumFixed: 0, demoted: 0, answersRelettered: 0, unanswerable: 0, orphanTopics: 0 };

const JSONL = path.join(__dirname, '..', 'ptb_questions_import.jsonl');
const stripTags = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const md5 = (s) => crypto.createHash('md5').update(String(s ?? ''), 'utf8').digest('hex');
const answerKey = (q) => [
  String(q.classLevel || '').toLowerCase(), String(q.subject || '').toLowerCase(),
  md5(stripTags(q.text)), md5((q.options || []).join('|')),
].join('|');

/**
 * The old parser dropped empty options without re-lettering the answer, so some
 * MCQs point at the wrong option. The regenerated JSONL carries the corrected
 * letters; match on class + subject + text + options and fix only the answer.
 */
async function syncMcqAnswers() {
  if (!fs.existsSync(JSONL)) {
    console.log('\n5. MCQ answer letters â€” skipped (run scripts/import_ptb_questions.py first)');
    return;
  }
  console.log('\n5. MCQ answer letters');

  const expected = new Map();
  const rl = readline.createInterface({ input: fs.createReadStream(JSONL, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let q;
    try { q = JSON.parse(line); } catch { continue; }
    if (q.type !== 'MCQ') continue;
    expected.set(answerKey(q), q.correctAnswer || '');
  }
  console.log(`   ${expected.size} MCQs in the import file`);

  let lastId = '00000000-0000-0000-0000-000000000000';
  let checked = 0;
  for (;;) {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT id::text AS id, "classLevel", subject, text, options, "correctAnswer"
         FROM "Question"
        WHERE id::text > $1 AND type = 'MCQ'
        ORDER BY id::text LIMIT 500`, lastId,
    );
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;

    for (const row of rows) {
      checked += 1;
      const want = expected.get(answerKey(row));
      if (want === undefined || want === (row.correctAnswer || '')) continue;
      stats.answersRelettered += 1;
      if (DRY_RUN) continue;
      await prisma.question.update({ where: { id: row.id }, data: { correctAnswer: want || null } });
    }
  }
  console.log(`   ${checked} MCQs checked, ${stats.answersRelettered} answer letters corrected`);
}

async function renameOrMergeSubject(oldName, newName) {
  const oldRows = await prisma.subject.findMany({ where: { name: oldName } });
  if (!oldRows.length) return;

  const targetRows = await prisma.subject.findMany({ where: { name: newName } });

  for (const oldRow of oldRows) {
    const target = targetRows.find((t) => t.classId === oldRow.classId);

    if (!target) {
      if (!DRY_RUN) await prisma.subject.update({ where: { id: oldRow.id }, data: { name: newName } });
      stats.subjectRenamed += 1;
      continue;
    }

    // merge: move chapters (and their topics) onto the existing subject, then drop the old row
    const chapters = await prisma.chapter.findMany({ where: { subjectId: oldRow.id } });
    for (const chapter of chapters) {
      const existing = await prisma.chapter.findFirst({ where: { subjectId: target.id, name: chapter.name } });
      if (DRY_RUN) continue;

      if (!existing) {
        await prisma.chapter.update({ where: { id: chapter.id }, data: { subjectId: target.id } });
        continue;
      }

      const topics = await prisma.topic.findMany({ where: { chapterId: chapter.id } });
      for (const topic of topics) {
        const dup = await prisma.topic.findFirst({ where: { chapterId: existing.id, name: topic.name } });
        if (dup) await prisma.topic.delete({ where: { id: topic.id } });
        else await prisma.topic.update({ where: { id: topic.id }, data: { chapterId: existing.id } });
      }
      await prisma.chapter.delete({ where: { id: chapter.id } });
    }
    if (!DRY_RUN) await prisma.subject.delete({ where: { id: oldRow.id } });
    stats.subjectMerged += 1;
  }

  if (DRY_RUN) {
    const n = await prisma.question.count({ where: { subject: oldName } });
    stats.questionsRelabelled += n;
    return;
  }
  const res = await prisma.question.updateMany({ where: { subject: oldName }, data: { subject: newName } });
  stats.questionsRelabelled += res.count;
}

(async () => {
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN' : 'WRITE'}\n`);

  console.log('1. Subject names');
  for (const [oldName, newName] of Object.entries(SUBJECT_FIXES)) {
    const before = await prisma.question.count({ where: { subject: oldName } });
    if (!before) continue;
    await renameOrMergeSubject(oldName, newName);
    console.log(`   ${oldName.padEnd(22)} -> ${newName.padEnd(20)} (${before} questions)`);
  }

  console.log('\n2. Punctuation-only statements');
  const broken = await prisma.$queryRawUnsafe(
    `SELECT id, type FROM "Question"
      WHERE ${PUNCT_ONLY} AND text NOT LIKE '%<img%' AND text NOT LIKE '%<table%'
        AND coalesce(array_length(options, 1), 0) >= 2`,
  );
  console.log(`   ${broken.length} questions carry only punctuation in the statement`);
  for (const row of broken) {
    const [en, ur] = PROMPTS[row.type] || PROMPTS.MCQ;
    stats.promptsAdded += 1;
    if (DRY_RUN) continue;
    await prisma.question.update({
      where: { id: row.id },
      data: { text: `<p>${en}</p>`, textUrdu: `<p>${ur}</p>` },
    });
  }

  console.log('\n3. Wrong "Bilingual" medium');
  const bilingual = await prisma.$queryRawUnsafe(
    `SELECT count(*)::int n FROM "Question" WHERE medium = 'Bilingual' AND btrim(text) = btrim(coalesce("textUrdu", ''))`,
  );
  console.log(`   ${bilingual[0].n} questions marked Bilingual but hold a single language`);
  if (!DRY_RUN) {
    const asUrdu = await prisma.$executeRawUnsafe(
      `UPDATE "Question" SET medium = 'Urdu'
        WHERE medium = 'Bilingual' AND btrim(text) = btrim(coalesce("textUrdu", '')) AND ${IS_ARABIC_SCRIPT}`,
    );
    const asEnglish = await prisma.$executeRawUnsafe(
      `UPDATE "Question" SET medium = 'English'
        WHERE medium = 'Bilingual' AND btrim(text) = btrim(coalesce("textUrdu", '')) AND NOT ${IS_ARABIC_SCRIPT}`,
    );
    stats.mediumFixed = asUrdu + asEnglish;
  } else {
    stats.mediumFixed = bilingual[0].n;
  }

  console.log('\n4. MCQs that cannot be answered');
  const demote = await prisma.question.findMany({
    where: { type: 'MCQ', NOT: { options: { isEmpty: false } } },
    select: { id: true },
  });
  const tooFew = await prisma.$queryRawUnsafe(
    `SELECT id FROM "Question" WHERE type = 'MCQ' AND coalesce(array_length(options,1),0) < 2`,
  );
  console.log(`   ${tooFew.length} MCQs have fewer than two options -> Short Answer`);
  if (!DRY_RUN && tooFew.length) {
    const res = await prisma.question.updateMany({
      where: { id: { in: tooFew.map((r) => r.id) } },
      data: { type: 'Short Answer' },
    });
    stats.demoted = res.count;
  } else {
    stats.demoted = tooFew.length;
  }

  console.log('\n4b. Answer values that are not A-D');
  const textAnswers = await prisma.$queryRawUnsafe(
    `SELECT count(*)::int n FROM "Question"
      WHERE type='MCQ' AND "correctAnswer" IS NOT NULL AND "correctAnswer" !~ '^[A-D]$'`,
  );
  console.log(`   ${textAnswers[0].n} MCQs store the answer text instead of a letter`);
  if (!DRY_RUN) {
    // "Six" -> "C" when it matches one of the options
    const resolved = await prisma.$executeRawUnsafe(
      `UPDATE "Question" q SET "correctAnswer" = sub.letter
         FROM (
           SELECT q2.id,
                  (SELECT chr((64 + t.idx)::int)
                     FROM unnest(q2.options) WITH ORDINALITY AS t(opt, idx)
                    WHERE btrim(regexp_replace(t.opt, '<[^>]+>', '', 'g')) =
                          btrim(regexp_replace(q2."correctAnswer", '<[^>]+>', '', 'g'))
                    LIMIT 1) AS letter
             FROM "Question" q2
            WHERE q2.type='MCQ' AND q2."correctAnswer" IS NOT NULL AND q2."correctAnswer" !~ '^[A-D]$'
         ) sub
        WHERE q.id = sub.id AND sub.letter IS NOT NULL`,
    );
    const cleared = await prisma.$executeRawUnsafe(
      `UPDATE "Question" SET "correctAnswer" = NULL
        WHERE type='MCQ' AND ("correctAnswer" !~ '^[A-D]$'
          OR ascii(upper("correctAnswer")) - 64 > coalesce(array_length(options, 1), 0))`,
    );
    stats.answersRelettered += resolved;
    console.log(`   ${resolved} converted to a letter, ${cleared} cleared (no matching option)`);
  }

  await syncMcqAnswers();

  console.log('\n6. Unanswerable rows');
  const unkeyed = await prisma.$queryRawUnsafe(
    `SELECT count(*)::int n FROM "Question" WHERE type='MCQ' AND ("correctAnswer" IS NULL OR "correctAnswer" !~ '^[A-D]$')`,
  );
  const strayKey = await prisma.$queryRawUnsafe(
    `SELECT count(*)::int n FROM "Question" WHERE type='MCQ' AND "correctAnswer" IS NOT NULL
      AND ascii(upper("correctAnswer")) - 64 > coalesce(array_length(options, 1), 0)`,
  );
  console.log(`   ${unkeyed[0].n} MCQs have no usable answer key -> deleted (they cannot be graded)`);
  console.log(`   ${strayKey[0].n} answer letters point past the last option -> cleared`);
  stats.unanswerable = unkeyed[0].n;
  if (!DRY_RUN) {
    // clear stray letters first, then drop MCQs that have no usable key at all
    await prisma.$executeRawUnsafe(
      `UPDATE "Question" SET "correctAnswer" = NULL WHERE type='MCQ' AND "correctAnswer" IS NOT NULL
        AND ascii(upper("correctAnswer")) - 64 > coalesce(array_length(options, 1), 0)`,
    );
    await prisma.$executeRawUnsafe(
      `DELETE FROM "Question" WHERE type='MCQ' AND ("correctAnswer" IS NULL OR "correctAnswer" !~ '^[A-D]$')`,
    );
  }

  console.log('\n7. Curriculum rows with no questions');
  const orphanTopics = await prisma.$queryRawUnsafe(
    `SELECT count(*)::int n FROM "Topic" t
      WHERE NOT EXISTS (
        SELECT 1 FROM "Question" q
          JOIN "Chapter" c ON c.id = t."chapterId"
         WHERE q.chapter = c.name AND q.topic = t.name AND q.subject = (
               SELECT s.name FROM "Subject" s WHERE s.id = c."subjectId"))`,
  );
  const orphanChapters = await prisma.$queryRawUnsafe(
    `SELECT count(*)::int n FROM "Chapter" c WHERE NOT EXISTS (SELECT 1 FROM "Topic" t WHERE t."chapterId" = c.id)`,
  );
  console.log(`   ${orphanChapters[0].n} chapters without topics, ${orphanTopics[0].n} topics without questions`);
  stats.orphanTopics = orphanTopics[0].n;
  if (!DRY_RUN) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "Topic" t WHERE NOT EXISTS (
        SELECT 1 FROM "Question" q JOIN "Chapter" c ON c.id = t."chapterId"
         WHERE q.chapter = c.name AND q.topic = t.name AND q.subject = (
               SELECT s.name FROM "Subject" s WHERE s.id = c."subjectId"))`,
    );
    await prisma.$executeRawUnsafe(
      `DELETE FROM "Chapter" c WHERE NOT EXISTS (SELECT 1 FROM "Topic" t WHERE t."chapterId" = c.id)`,
    );
  }

  console.log('\n=== Summary ===');
  console.log(`subjects renamed   : ${stats.subjectRenamed}`);
  console.log(`subjects merged    : ${stats.subjectMerged}`);
  console.log(`questions relabeled: ${stats.questionsRelabelled}`);
  console.log(`prompts repaired   : ${stats.promptsAdded}`);
  console.log(`medium corrected   : ${stats.mediumFixed}`);
  console.log(`MCQs demoted       : ${stats.demoted}`);
  console.log(`answer letters     : ${stats.answersRelettered}`);

  if (!DRY_RUN) {
    const left = await prisma.$queryRawUnsafe(
      `SELECT count(*)::int n FROM "Question" WHERE subject = ANY($1::text[])`,
      Object.keys(SUBJECT_FIXES),
    );
    console.log(`questions still on a misspelled subject: ${left[0].n}`);
    await prisma.$disconnect();
    return;
  }
  await prisma.$disconnect();
})().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
