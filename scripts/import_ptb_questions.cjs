#!/usr/bin/env node
/**
 * Loads the JSONL produced by scripts/import_ptb_questions.py into the app database.
 *
 * - creates missing ClassLevel / Subject rows so the new classes show up in the admin UI
 * - skips questions that already exist (same class + subject + type + text + options)
 * - mirrors the normalisation rules of POST /api/questions/bulk in backend/src/server.ts
 *
 * Usage:
 *   node scripts/import_ptb_questions.cjs --dry-run
 *   node scripts/import_ptb_questions.cjs
 *   node scripts/import_ptb_questions.cjs --file ptb_questions_import.jsonl --batch 400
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

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};
const DRY_RUN = args.includes('--dry-run');
const FILE = path.resolve(__dirname, '..', argValue('file', 'ptb_questions_import.jsonl'));
const BATCH = Number(argValue('batch', '400'));

// --- same helpers as backend/src/server.ts ---
const normalizeQuestionType = (type) => {
  const t = String(type ?? '').toLowerCase().trim();
  if (!t) return 'Short Answer';
  if (t === 'mcq' || t.includes('multiple choice') || t.includes('multi choice') || t.includes('objective')) return 'MCQ';
  if (t.includes('match') || t.includes('column')) return 'Match Columns';
  if (t.includes('true') || t.includes('false')) return 'True/False';
  if (t.includes('blank') || t.includes('fill')) return 'Fill in the Blanks';
  if (t.includes('verb')) return 'Forms of Verbs';
  if (t.includes('opposite') || t.includes('antonym')) return 'Words & Opposites';
  if (t.includes('singular') || t.includes('plural')) return 'Singular / Plural';
  if (t.includes('meaning') || t.includes('vocab')) return 'Words / Meanings';
  if (t.includes('sentence')) return 'Words / Sentences';
  if (t.includes('gender') || t.includes('masculine') || t.includes('feminine')) return 'Masculine / Feminine';
  if (t.includes('pair of word') || t.includes('homophone')) return 'Pair of Words';
  if (t.includes('numerical') || t.includes('problem')) return 'Numerical Problem';
  if (t.includes('defin')) return 'Definitions';
  if (t.includes('spelling') || t.includes('dictation')) return 'Spelling Check';
  if (t.includes('missing')) return 'Missing Word';
  if (t.includes('comprehension') || t.includes('passage')) return 'Comprehension';
  if (t.includes('composition') || t.includes('essay')) return 'Composition / Essay';
  if (t.includes('translat')) return 'Translation';
  if (t.includes('letter') || t.includes('application')) return 'Letter Writing';
  if (t.includes('story') || t.includes('paragraph')) return 'Story / Paragraph Writing';
  if (t.includes('direct') || t.includes('indirect')) return 'Direct / Indirect Speech';
  if (t.includes('active') || t.includes('passive')) return 'Active / Passive Voice';
  if (t.includes('diagram')) return 'Diagram Based';
  if (t.includes('short')) return 'Short Answer';
  if (t.includes('long')) return 'Long Answer';
  return String(type ?? '').trim() || 'Short Answer';
};

const stripTags = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const TYPE_ALIASES = { 'missing word': 'spelling check' };
// '9' and 'Class 9' must dedupe against each other
const canonicalClass = (value) => {
  const m = String(value ?? '').match(/^\s*(?:class|grade)?\s*(\d{1,2})\s*$/i);
  return m ? `Class ${m[1]}` : String(value ?? '').trim().toLowerCase();
};
const normalize = (q) => {
  const out = { ...q };
  out.type = normalizeQuestionType(q.type);
  out.text = String(q.text ?? '').trim();
  out.textUrdu = String(q.textUrdu ?? '').trim();
  if (!out.text && !out.textUrdu) return out;
  if (!out.text) out.text = out.textUrdu;
  if (!out.textUrdu) out.textUrdu = out.text;
  out.options = (Array.isArray(q.options) ? q.options : []).map(s => String(s ?? '').trim()).filter(Boolean);
  out.optionsUrdu = (Array.isArray(q.optionsUrdu) ? q.optionsUrdu : []).map(s => String(s ?? '').trim()).filter(Boolean);
  if (out.options.length && !out.optionsUrdu.length) out.optionsUrdu = [...out.options];
  else if (out.optionsUrdu.length && !out.options.length) out.options = [...out.optionsUrdu];
  out.sources = (Array.isArray(q.sources) ? q.sources : []).map(s => String(s ?? '').trim()).filter(Boolean);
  if (!out.sources.length) out.sources = [out.source || 'PTS Import'];
  out.source = out.source || out.sources[0];
  out.topic = String(q.topic ?? '').trim() || 'General';
  out.chapter = String(q.chapter ?? '').trim() || 'General';
  out.difficulty = String(q.difficulty ?? 'Medium');
  out.marks = Number.isFinite(Number(q.marks)) ? Number(q.marks) : 1;
  out.medium = q.medium && ['English', 'Urdu', 'Bilingual'].includes(q.medium)
    ? q.medium
    : (out.text && out.textUrdu && out.text !== out.textUrdu ? 'Bilingual' : (out.textUrdu ? 'Urdu' : 'English'));
  out.schoolId = null;
  if (out.matchingPairs && !out.matchingPairs.length) out.matchingPairs = null;
  return out;
};

const isValid = (q) => Boolean(
  q.type && q.subject && q.classLevel && q.topic && (q.text || q.textUrdu || (q.options && q.options.length) || q.matchingPairs)
);

const dedupeKey = (q) => crypto.createHash('sha1').update([
  canonicalClass(q.classLevel), String(q.subject ?? '').toLowerCase(),
  TYPE_ALIASES[String(q.type ?? '').toLowerCase()] || String(q.type ?? '').toLowerCase(),
  stripTags(q.text).toLowerCase(),
  (q.options || []).map(o => stripTags(o).toLowerCase()).join('|'),
  (q.optionsUrdu || []).map(o => stripTags(o).toLowerCase()).join('|'),
].join('\u0001')).digest('hex');

(async () => {
  if (!fs.existsSync(FILE)) {
    console.error(`Missing input file: ${FILE}\nRun: python scripts/import_ptb_questions.py`);
    process.exit(1);
  }

  const stats = {
    read: 0, invalid: 0, duplicates: 0, inserted: 0, batches: 0,
    byClass: {}, byType: {}, classesCreated: [], subjectsCreated: [],
    chaptersCreated: 0, topicsCreated: 0,
  };

  // --- existing questions for duplicate detection ---
  console.log('Loading existing questions for duplicate detection...');
  const existing = await prisma.question.findMany({ select: { classLevel: true, subject: true, type: true, text: true, options: true, optionsUrdu: true } });
  const seen = new Set(existing.map(q => dedupeKey(q)));
  console.log(`  ${existing.length} questions already in the database`);

  // --- curriculum: syllabuses / classes / subjects ---
  const syllabus = (await prisma.syllabus.findFirst({ where: { name: 'PTB' } }))
    || (await prisma.syllabus.create({ data: { name: 'PTB', description: 'PTB Board' } }));

  // Older imports stored bare class numbers ("9"). Align them with "Class N" so the
  // admin filters and the question bank show a single class per grade.
  const allClasses = await prisma.classLevel.findMany();
  for (const cls of allClasses) {
    const numMatch = String(cls.name).match(/^\s*(\d{1,2})\s*$/);
    if (!numMatch) continue;
    const canonical = `Class ${numMatch[1]}`;
    if (allClasses.some(c => c.name.toLowerCase() === canonical.toLowerCase())) continue;
    if (DRY_RUN) {
      console.log(`  would rename class "${cls.name}" -> "${canonical}"`);
      continue;
    }
    await prisma.classLevel.update({ where: { id: cls.id }, data: { name: canonical } });
    const relabelled = await prisma.question.updateMany({ where: { classLevel: cls.name }, data: { classLevel: canonical } });
    console.log(`  renamed class "${cls.name}" -> "${canonical}" (${relabelled.count} questions re-labelled)`);
  }

  const existingClasses = await prisma.classLevel.findMany();
  const classByName = new Map(existingClasses.map(c => [c.name.toLowerCase(), c]));
  const existingSubjects = await prisma.subject.findMany();
  const subjectKey = (s) => `${s.classId}::${s.name.toLowerCase()}`;
  const subjectByKey = new Map(existingSubjects.map(s => [subjectKey(s), s]));

  const ensureClass = async (name) => {
    const key = name.toLowerCase();
    if (classByName.has(key)) return classByName.get(key);
    if (DRY_RUN) {
      const stub = { id: `dry-${key}`, name };
      classByName.set(key, stub);
      stats.classesCreated.push(name);
      return stub;
    }
    const created = await prisma.classLevel.create({
      data: { name, syllabusId: syllabus.id },
    });
    classByName.set(key, created);
    stats.classesCreated.push(name);
    return created;
  };

  const ensureSubject = async (classId, name) => {
    const key = `${classId}::${name.toLowerCase()}`;
    if (subjectByKey.has(key)) return subjectByKey.get(key);
    if (DRY_RUN) {
      const stub = { id: `dry-${key}`, name };
      subjectByKey.set(key, stub);
      stats.subjectsCreated.push(`${name} (${classId})`);
      return stub;
    }
    const created = await prisma.subject.create({
      data: { name, classId, syllabusId: syllabus.id },
    });
    subjectByKey.set(key, created);
    stats.subjectsCreated.push(`${name} (${classId})`);
    return created;
  };

  // Chapters/topics power the admin filters and paper generation, so keep them in sync
  // with the chapter/topic names carried by the imported questions.
  const chapterByKey = new Map(
    (await prisma.chapter.findMany()).map(c => [`${c.subjectId}::${c.name.toLowerCase()}`, c]),
  );
  const topicByKey = new Map(
    (await prisma.topic.findMany()).map(t => [`${t.chapterId}::${t.name.toLowerCase()}`, t]),
  );

  const ensureChapter = async (classId, subjectId, name) => {
    const key = `${subjectId}::${String(name).toLowerCase()}`;
    if (chapterByKey.has(key)) return chapterByKey.get(key);
    if (DRY_RUN) {
      const stub = { id: `dry-${key}`, name };
      chapterByKey.set(key, stub);
      stats.chaptersCreated += 1;
      return stub;
    }
    const created = await prisma.chapter.create({
      data: { name, subjectId, classId, syllabusId: syllabus.id },
    });
    chapterByKey.set(key, created);
    stats.chaptersCreated += 1;
    return created;
  };

  const ensureTopic = async (chapterId, name) => {
    const key = `${chapterId}::${String(name).toLowerCase()}`;
    if (topicByKey.has(key)) return topicByKey.get(key);
    if (DRY_RUN || String(chapterId).startsWith('dry-')) return { id: `dry-${key}` };
    const created = await prisma.topic.create({ data: { name, chapterId } });
    topicByKey.set(key, created);
    stats.topicsCreated += 1;
    return created;
  };

  // --- stream the JSONL file ---
  const rl = readline.createInterface({ input: fs.createReadStream(FILE, 'utf8'), crlfDelay: Infinity });
  let batch = [];
  let lineNo = 0;

  const flush = async () => {
    if (!batch.length) return;
    stats.batches += 1;
    if (!DRY_RUN) {
      try {
        const res = await prisma.question.createMany({ data: batch, skipDuplicates: true });
        stats.inserted += res.count;
      } catch (err) {
        console.error(`  batch ${stats.batches} failed: ${err.message}`);
        // retry one by one so a single bad row does not lose 400 good ones
        for (const row of batch) {
          try {
            await prisma.question.create({ data: row });
            stats.inserted += 1;
          } catch (inner) {
            stats.invalid += 1;
            if (stats.invalid <= 5) console.error(`    skipped row: ${inner.message.split('\n')[0]}`);
          }
        }
      }
    } else {
      stats.inserted += batch.length;
    }
    if (stats.batches % 10 === 0) {
      console.log(`  ...${stats.inserted} inserted (${stats.duplicates} duplicates, ${stats.invalid} invalid)`);
    }
    batch = [];
  };

  for await (const line of rl) {
    lineNo += 1;
    if (!line.trim()) continue;
    stats.read += 1;

    let raw;
    try {
      raw = JSON.parse(line);
    } catch {
      stats.invalid += 1;
      continue;
    }

    const q = normalize(raw);
    if (!isValid(q)) {
      stats.invalid += 1;
      continue;
    }

    const key = dedupeKey(q);
    if (seen.has(key)) {
      stats.duplicates += 1;
      continue;
    }
    seen.add(key);

    const classRow = await ensureClass(q.classLevel);
    const subjectRow = await ensureSubject(classRow.id, q.subject);
    const chapterRow = await ensureChapter(classRow.id, subjectRow.id, q.chapter);
    await ensureTopic(chapterRow.id, q.topic);

    stats.byClass[q.classLevel] = (stats.byClass[q.classLevel] || 0) + 1;
    stats.byType[q.type] = (stats.byType[q.type] || 0) + 1;

    const data = {
      text: q.text,
      textUrdu: q.textUrdu,
      type: q.type,
      subject: q.subject,
      classLevel: q.classLevel,
      chapter: q.chapter,
      topic: q.topic,
      difficulty: q.difficulty,
      marks: q.marks,
      options: q.options || [],
      optionsUrdu: q.optionsUrdu || [],
      correctAnswer: q.correctAnswer || null,
      source: q.source,
      sources: q.sources,
      medium: q.medium,
      schoolId: null,
    };
    if (q.matchingPairs) data.matchingPairs = q.matchingPairs;

    batch.push(data);
    if (batch.length >= BATCH) await flush();
  }
  await flush();

  console.log('\n=== Import summary ===');
  console.log(`rows read        : ${stats.read}`);
  console.log(`inserted          : ${stats.inserted}${DRY_RUN ? ' (dry run)' : ''}`);
  console.log(`duplicates skipped: ${stats.duplicates}`);
  console.log(`invalid skipped   : ${stats.invalid}`);
  console.log(`classes created   : ${stats.classesCreated.join(', ') || 'none'}`);
  console.log(`subjects created  : ${stats.subjectsCreated.length}`);
  console.log(`chapters created  : ${stats.chaptersCreated}`);
  console.log(`topics created    : ${stats.topicsCreated}`);
  console.log('questions per class:', JSON.stringify(stats.byClass, null, 1));
  console.log('questions per type :', JSON.stringify(stats.byType, null, 1));

  await prisma.$disconnect();
})().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
