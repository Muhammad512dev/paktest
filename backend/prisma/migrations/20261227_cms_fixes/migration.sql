-- CMS fixes (Content Manager):
--  * StudyNote: scope / unit (integer) / resource / draft-publish status
--  * BlogPost: per-post SEO fields (meta title, meta description, slug, tags)
-- Safe to re-run: every statement is idempotent.

ALTER TABLE "StudyNote" ADD COLUMN IF NOT EXISTS "scope" TEXT;
ALTER TABLE "StudyNote" ADD COLUMN IF NOT EXISTS "resource" TEXT;
ALTER TABLE "StudyNote" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PUBLISHED';

-- `unit` must be an integer (blank = NULL). Convert a legacy TEXT column in place,
-- stripping any non-numeric characters so values like "1", "Unit 2" or "" survive.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'StudyNote'
      AND column_name = 'unit'
      AND data_type <> 'integer'
  ) THEN
    ALTER TABLE "StudyNote"
      ALTER COLUMN "unit" TYPE INTEGER
      USING NULLIF(regexp_replace("unit"::text, '[^0-9]', '', 'g'), '')::INTEGER;
  ELSE
    ALTER TABLE "StudyNote" ADD COLUMN IF NOT EXISTS "unit" INTEGER;
  END IF;
END $$;

ALTER TABLE "BlogPost" ADD COLUMN IF NOT EXISTS "metaTitle" TEXT;
ALTER TABLE "BlogPost" ADD COLUMN IF NOT EXISTS "metaDescription" TEXT;
ALTER TABLE "BlogPost" ADD COLUMN IF NOT EXISTS "slug" TEXT;
ALTER TABLE "BlogPost" ADD COLUMN IF NOT EXISTS "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
