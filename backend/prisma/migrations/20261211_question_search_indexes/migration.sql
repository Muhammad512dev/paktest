-- Question bank performance indexes for the full PTB dataset (~205k rows).
-- Apply with: npx prisma migrate deploy   (or psql -f on an existing database)
-- Safe to re-run: every statement is idempotent.

-- Trigram search: the question bank search box filters with ILIKE '%term%' over
-- eight text columns. Without these, a single search is a 3-4s parallel seq scan.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_q_text_trgm        ON "Question" USING gin (text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_q_texturdu_trgm    ON "Question" USING gin ("textUrdu" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_q_subject_trgm     ON "Question" USING gin (subject gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_q_classlevel_trgm  ON "Question" USING gin ("classLevel" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_q_topic_trgm       ON "Question" USING gin (topic gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_q_chapter_trgm     ON "Question" USING gin (chapter gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_q_type_trgm        ON "Question" USING gin (type gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_q_source_trgm      ON "Question" USING gin (source gin_trgm_ops);

-- Browsing: the list endpoint always filters by class + subject (often + type)
-- then orders by createdAt DESC. Without these, Postgres walks the createdAt
-- index and discards ~99% of the rows (240-430ms per request instead of ~1ms).
CREATE INDEX IF NOT EXISTS idx_q_class_subject_created      ON "Question" ("classLevel", subject, "createdAt" DESC);
CREATE INDEX IF NOT EXISTS idx_q_class_subject_type_created ON "Question" ("classLevel", subject, type, "createdAt" DESC);
