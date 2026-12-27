#!/usr/bin/env node
/**
 * Converts inline base64 images ("data:image/...;base64,...") inside stored questions
 * into real image files plus short URLs — the same convention backend/src/server.ts
 * uses in processImagesInText().
 *
 *   local (default) : backend/uploads/<Class_X>/<Subject>/ptb_<hash>.<ext>  ->  /uploads/...
 *   supabase        : <SUPABASE_URL>/storage/v1/object/public/<bucket>/public/<Class_X>/<Subject>/...
 *   r2              : <R2_PUBLIC_URL>/public/<Class_X>/<Subject>/...
 *
 * Identical images are stored once (content hash), so the ~5.5k questions that embed the
 * same equation SVG end up sharing one file.
 *
 * Usage:
 *   node scripts/upload_ptb_images.cjs --dry-run
 *   node scripts/upload_ptb_images.cjs
 *   node scripts/upload_ptb_images.cjs --fetch-external false --batch 200
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const BACKEND_DIR = path.join(__dirname, '..', 'backend');
process.chdir(BACKEND_DIR);
require(path.join(BACKEND_DIR, 'node_modules', 'dotenv')).config({ path: path.join(BACKEND_DIR, '.env') });
const { PrismaClient } = require(path.join(BACKEND_DIR, 'node_modules', '@prisma', 'client'));

const prisma = new PrismaClient();

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] !== undefined && !args[idx + 1].startsWith('--') ? args[idx + 1] : fallback;
};
const DRY_RUN = args.includes('--dry-run');
const BATCH = Number(flag('batch', '200'));
const FETCH_EXTERNAL = String(flag('fetch-external', 'true')) !== 'false';

// --- storage provider (mirrors backend/src/server.ts) ---
const STORAGE_PROVIDER = (
  flag('provider', process.env.STORAGE_PROVIDER)
  || (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? 'supabase'
    : process.env.R2_ENDPOINT ? 'r2'
      : 'local')
).toLowerCase();

const uploadDir = path.join(BACKEND_DIR, 'uploads');
const slug = (v) => String(v || 'General').replace(/\s+/g, '_');
const EXT_BY_MIME = {
  'svg+xml': 'svg', 'svg': 'svg', 'png': 'png', 'jpeg': 'jpg', 'jpg': 'jpg',
  'gif': 'gif', 'webp': 'webp', 'bmp': 'bmp',
};

const DATA_URI_RE = /data:image\/([a-zA-Z0-9.+-]+);base64,([^"'\s)]+)/g;
const EXTERNAL_IMG_RE = /src=["'](https?:\/\/[^"']+\.(?:png|jpe?g|gif|webp|svg)(?:\?[^"']*)?)["']/gi;

// one file per unique image, shared across every question that references it
const storedByHash = new Map();
const stats = {
  rowsScanned: 0, rowsUpdated: 0, fieldsChanged: 0,
  dataUris: 0, external: 0, externalFailed: 0,
  filesWritten: 0, filesReused: 0, bytesWritten: 0,
  errors: [],
};

function mimeToExt(mime) {
  const key = String(mime || '').toLowerCase();
  return EXT_BY_MIME[key] || 'png';
}

async function uploadToCloud(buffer, ext, classSlug, subjectSlug, filename) {
  const objectKey = `public/${classSlug}/${subjectSlug}/${filename}`;

  if (STORAGE_PROVIDER === 'r2') {
    const endpoint = process.env.R2_ENDPOINT?.replace(/\/$/, '');
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    const bucket = process.env.R2_BUCKET || 'examforge-uploads';
    const publicUrl = process.env.R2_PUBLIC_URL?.replace(/\/$/, '');
    if (!endpoint || !accessKeyId || !secretAccessKey || !publicUrl) {
      throw new Error('R2 is not configured (R2_ENDPOINT / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_PUBLIC_URL)');
    }
    const { S3Client, PutObjectCommand } = require(path.join(BACKEND_DIR, 'node_modules', '@aws-sdk', 'client-s3'));
    const client = new S3Client({ region: 'auto', endpoint, credentials: { accessKeyId, secretAccessKey } });
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Body: buffer,
      ContentType: ext === 'svg' ? 'image/svg+xml' : `image/${ext}`,
    }));
    return `${publicUrl}/${objectKey}`;
  }

  if (STORAGE_PROVIDER === 'supabase') {
    const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'examforge-uploads';
    if (!baseUrl || !serviceKey) {
      throw new Error('Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
    }
    const res = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${objectKey}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': ext === 'svg' ? 'image/svg+xml' : `image/${ext}`,
        'x-upsert': 'true',
      },
      body: buffer,
    });
    if (!res.ok) throw new Error(`Supabase upload failed (${res.status}): ${await res.text()}`);
    return `${baseUrl}/storage/v1/object/public/${bucket}/${objectKey}`;
  }

  // local fallback: same layout the API server produces, served from /uploads
  const targetFolder = path.join(uploadDir, classSlug, subjectSlug);
  const filePath = path.join(targetFolder, filename);
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(targetFolder, { recursive: true });
    fs.writeFileSync(filePath, buffer);
    stats.filesWritten += 1;
    stats.bytesWritten += buffer.length;
  } else {
    stats.filesReused += 1;
  }
  // relative URL: the frontend prefixes it with the API base (see MathRenderer.tsx)
  return `/uploads/${classSlug}/${subjectSlug}/${filename}`;
}

/** Store one image and return its public URL (deduplicated by content hash). */
async function storeImage(rawBuffer, ext, classSlug, subjectSlug) {
  const hash = crypto.createHash('sha1').update(rawBuffer).digest('hex').slice(0, 16);
  const cacheKey = `${ext}:${hash}`;
  const cached = storedByHash.get(cacheKey);
  if (cached) {
    stats.filesReused += 1;
    return cached;
  }
  const filename = `ptb_${hash}.${ext}`;
  const url = DRY_RUN
    ? (STORAGE_PROVIDER === 'local' ? `/uploads/${classSlug}/${subjectSlug}/${filename}` : `(cloud) ${filename}`)
    : await uploadToCloud(rawBuffer, ext, classSlug, subjectSlug, filename);
  storedByHash.set(cacheKey, url);
  return url;
}

async function convertField(value, ctx, count) {
  if (typeof value !== 'string' || !/<img|data:image/i.test(value)) return { value, changed: false };

  let out = value;
  let changed = false;

  // 1. inline base64 -> file + URL
  const b64Matches = [...value.matchAll(DATA_URI_RE)];
  for (const m of b64Matches) {
    const [full, mime, b64] = m;
    try {
      const buffer = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
      if (!buffer.length) continue;
      const url = await storeImage(buffer, mimeToExt(mime), ctx.classSlug, ctx.subjectSlug);
      out = out.replace(full, url);
      stats.dataUris += 1;
      changed = true;
      count.n += 1;
    } catch (err) {
      stats.errors.push({ id: ctx.id, field: ctx.field, error: `base64: ${err.message}` });
    }
  }

  // 2. images still pointing at the old scraping source -> download once, store, rewrite
  if (FETCH_EXTERNAL) {
    const extMatches = [...out.matchAll(EXTERNAL_IMG_RE)];
    for (const m of extMatches) {
      const [full, url] = m;
      if (url.includes('/uploads/') || url.includes('supabase.co') || url.includes('examforge-uploads')) continue;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = Buffer.from(await res.arrayBuffer());
        const extFromUrl = (url.match(/\.([a-z0-9]+)(?:\?|$)/i) || [, 'png'])[1].toLowerCase();
        const ext = extFromUrl === 'jpeg' ? 'jpg' : extFromUrl;
        const newUrl = await storeImage(buffer, ext, ctx.classSlug, ctx.subjectSlug);
        out = out.split(full).join(`src="${newUrl}"`);
        stats.external += 1;
        changed = true;
        count.n += 1;
      } catch (err) {
        stats.externalFailed += 1;
        stats.errors.push({ id: ctx.id, field: ctx.field, error: `external ${url}: ${err.message}` });
      }
    }
  }

  return { value: out, changed };
}

(async () => {
  console.log(`Provider: ${STORAGE_PROVIDER}${STORAGE_PROVIDER === 'local' ? ` (${uploadDir})` : ''}`);
  console.log(`Mode    : ${DRY_RUN ? 'DRY RUN — nothing is written' : 'WRITE'}`);

  const before = await prisma.$queryRawUnsafe(
    `SELECT pg_total_relation_size('"Question"')::bigint AS bytes`,
  );
  console.log(`Question table before: ${(Number(before[0].bytes) / 1e6).toFixed(0)} MB`);

  let lastId = '00000000-0000-0000-0000-000000000000';
  let page = 0;

  // single scan up-front, then work through the id list in batches
  const IMG_URL = `https?://[^"']+\\.(?:png|jpe?g|gif|webp|svg)`;
  const pending = await prisma.$queryRawUnsafe(
    `SELECT id::text AS id FROM "Question"
      WHERE text ~ 'data:image' OR "textUrdu" ~ 'data:image'
         OR array_to_string(options, '') ~ 'data:image'
         OR array_to_string("optionsUrdu", '') ~ 'data:image'
         OR "matchingPairs"::text ~ 'data:image'
         OR text ~ $1 OR "textUrdu" ~ $1
         OR array_to_string(options, '') ~ $1
         OR array_to_string("optionsUrdu", '') ~ $1
         OR "matchingPairs"::text ~ $1
      ORDER BY id::text`,
    IMG_URL,
  );
  console.log(`Questions holding inline or scraped images: ${pending.length}`);

  for (let offset = 0; offset < pending.length; offset += BATCH) {
    const ids = pending.slice(offset, offset + BATCH);
    page += 1;
    lastId = ids[ids.length - 1].id;

    const rows = await prisma.question.findMany({
      where: { id: { in: ids.map(r => r.id) } },
      select: {
        id: true, classLevel: true, subject: true,
        text: true, textUrdu: true, options: true, optionsUrdu: true, matchingPairs: true,
      },
    });

    for (const row of rows) {
      stats.rowsScanned += 1;
      const ctx = { id: row.id, classSlug: slug(row.classLevel), subjectSlug: slug(row.subject) };
      const update = {};

      for (const field of ['text', 'textUrdu']) {
        const counter = { n: 0 };
        const res = await convertField(row[field], { ...ctx, field }, counter);
        if (res.changed) {
          update[field] = res.value;
          stats.fieldsChanged += counter.n;
        }
      }

      for (const field of ['options', 'optionsUrdu']) {
        const arr = Array.isArray(row[field]) ? row[field] : [];
        let touched = false;
        const next = [];
        for (const item of arr) {
          const counter = { n: 0 };
          const res = await convertField(item, { ...ctx, field }, counter);
          next.push(res.value);
          if (res.changed) { touched = true; stats.fieldsChanged += counter.n; }
        }
        if (touched) update[field] = next;
      }

      // matchingPairs is normally an array, but some rows store a numeric-keyed
      // object or a double-encoded JSON string — handle all three and write back clean JSON.
      let rawPairs = row.matchingPairs;
      if (typeof rawPairs === 'string') {
        try {
          rawPairs = JSON.parse(rawPairs);
          if (typeof rawPairs === 'string') rawPairs = JSON.parse(rawPairs);
        } catch {
          rawPairs = null;
        }
      }
      const isPairArray = Array.isArray(rawPairs);
      const pairEntries = isPairArray
        ? rawPairs.map((value, index) => [index, value])
        : (rawPairs && typeof rawPairs === 'object' ? Object.entries(rawPairs) : []);

      if (pairEntries.length) {
        let touched = typeof row.matchingPairs === 'string'; // rewrite broken double-encoding
        const next = isPairArray ? [] : {};
        for (const [key, pair] of pairEntries) {
          if (!pair || typeof pair !== 'object') {
            if (isPairArray) next.push(pair); else next[key] = pair;
            continue;
          }
          const copy = { ...pair };
          for (const field of ['left', 'right', 'leftUrdu', 'rightUrdu']) {
            const counter = { n: 0 };
            const res = await convertField(copy[field], { ...ctx, field: `matchingPairs.${key}.${field}` }, counter);
            if (res.changed) { copy[field] = res.value; touched = true; stats.fieldsChanged += counter.n; }
          }
          if (isPairArray) next.push(copy); else next[key] = copy;
        }
        if (touched) update.matchingPairs = next;
      }

      if (Object.keys(update).length) {
        stats.rowsUpdated += 1;
        if (!DRY_RUN) {
          try {
            await prisma.question.update({ where: { id: row.id }, data: update });
          } catch (err) {
            stats.errors.push({ id: row.id, error: err.message.split('\n')[0] });
          }
        }
      }
    }

    console.log(`  page ${page}: scanned ${stats.rowsScanned}, updated ${stats.rowsUpdated}, ` +
      `data-uris ${stats.dataUris}, external ${stats.external}, unique files ${storedByHash.size}`);
  }
  if (!DRY_RUN) {
    await prisma.$executeRawUnsafe('VACUUM ANALYZE "Question"');
  }

  const after = await prisma.$queryRawUnsafe(
    `SELECT pg_total_relation_size('"Question"')::bigint AS bytes,
            (SELECT count(*) FROM "Question" WHERE text LIKE '%data:image%' OR "textUrdu" LIKE '%data:image%'
               OR array_to_string(options,'') LIKE '%data:image%' OR array_to_string("optionsUrdu",'') LIKE '%data:image%'
               OR "matchingPairs"::text LIKE '%data:image%')::int AS remaining`,
  );

  console.log('\n=== Summary ===');
  console.log(`rows scanned         : ${stats.rowsScanned}`);
  console.log(`rows updated         : ${stats.rowsUpdated}${DRY_RUN ? ' (dry run)' : ''}`);
  console.log(`fields rewritten     : ${stats.fieldsChanged}`);
  console.log(`inline images moved  : ${stats.dataUris}`);
  console.log(`external downloaded  : ${stats.external} (failed ${stats.externalFailed})`);
  console.log(`unique files stored  : ${storedByHash.size}`);
  console.log(`files written        : ${stats.filesWritten} (${(stats.bytesWritten / 1e6).toFixed(1)} MB)`);
  console.log(`Question table       : ${(Number(before[0].bytes) / 1e6).toFixed(0)} MB -> ${(Number(after[0].bytes) / 1e6).toFixed(0)} MB`);
  console.log(`rows still inline    : ${after[0].remaining}`);
  if (stats.errors.length) {
    console.log(`errors               : ${stats.errors.length} (first 5)`);
    stats.errors.slice(0, 5).forEach(e => console.log(`   ${JSON.stringify(e)}`));
  }

  await prisma.$disconnect();
})().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
