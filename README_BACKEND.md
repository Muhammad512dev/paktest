
# ExamForge Backend Setup

## 1. Init Project
```bash
mkdir backend
cd backend
npm init -y
npm install express cors dotenv prisma @prisma/client jsonwebtoken bcryptjs
npm install -D typescript ts-node @types/node @types/express @types/cors @types/jsonwebtoken @types/bcryptjs
npx tsc --init
npx prisma init
```

## 2. Configuration
1. Update `backend/.env`:
   ```
   DATABASE_URL="postgresql://postgres:password@localhost:5432/examforge?schema=public"
   JWT_SECRET="examforge-super-secret-key"
   PORT=5000
   ```
2. Copy the contents of the `schema.prisma` file into `backend/prisma/schema.prisma`.

## 3. Database & Seeding
```bash
# Apply schema
npx prisma db push

# Seed data (Super Admin & Demo School)
npx ts-node prisma/seed.ts
```

## 3a. Ad-supported paper access
The token wallet and paper-usage fields are added by the migration in `backend/prisma/migrations/20261229_add_ad_token_wallet`.
Apply it from the `backend` directory after configuring `DATABASE_URL`:

```bash
npx prisma migrate deploy
```

Starter-plan paper charging remains disabled by default. Do not set `AD_SUPPORTED_ACCESS_ENABLED=true` until a rewarded-ad provider and its server-side reward verification are configured; no browser-only ad completion event may credit tokens.

For Google-served web rewarded ads, use Google Ad Manager's rewarded inventory with Google Publisher Tag and its server-side verification (SSV) callback. Standard AdSense Auto ads do not provide the verified reward callback required by this token flow. After setup, the backend must validate Google's signed callback, reject duplicate transaction IDs, and only then credit 5 non-transferable tokens. The current build intentionally keeps ad rewards unavailable; configure the GAM ad unit and verification endpoint before enabling this access mode.

When enabled, Starter-school users are limited to question-bank papers (10 tokens each, 5 papers per day). Guest sessions use the public question bank, are tied to a hashed IP, allow at most 3 papers per IP per Pakistan calendar day, and return a print/download-only paper without saving it. Guest wallets expire after 30 days. Both account and guest rewards remain unavailable until the GAM SSV callback is implemented and configured.

## 4. Run Server
```bash
# Dev mode
npx ts-node src/server.ts
```

## 5. Login Credentials
- **Super Admin**: `admin@examforge.com` / `password`
- **School Admin**: `principal@beaconhigh.edu` / `password`

## 6. Importing the PTB question bank (MHTML archives)
The `D:\DataBase data\PTB` folder holds ~1,000 MHTML pages saved from the PTS "Generate Paper" tool, grouped as `<class>\<subject>\<question type>.mht[l]`. Four scripts load and clean them:

```bash
# 1) Parse every archive into app-ready rows (class/subject/chapter/topic, EN + UR text,
#    options, correct answer, embedded equation images) and drop duplicates
python scripts/import_ptb_questions.py

# 2) Insert into Postgres (creates missing ClassLevel / Subject / Chapter / Topic rows,
#    skips questions that already exist)
node scripts/import_ptb_questions.cjs --dry-run   # preview
node scripts/import_ptb_questions.cjs             # write

# 3) Move inline base64 images out of the rows into real files + short URLs
node scripts/upload_ptb_images.cjs --dry-run
node scripts/upload_ptb_images.cjs

# 4) Repair data-quality problems (safe to re-run at any time)
node scripts/fix_ptb_data.cjs --dry-run
node scripts/fix_ptb_data.cjs
```

Step 3 matters: the parser inlines equation SVGs and figures as `data:image/...;base64`, which would make the question table hundreds of megabytes and duplicate every shared image. `upload_ptb_images.cjs` writes each unique image once to `backend/uploads/<Class_X>/<Subject>/ptb_<hash>.<ext>` and rewrites the question to `<img src="/uploads/...">` — the same convention `processImagesInText()` in `backend/src/server.ts` uses. Identical images share one file (content hash), and the frontend resolves relative `/uploads/` paths against the API base.

Step 4 fixes what the saved archives get wrong:

| Problem | Fix |
|---|---|
| Misspelled subject folders (`Sawikis`, `Mohashiyat`, `Hadiqat Ul Adab`, `Morgh Bani`, `Ghaza aur Ghaziyat`, `Medical Geography`) | renamed to Civics / Economics / Arabic / Poultry Farming / Food and Nutrition / Physical Geography, merged into the existing subject when that class already had one |
| Statement reduced to punctuation (`.`, `=:`) | replaced with a prompt suited to the type ("Choose the word with the correct spelling:") |
| `medium = Bilingual` on single-language questions | recalculated from the script actually present |
| MCQ with fewer than two options | demoted to Short Answer |
| Answer stored as text (`"Six"`) or pointing at a dropped option | converted to the matching letter, or cleared when unrecoverable |
| MCQ with no usable answer key | deleted — it cannot be graded, so it would break paper generation |
| Chapter / topic rows left behind with no questions | pruned so the admin filters stay clean |

Current state after all four steps: **205,357 questions**, 43 subjects, 12 classes, 2,256 chapters, 5,106 topics — 0 misspelled subjects, 0 empty statements, 0 inline base64, 0 MCQs without a usable answer key.

A full rebuild is safe at any time (`Question` has no foreign keys pointing at it):

```bash
# 1) back up, 2) empty the table, 3) re-run steps 1-4
"C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -Fc -f backup.dump -d examforge
node -e "/* DELETE FROM \"Question\"; VACUUM FULL \"Question\"; */"
```

Set `STORAGE_PROVIDER=supabase` (or `r2`) with the usual credentials to send the images to cloud storage instead of local disk — both scripts read the same env vars as the API server.

Options: `--root <dir>` / `--only-class "Class 9"` for the parser, `--file <jsonl>` / `--batch <n>` for the importer, `--provider` / `--fetch-external false` for the image uploader. All are safe to re-run: duplicates are matched on class + subject + type + text + options.
