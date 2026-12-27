#!/usr/bin/env node
/**
 * Load test for the question-bank API. Run it on the server itself after deploying
 * to see how many requests/sec your box actually sustains.
 *
 *   node scripts/load-test.cjs                       # localhost:5000, 20 conns, 15 s
 *   node scripts/load-test.cjs --port 5001 --concurrency 50 --seconds 30
 *   node scripts/load-test.cjs --url http://10.0.0.5:5000
 *
 * Requires a SUPER_ADMIN JWT (generated from backend/.env) because every
 * question endpoint is authenticated.
 */

const http = require('http');
const https = require('https');
const path = require('path');
const fs = require('fs');

const BACKEND_DIR = path.join(__dirname, '..', 'backend');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const BASE = arg('url', `http://localhost:${arg('port', '5000')}`);
const CONCURRENCY = Number(arg('concurrency', '20'));
const SECONDS = Number(arg('seconds', '15'));

function makeToken() {
  const envPath = path.join(BACKEND_DIR, '.env');
  if (!fs.existsSync(envPath)) throw new Error(`Missing ${envPath}`);
  require(path.join(BACKEND_DIR, 'node_modules', 'dotenv')).config({ path: envPath });
  const jwt = require(path.join(BACKEND_DIR, 'node_modules', 'jsonwebtoken'));
  const { PrismaClient } = require(path.join(BACKEND_DIR, 'node_modules', '@prisma', 'client'));
  const prisma = new PrismaClient();
  return prisma.user
    .findFirst({ where: { role: 'SUPER_ADMIN' }, select: { id: true, name: true } })
    .then(async (user) => {
      await prisma.$disconnect();
      if (!user) throw new Error('No SUPER_ADMIN user found — seed the database first');
      return jwt.sign({ id: user.id, role: 'SUPER_ADMIN', name: user.name, schoolId: null }, process.env.JWT_SECRET, { expiresIn: '2h' });
    });
}

const SCENARIOS = [
  { label: 'list  class+subject+type (20)', path: '/api/questions?classLevel=Class%2012&subject=Chemistry&type=MCQ&pageSize=20', weight: 4 },
  { label: 'list  class+subject (20)', path: '/api/questions?classLevel=Class%2010&subject=Biology&pageSize=20', weight: 3 },
  { label: 'search free text', path: '/api/questions?q=photosynthesis&pageSize=20', weight: 1 },
  { label: 'curriculum subjects', path: '/api/curriculum/subjects', weight: 2 },
];

const percentile = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : NaN;

(async () => {
  const token = await makeToken();
  const lib = BASE.startsWith('https') ? https : http;
  const agent = new lib.Agent({ keepAlive: true, maxSockets: CONCURRENCY + 10 });

  const call = (pathname) => new Promise((resolve) => {
    const started = process.hrtime.bigint();
    const req = lib.request(`${BASE}${pathname}`, { agent, headers: { Authorization: `Bearer ${token}` } }, (res) => {
      let bytes = 0;
      res.on('data', (c) => { bytes += c.length; });
      res.on('end', () => resolve({ status: res.statusCode, ms: Number(process.hrtime.bigint() - started) / 1e6, bytes }));
    });
    req.on('error', () => resolve({ status: 0, ms: Number(process.hrtime.bigint() - started) / 1e6, bytes: 0 }));
    req.end();
  });

  const run = async (label, pathname, concurrency) => {
    const until = Date.now() + SECONDS * 1000;
    const latencies = [];
    const codes = {};
    let bytes = 0;
    const worker = async () => {
      while (Date.now() < until) {
        const r = await call(pathname);
        codes[r.status] = (codes[r.status] || 0) + 1;
        if (r.status === 200) { latencies.push(r.ms); bytes += r.bytes; }
      }
    };
    const t0 = Date.now();
    await Promise.all(Array.from({ length: concurrency }, worker));
    const dur = (Date.now() - t0) / 1000;
    const sorted = [...latencies].sort((a, b) => a - b);
    const ok = latencies.length;
    console.log(
      `${label.padEnd(30)} rps=${String(Math.round(ok / dur)).padStart(6)}  ` +
      `p50=${percentile(sorted, 0.5).toFixed(0).padStart(5)}ms  p95=${percentile(sorted, 0.95).toFixed(0).padStart(5)}ms  ` +
      `p99=${percentile(sorted, 0.99).toFixed(0).padStart(5)}ms  ` +
      `avgKB=${(bytes / Math.max(ok, 1) / 1024).toFixed(0).padStart(4)}  codes=${JSON.stringify(codes)}`,
    );
    return Math.round(ok / dur);
  };

  console.log(`Target ${BASE} · ${CONCURRENCY} connections · ${SECONDS}s per scenario\n`);
  let total = 0;
  for (const s of SCENARIOS) total += (await run(s.label, s.path, CONCURRENCY)) * s.weight;
  const weighted = Math.round(total / SCENARIOS.reduce((a, s) => a + s.weight, 0));
  console.log(`\nWeighted throughput: ~${weighted} req/s`);
  console.log(`Rule of thumb (1 API call / 10 s per active user): ~${(weighted * 10).toLocaleString()} concurrent active users`);
})();
