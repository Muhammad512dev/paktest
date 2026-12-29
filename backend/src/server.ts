// ... existing imports
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHmac } from 'crypto';
// Fixed: Use namespace import for Prisma to bypass missing generated types in the current environment
import * as Prisma from '@prisma/client';
import dotenv from 'dotenv';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import helmet from 'helmet';
import compression from 'compression';
import cron from 'node-cron';
import studentRoutes from './routes/student';

// ─── Performance: Redis cache + Rate limiters ─────────────────────────────────
import { getOrSet, cacheDelPattern } from './lib/redis';
import { globalLimiter, authLimiter, questionLimiter, aiLimiter, submitLimiter } from './middleware/rateLimiter';


dotenv.config();

// Fixed: Resolve PrismaClient export error by extracting it from the namespace via any casting
const { PrismaClient } = Prisma as any;

// ─── Connection Pooling ────────────────────────────────────────────────────────
// Limits simultaneous DB connections. Without this, 8K users can exhaust
// PostgreSQL's default max_connections (100) and crash the database.
// pgbouncer-style pooling via the connection string is the other approach,
// but Prisma's built-in pool works well for a single-server deployment.
const POOL_SIZE = parseInt(process.env.DATABASE_POOL_SIZE || '20', 10);
const rawDbUrl = process.env.DATABASE_URL || '';
const prismaDbUrl = rawDbUrl
    ? rawDbUrl + (rawDbUrl.includes('?') ? '&' : '?') + `connection_limit=${POOL_SIZE}&pool_timeout=20`
    : undefined;

const prisma = new PrismaClient({
    datasources: prismaDbUrl ? { db: { url: prismaDbUrl } } : undefined,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

const app = express();
// Enable trust proxy for cloud deployment (Render, Vercel, Nginx reverse proxy)
app.set('trust proxy', 1);

// HTTP Security Headers via Helmet
app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: false // API backend, CORS and frontend manage CSP
}) as any);

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;
const AD_SUPPORTED_ACCESS_ENABLED = process.env.AD_SUPPORTED_ACCESS_ENABLED === 'true';
if (!JWT_SECRET) {
    console.error('FATAL: JWT_SECRET environment variable is not set.');
    process.exit(1);
}

// ... (Configuration and Middleware remain unchanged) ...

// Ensure uploads directory exists
const uploadDir = path.join((process as any).cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// Configure Multer Storage
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        // Sanitize filename and prepend timestamp
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, uniqueSuffix + ext);
    }
});

const ALLOWED_FILE_TYPES = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.pdf', '.doc', '.docx', '.xls', '.xlsx'];

const upload = multer({
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ALLOWED_FILE_TYPES.includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error(`File type ${ext} is not allowed`));
        }
    }
});

// --- MIDDLEWARE ---

// 1. CORS Middleware MUST BE FIRST so error responses (429, 500, etc.) include CORS headers
app.use(cors({
    origin: true, // Dynamically reflect requesting origin for Vercel, Render, preview URLs and custom domains
    credentials: true
}));

// 2. Rate Limiting
app.use('/api', globalLimiter as any);
app.use('/api/auth', authLimiter as any);
app.use('/api/ai', aiLimiter as any);
// Add compression for response optimization
app.use(compression() as any);
// Fixed: Cast express.json to any to resolve middleware type mismatch with app.use overloads in TypeScript
app.use(express.json({ limit: '50mb' }) as any);
app.use(express.urlencoded({ limit: '50mb', extended: true }) as any);

// Request Logger Middleware (Debug 404s)
app.use(((req: any, res: any, next: any) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
}) as any);

// Health Check Endpoints (For UptimeRobot / Ping Services to keep Render awake 24/7)
app.get('/health', (_req: any, res: any) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});
app.get('/api/health', (_req: any, res: any) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});

// Serve Uploads Static Folder with CORS headers
app.use('/uploads', ((req: any, res: any, next: any) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
}) as any, express.static(uploadDir) as any);

// Auth Middleware
// Fixed: Use any for req and res to avoid property existence errors in the auth middleware
const authenticate = (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    try {
        const user = jwt.verify(token, JWT_SECRET) as any;
        req.user = user;
        next();
    } catch (e) {
        return res.status(403).json({ error: 'Invalid token' });
    }
};

const hashGuestIp = (ip: string): string => createHmac('sha256', JWT_SECRET || '').update(ip).digest('hex');

const authenticateGuest = async (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Guest session required.' });

    try {
        const claims = jwt.verify(token, JWT_SECRET) as any;
        const ipHash = hashGuestIp(req.ip);
        if (claims.role !== 'GUEST' || !claims.guestWalletId || claims.ipHash !== ipHash) {
            return res.status(403).json({ error: 'Guest session is invalid for this connection.' });
        }

        const wallet = await prisma.guestWallet.findFirst({
            where: { id: claims.guestWalletId, ipHash, expiresAt: { gt: new Date() } }
        });
        if (!wallet) return res.status(403).json({ error: 'Guest session has expired. Start a new guest session.' });
        req.guestWallet = wallet;
        next();
    } catch (error) {
        if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
            return res.status(403).json({ error: 'Guest session is invalid or expired.' });
        }
        console.error('Guest session verification failed:', error);
        res.status(500).json({ error: 'Could not verify guest session.' });
    }
};

const getGeminiKeys = (): string[] => {
    const raw = process.env.GEMINI_API_KEY || '';
    return raw.split(',').map(k => k.trim()).filter(Boolean);
};

const GEMINI_MODELS = ['gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview'];

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const cleanGeminiJSON = (text: string): any => {
    let cleaned = text.trim();
    // Strip markdown code fences (multi-line aware)
    cleaned = cleaned.replace(/^```(?:json)?\s*/im, '').replace(/\s*```\s*$/m, '').trim();
    // Fix trailing commas before } or ]
    cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');

    if (!cleaned || cleaned === '') return {};

    // First try parsing as-is
    try {
        return JSON.parse(cleaned);
    } catch (_) { }

    // Fix unescaped newlines/tabs inside JSON string values
    // Replace raw newlines inside strings with escaped versions
    cleaned = cleaned
        .replace(/\r\n/g, '\\n')
        .replace(/\r/g, '\\n')
        .replace(/\n/g, '\\n')
        .replace(/\t/g, '\\t');

    try {
        return JSON.parse(cleaned);
    } catch (_) { }

    // Try to extract the first valid JSON object/array
    const match = text.match(/[\[{][\s\S]*[\]}]/);
    if (match) {
        let extracted = match[0]
            .replace(/,\s*([}\]])/g, '$1')
            .replace(/\r\n/g, '\\n')
            .replace(/\r/g, '\\n')
            .replace(/\n/g, '\\n')
            .replace(/\t/g, '\\t');
        try {
            return JSON.parse(extracted);
        } catch (_) { }
    }

    // Last resort: try to manually fix common issues
    // Remove any thoughtSignature or other non-JSON fields that Gemini 3.x adds
    const jsonMatch = text.match(/\{[\s\S]*"questions"\s*:\s*\[[\s\S]*\][\s\S]*\}/);
    if (jsonMatch) {
        let lastResort = jsonMatch[0]
            .replace(/,\s*([}\]])/g, '$1')
            .replace(/\r?\n/g, '\\n')
            .replace(/\t/g, '\\t');
        try {
            return JSON.parse(lastResort);
        } catch (_) { }
    }

    console.error('cleanGeminiJSON: All parsing attempts failed. Raw text (first 500 chars):', text.substring(0, 500));
    throw new Error('Failed to parse Gemini response as JSON');
};

const runGemini = async (model: string, parts: any[], json = true) => {
    const keys = getGeminiKeys();
    if (keys.length === 0) throw new Error('Gemini AI is not configured on the server. Set GEMINI_API_KEY.');

    // Build list of models to try: env override first, then requested, then fallbacks
    const envModel = process.env.GEMINI_MODEL;
    const modelsToTry = envModel
        ? [envModel]
        : [model, ...GEMINI_MODELS.filter(m => m !== model)];

    let lastError: Error | null = null;
    const maxRetries = 2;

    for (const currentModel of modelsToTry) {
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            for (let attempt = 0; attempt <= maxRetries; attempt++) {
                try {
                    if (attempt > 0) {
                        console.log(`Retry ${attempt}/${maxRetries} for model ${currentModel}...`);
                        await delay(3000 * attempt); // 3s, 6s backoff
                    }

                    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${currentModel}:generateContent?key=${encodeURIComponent(key)}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ contents: [{ parts }], generationConfig: json ? { responseMimeType: 'application/json', temperature: 0.6 } : { temperature: 0.3 } })
                    });
                    const payload: any = await response.json();

                    if (!response.ok) {
                        const errMsg = payload?.error?.message || `API request failed with status ${response.status}`;
                        // Retryable errors: rate limit, overloaded, high demand
                        if ((response.status === 429 || response.status === 503 || errMsg.includes('high demand') || errMsg.includes('overloaded')) && attempt < maxRetries) {
                            console.warn(`Model ${currentModel} temporarily unavailable (${response.status}), retrying...`);
                            continue;
                        }
                        throw new Error(errMsg);
                    }

                    const text = payload?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('') || '';
                    if (!json) return text.trim();
                    return cleanGeminiJSON(text);

                } catch (e: any) {
                    console.warn(`Gemini [${currentModel}] key ${i + 1}/${keys.length} attempt ${attempt + 1}: ${e.message}`);
                    lastError = e;
                    // If it's a retryable error and we have retries left, continue the retry loop
                    if ((e.message?.includes('high demand') || e.message?.includes('overloaded') || e.message?.includes('429') || e.message?.includes('503')) && attempt < maxRetries) {
                        continue;
                    }
                    break; // Non-retryable error, move to next key/model
                }
            }
        }
    }
    throw new Error(`All Gemini API keys failed. Last error: ${lastError?.message}`);
};

const requireStaffAI = async (req: any, res: any, next: any) => {
    if (req.user?.role === 'STUDENT') return res.status(403).json({ error: 'Student accounts cannot use staff AI tools.' });
    if (req.user?.role === 'SUPER_ADMIN') return next();
    if (!req.user?.schoolId) return res.status(403).json({ error: 'AI tools require a paid school plan.' });

    try {
        const school = await prisma.school.findUnique({
            where: { id: req.user.schoolId },
            select: { subscriptionPlan: true }
        });
        if (!school) return res.status(403).json({ error: 'School plan could not be verified.' });

        const plan = await prisma.subscriptionPlan.findUnique({
            where: { name: school.subscriptionPlan },
            select: { price: true }
        });
        const isFreePlan = school.subscriptionPlan.toLowerCase() === 'starter' || (plan?.price ?? 0) <= 0;
        if (isFreePlan) {
            return res.status(403).json({ error: 'AI generation is not included in the ad-supported plan. Use the question bank or upgrade your plan.' });
        }
        next();
    } catch (error) {
        console.error('Failed to verify school plan for AI access:', error);
        res.status(500).json({ error: 'Could not verify AI access for this school.' });
    }
};

const getPakistanDayStart = (): Date => {
    const nowInPakistan = new Date(Date.now() + 5 * 60 * 60 * 1000);
    nowInPakistan.setUTCHours(0, 0, 0, 0);
    return new Date(nowInPakistan.getTime() - 5 * 60 * 60 * 1000);
};

const getAdSupportedPlan = async (schoolId: string) => {
    if (!AD_SUPPORTED_ACCESS_ENABLED) return false;

    const school = await prisma.school.findUnique({
        where: { id: schoolId },
        select: { subscriptionPlan: true }
    });
    if (!school) throw new Error('School not found.');

    const plan = await prisma.subscriptionPlan.findUnique({
        where: { name: school.subscriptionPlan },
        select: { price: true }
    });
    return school.subscriptionPlan.toLowerCase() === 'starter' || (plan?.price ?? 0) <= 0;
};

class PaperAccessError extends Error {
    statusCode: number;

    constructor(message: string, statusCode: number) {
        super(message);
        this.statusCode = statusCode;
    }
}

app.get('/api/paper-access', authenticate, async (req: any, res: any) => {
    if (req.user.role === 'SUPER_ADMIN') {
        return res.json({ isAdSupported: false, tokenBalance: null, papersGeneratedToday: 0, papersRemainingToday: null, dailyLimit: null, tokensPerPaper: 10, tokensPerAd: 5, rewardAdsAvailable: false });
    }
    if (req.user.role === 'STUDENT') return res.status(403).json({ error: 'Student accounts cannot generate papers.' });
    if (!req.user.schoolId) return res.status(400).json({ error: 'School ID required.' });

    try {
        const [isAdSupported, account] = await Promise.all([
            getAdSupportedPlan(req.user.schoolId),
            prisma.user.findUnique({
                where: { id: req.user.id },
                select: { tokenBalance: true, dailyPaperDate: true, dailyPaperCount: true }
            })
        ]);
        if (!account) return res.status(404).json({ error: 'User not found.' });

        const today = getPakistanDayStart();
        const papersGeneratedToday = account.dailyPaperDate?.getTime() === today.getTime() ? account.dailyPaperCount : 0;
        return res.json({
            isAdSupported,
            tokenBalance: isAdSupported ? account.tokenBalance : null,
            papersGeneratedToday,
            papersRemainingToday: isAdSupported ? Math.max(0, 5 - papersGeneratedToday) : null,
            dailyLimit: isAdSupported ? 5 : null,
            tokensPerPaper: 10,
            tokensPerAd: 5,
            rewardAdsAvailable: false
        });
    } catch (error) {
        console.error('Failed to load paper access status:', error);
        return res.status(500).json({ error: 'Failed to load paper access status.' });
    }
});

app.post('/api/guest/session', authLimiter as any, async (req: any, res: any) => {
    try {
        const ipHash = hashGuestIp(req.ip);
        const now = new Date();
        const wallet = await prisma.guestWallet.create({
            data: { ipHash, expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) }
        });
        const token = jwt.sign(
            { role: 'GUEST', guestWalletId: wallet.id, ipHash },
            JWT_SECRET,
            { expiresIn: '30d' }
        );
        res.json({ token, tokenBalance: wallet.tokenBalance, rewardAdsAvailable: false });
    } catch (error) {
        console.error('Failed to create guest session:', error);
        res.status(500).json({ error: 'Could not start guest paper session.' });
    }
});

app.get('/api/guest/paper-access', authenticateGuest, async (req: any, res: any) => {
    try {
        const today = getPakistanDayStart();
        const usage = await prisma.guestPaperUsage.findUnique({
            where: { ipHash_day: { ipHash: req.guestWallet.ipHash, day: today } },
            select: { paperCount: true }
        });
        const papersGeneratedToday = usage?.paperCount || 0;
        res.json({
            tokenBalance: req.guestWallet.tokenBalance,
            papersGeneratedToday,
            papersRemainingToday: Math.max(0, 3 - papersGeneratedToday),
            dailyLimit: 3,
            tokensPerPaper: 10,
            tokensPerAd: 5,
            rewardAdsAvailable: false
        });
    } catch (error) {
        console.error('Failed to load guest paper access:', error);
        res.status(500).json({ error: 'Failed to load guest paper access.' });
    }
});

app.get('/api/guest/paper-options', authenticateGuest, questionLimiter as any, async (_req: any, res: any) => {
    try {
        const [classRows, subjectRows] = await Promise.all([
            prisma.question.findMany({
                where: { schoolId: null },
                select: { classLevel: true },
                distinct: ['classLevel'],
                orderBy: { classLevel: 'asc' }
            }),
            prisma.question.findMany({
                where: { schoolId: null },
                select: { subject: true },
                distinct: ['subject'],
                orderBy: { subject: 'asc' }
            })
        ]);
        res.json({
            classes: classRows.map((row: any) => row.classLevel).filter(Boolean),
            subjects: subjectRows.map((row: any) => row.subject).filter(Boolean)
        });
    } catch (error) {
        console.error('Failed to load guest question-bank options:', error);
        res.status(500).json({ error: 'Failed to load question-bank options.' });
    }
});

app.get('/api/guest/questions', authenticateGuest, questionLimiter as any, async (req: any, res: any) => {
    const classLevel = typeof req.query.classLevel === 'string' ? req.query.classLevel.trim() : '';
    const subject = typeof req.query.subject === 'string' ? req.query.subject.trim() : '';
    if (!classLevel || !subject) return res.status(400).json({ error: 'Class and subject are required.' });

    try {
        if (req.guestWallet.tokenBalance < 10) {
            return res.status(402).json({ error: 'At least 10 verified tokens are required to access questions for a guest paper.' });
        }
        const usage = await prisma.guestPaperUsage.findUnique({
            where: { ipHash_day: { ipHash: req.guestWallet.ipHash, day: getPakistanDayStart() } },
            select: { paperCount: true }
        });
        if ((usage?.paperCount || 0) >= 3) {
            return res.status(429).json({ error: 'Daily guest limit reached for this internet connection.' });
        }
        const questions = await prisma.question.findMany({
            where: { schoolId: null, classLevel, subject },
            select: {
                id: true,
                text: true,
                textUrdu: true,
                type: true,
                subject: true,
                classLevel: true,
                topic: true,
                marks: true,
                options: true,
                optionsUrdu: true,
                matchingPairs: true,
                imageUrl: true,
                chapter: true,
                medium: true
            },
            orderBy: { createdAt: 'desc' },
            take: 100
        });
        res.json(questions);
    } catch (error) {
        console.error('Failed to load guest questions:', error);
        res.status(500).json({ error: 'Failed to load questions from the public question bank.' });
    }
});

app.post('/api/guest/papers', authenticateGuest, async (req: any, res: any) => {
    const questionIds = Array.isArray(req.body.questionIds)
        ? Array.from(new Set<string>(req.body.questionIds.filter((id: unknown): id is string => typeof id === 'string')))
        : [];
    if (questionIds.length === 0 || questionIds.length > 60) {
        return res.status(400).json({ error: 'Select between 1 and 60 questions.' });
    }

    try {
        const selected = await prisma.question.findMany({
            where: { id: { in: questionIds }, schoolId: null },
            select: {
                id: true,
                text: true,
                textUrdu: true,
                type: true,
                subject: true,
                classLevel: true,
                topic: true,
                marks: true,
                options: true,
                optionsUrdu: true,
                matchingPairs: true,
                imageUrl: true,
                chapter: true,
                medium: true
            }
        });
        if (selected.length !== questionIds.length) {
            return res.status(400).json({ error: 'One or more selected questions are unavailable.' });
        }
        if (selected.some((question: any) => question.classLevel !== selected[0].classLevel || question.subject !== selected[0].subject)) {
            return res.status(400).json({ error: 'A guest paper can only contain questions from one class and subject.' });
        }
        const byId = new Map(selected.map((question: any) => [question.id, question]));
        const orderedQuestions = questionIds.map(id => byId.get(id));
        const today = getPakistanDayStart();
        const now = new Date();

        const result = await prisma.$transaction(async (tx: any) => {
            const walletDebit = await tx.guestWallet.updateMany({
                where: { id: req.guestWallet.id, tokenBalance: { gte: 10 }, expiresAt: { gt: now } },
                data: { tokenBalance: { decrement: 10 } }
            });
            if (walletDebit.count === 0) {
                throw new PaperAccessError('This guest paper requires 10 tokens. Rewarded ads are not available until Google Ad Manager verification is configured.', 402);
            }

            const usage = await tx.guestPaperUsage.upsert({
                where: { ipHash_day: { ipHash: req.guestWallet.ipHash, day: today } },
                create: { ipHash: req.guestWallet.ipHash, day: today, paperCount: 0 },
                update: {}
            });
            const quota = await tx.guestPaperUsage.updateMany({
                where: { id: usage.id, paperCount: { lt: 3 } },
                data: { paperCount: { increment: 1 } }
            });
            if (quota.count === 0) {
                throw new PaperAccessError('Daily guest limit reached: this internet connection can generate up to 3 papers per day.', 429);
            }

            await tx.guestTokenTransaction.create({
                data: { guestWalletId: req.guestWallet.id, amount: -10, type: 'PAPER_GENERATION' }
            });
            const updatedWallet = await tx.guestWallet.findUnique({
                where: { id: req.guestWallet.id },
                select: { tokenBalance: true }
            });
            return updatedWallet;
        });

        res.json({
            title: typeof req.body.title === 'string' ? req.body.title.trim().slice(0, 120) || 'Guest Exam Paper' : 'Guest Exam Paper',
            classLevel: selected[0].classLevel,
            subject: selected[0].subject,
            totalMarks: selected.reduce((total: number, question: any) => total + (Number(question.marks) || 0), 0),
            questions: orderedQuestions,
            tokenBalance: result.tokenBalance,
            papersRemainingToday: Math.max(0, 3 - ((await prisma.guestPaperUsage.findUnique({
                where: { ipHash_day: { ipHash: req.guestWallet.ipHash, day: today } },
                select: { paperCount: true }
            }))?.paperCount || 0))
        });
    } catch (error: any) {
        if (error instanceof PaperAccessError) return res.status(error.statusCode).json({ error: error.message });
        console.error('Failed to generate guest paper:', error);
        res.status(500).json({ error: 'Failed to generate guest paper.' });
    }
});

// AI Health Check â€” returns key status and a test ping to Gemini
app.get('/api/health/ai', async (req: any, res: any) => {
    const keys = getGeminiKeys();
    if (keys.length === 0) {
        return res.json({ status: 'error', connected: false, message: 'GEMINI_API_KEY is not set in environment variables.' });
    }
    try {
        const result: any = await runGemini('gemini-3.5-flash', [{ text: 'Reply with exactly: {"ok":true}' }]);
        if (result?.ok === true) {
            return res.json({ status: 'ok', connected: true, message: `Gemini AI is connected and responding correctly (active keys: ${keys.length}).` });
        }
        return res.json({ status: 'ok', connected: true, message: 'Gemini AI is reachable (response parsed).' });
    } catch (e: any) {
        return res.json({ status: 'error', connected: false, message: e.message || 'Gemini AI key test failed.' });
    }
});

app.post('/api/ai/questions', authenticate, requireStaffAI, async (req: any, res: any) => {
    try {
        const { subject, topic, count, type, difficulty, classLevel, bilingual } = req.body;
        const typeGuide = type === 'MCQ' ? 'For MCQ, include exactly 4 options and the correctAnswer.' : type === 'Match Columns' ? 'For Match Columns, include matchingPairs with left/right values.' : '';
        const prompt = `Generate ${count} academic questions. Subject: ${subject}. Topic: ${topic}. Level: ${classLevel}. Difficulty: ${difficulty}. Type: ${type}. ${bilingual ? 'Include high-quality Urdu translations in textUrdu and optionsUrdu.' : ''} ${typeGuide}
IMPORTANT FORMULA GUIDELINES:
- For mathematical formulas/equations, use LaTeX enclosed in single dollar signs (inline: $x^2 + y^2 = z^2$) or double dollar signs (block: $$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$).
- For chemistry equations and formulas, use mhchem LaTeX syntax: $\\ce{2H2 + O2 -> 2H2O}$, $\\ce{H2SO4}$, $\\ce{Fe^3+ + e- -> Fe^2+}$.

Return JSON only: {"questions":[{"text":"","textUrdu":"","type":"","options":[],"optionsUrdu":[],"matchingPairs":[],"correctAnswer":"","marks":1,"difficulty":"","topic":""}]}.`;
        const result: any = await runGemini('gemini-3.5-flash', [{ text: prompt }]);
        res.json({ questions: (result.questions || []).map((q: any) => ({ id: `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`, subject, topic, classLevel, ...q })) });
    } catch (error: any) { res.status(500).json({ error: error.message || 'AI generation failed' }); }
});

app.post('/api/ai/document', authenticate, requireStaffAI, async (req: any, res: any) => {
    try {
        const { base64Data, mimeType, sections, subject, bilingual } = req.body;
        const requirement = (sections || []).map((s: any) => `${s.count} ${s.type} question(s), ${s.marks} marks each`).join('; ');
        const prompt = `You are an exam paper generator. You MUST read and analyze the uploaded document carefully.

CRITICAL INSTRUCTIONS:
1. READ the entire uploaded document thoroughly first.
2. ALL questions MUST be based ONLY on the content, facts, concepts, and information found in the uploaded document.
3. DO NOT generate random or generic questions. Every question must directly reference specific content from the document.
4. Use exact terminology, names, dates, definitions, and examples from the document.
5. For MCQ options, the correct answer must come from the document, and distractors should be plausible but clearly wrong based on the document content.
6. FORMULAS & EQUATIONS: Format ALL mathematical formulas using LaTeX ($...$ or $$...$$) and ALL chemical formulas/reactions using mhchem ($\\ce{...}$, e.g. $\\ce{2H2 + O2 -> 2H2O}$).

Subject: ${subject}
Required sections: ${requirement}
${bilingual ? 'Include high-quality Urdu translations for each question in textUrdu and optionsUrdu fields.' : ''}

Return ONLY valid JSON in this exact format:
{"questions":[{"text":"question text from document","textUrdu":"","type":"MCQ or Short Answer etc","options":["A","B","C","D"],"optionsUrdu":[],"matchingPairs":[],"correctAnswer":"correct answer from document","marks":1,"difficulty":"Medium","topic":"topic from document"}]}`;
        const result: any = await runGemini('gemini-3.5-flash', [{ inlineData: { mimeType, data: base64Data } }, { text: prompt }]);
        res.json({ questions: (result.questions || []).map((q: any) => ({ id: `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`, subject, ...q })) });
    } catch (error: any) { res.status(500).json({ error: error.message || 'Document AI generation failed' }); }
});

app.post('/api/ai/translate', authenticate, requireStaffAI, async (req: any, res: any) => {
    try { res.json({ text: await runGemini('gemini-3.5-flash', [{ text: `Translate into high-quality Urdu (Nastaliq style). Preserve any LaTeX math ($...$) or chemistry ($\\ce{...}$) formulas unchanged. Return only the translation: ${req.body.text}` }], false) }); }
    catch (error: any) { res.status(500).json({ error: error.message || 'Translation failed' }); }
});

app.post('/api/ai/topics', authenticate, requireStaffAI, async (req: any, res: any) => {
    try { const result: any = await runGemini('gemini-3.5-flash', [{ text: `List 5 curriculum topics for ${req.body.classLevel} ${req.body.subject}. Return JSON only: {"topics":[""]}.` }]); res.json({ topics: result.topics || [] }); }
    catch (error: any) { res.status(500).json({ error: error.message || 'Topic generation failed' }); }
});

app.post('/api/ai/analyze-book', authenticate, requireStaffAI, async (req: any, res: any) => {
    try {
        const { base64Data, mimeType, mode, config } = req.body;
        const prompt = mode === 'QUESTIONS' ? `Generate ${config?.count || 10} exam questions for ${config?.classLevel || ''} ${config?.subject || ''}. Format math using LaTeX ($...$) and chemistry using mhchem ($\\ce{...}$). Return JSON.` : 'Extract the curriculum structure from this textbook. Return JSON.';
        res.json(await runGemini('gemini-3.5-flash', [{ inlineData: { mimeType, data: base64Data } }, { text: prompt }]));
    } catch (error: any) { res.status(500).json({ error: error.message || 'Book analysis failed' }); }
});

const schoolHasOnlineTest = async (schoolId: string): Promise<boolean> => {
    if (!schoolId) return false;
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { subscriptionPlan: true } });
    if (!school?.subscriptionPlan) return false;
    const plan = await prisma.subscriptionPlan.findFirst({ where: { name: school.subscriptionPlan }, select: { features: true } });
    const features = plan?.features || [];
    return Array.isArray(features) && features.some((f: any) => {
        const s = String(f || '').toLowerCase();
        return s.includes('online') && (s.includes('test') || s.includes('exam'));
    });
};

const requireOnlineTestFeature = async (req: any, res: any, next: any) => {
    // Super Admin is not school-scoped
    if (req.user?.role === 'SUPER_ADMIN') return next();

    const schoolId = req.user?.schoolId;
    if (!schoolId) return res.status(400).json({ error: 'No school context' });

    try {
        const enabled = await schoolHasOnlineTest(schoolId);
        if (!enabled) {
            return res.status(403).json({ error: 'Online Test feature is not enabled for your school package. Please upgrade to continue.' });
        }
        next();
    } catch (e) {
        console.error('OnlineTest feature check failed', e);
        return res.status(500).json({ error: 'Failed to validate package features' });
    }
};

// --- HELPER: Exclude Password ---
const excludePassword = (user: any) => {
    if (!user) return null;
    const { password, ...userWithoutPassword } = user;
    return userWithoutPassword;
};

// --- HELPER: Pagination ---
const getPaginationParams = (req: any) => {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const pageSize = Math.min(1000, parseInt(req.query.pageSize) || 20); // Max 1000 per page
    const skip = (page - 1) * pageSize;
    return { page, pageSize, skip };
};

const normalizeQuestionType = (type: any) => {
    const t = String(type ?? '').toLowerCase().trim();
    if (!t) return 'Short Answer';
    if (t === 'mcq' || t.includes('multiple choice') || t.includes('multi choice') || t.includes('objective')) return 'MCQ';
    if (t.includes('match') || t.includes('column')) return 'Match Columns';
    if (t.includes('true') || t.includes('false')) return 'True/False';
    if (t.includes('blank') || t.includes('fill')) return 'Fill in the Blanks';
    if (t.includes('verb')) return 'Forms of Verbs';
    if (t.includes('opposite') || t.includes('antonym')) return 'Words & Opposites';
    if (t.includes('singular') || t.includes('plural') || t.includes('plulrar')) return 'Singular / Plural';
    if (t.includes('meaning') || t.includes('vocab')) return 'Words / Meanings';
    if (t.includes('sentence')) return 'Words / Sentences';
    if (t.includes('gender') || t.includes('masculine') || t.includes('feminine')) return 'Masculine / Feminine';
    if (t.includes('pair of word') || t.includes('pairs of word') || t.includes('homophone')) return 'Pair of Words';
    if (t.includes('numerical') || t.includes('problem')) return 'Numerical Problem';
    if (t.includes('defin')) return 'Definitions';
    if (t.includes('spelling') || t.includes('dictation')) return 'Spelling Check';
    if (t.includes('missing') || t === 'missing word') return 'Missing Word';
    if (t.includes('comprehension') || t.includes('passage')) return 'Comprehension';
    if (t.includes('composition') || t.includes('essay')) return 'Composition / Essay';
    if (t.includes('translat')) return 'Translation';
    if (t.includes('letter') || t.includes('application')) return 'Letter Writing';
    if (t.includes('story') || t.includes('paragraph')) return 'Story / Paragraph Writing';
    if (t.includes('direct') || t.includes('indirect')) return 'Direct / Indirect Speech';
    if (t.includes('active') || t.includes('passive')) return 'Active / Passive Voice';
    if (t.includes('diagram')) return 'Diagram Based';
    if (t.includes('short') || t === 'sq') return 'Short Answer';
    if (t.includes('long') || t === 'lq') return 'Long Answer';
    return String(type ?? '').trim() || 'Short Answer';
};

const inferMedium = (q: any): 'English' | 'Urdu' | 'Bilingual' => {
    const hasEn = typeof q?.text === 'string' && q.text.trim() !== '';
    const hasUr = typeof q?.textUrdu === 'string' && q.textUrdu.trim() !== '';
    if (hasEn && hasUr) return 'Bilingual';
    if (hasUr) return 'Urdu';
    return 'English';
};

// Note: Image/SVG extraction and uploading is handled asynchronously by processQuestionImages
// to upload to permanent cloud storage (Supabase/R2) instead of saving to local ephemeral disk or inlining in Postgres.
function extractAndSaveEmbeddedMedia(content: string, _classLevel?: string, _subject?: string): string {
    return content || '';
}

const ensureStringArray = (val: any): string[] => {
    if (!val) return [];
    if (Array.isArray(val)) return val.map(v => String(v || ''));
    if (typeof val === 'string') {
        try {
            const parsed = JSON.parse(val);
            if (Array.isArray(parsed)) return parsed.map(v => String(v || ''));
        } catch(e) {}
        return [val];
    }
    return [String(val)];
};

const sanitizeQuestionInput = (raw: any, schoolId: string | null) => {
    const q: any = { ...(raw || {}) };

    q.subject = typeof q.subject === 'string' ? q.subject : '';
    q.classLevel = typeof q.classLevel === 'string' ? q.classLevel : '';

    q.type = normalizeQuestionType(q.type);
    q.text = typeof q.text === 'string' ? q.text.trim() : '';
    q.textUrdu = typeof q.textUrdu === 'string' ? q.textUrdu.trim() : '';

    // Handle Pair & Vocabulary questions where statements are omitted
    const isPairOrWordType = [
        'Match Columns', 'Match the Columns', 'Pair of Words', 'Words / Meanings', 'Words Meanings', 
        'Words / Sentences', 'Missing Spelling', 'Missing Letters', 'Synonyms', 'Antonyms', 
        'Definitions', 'Spelling Check', 'Missing Word', 'Fill in the Blanks'
    ].some(t => q.type?.toLowerCase().includes(t.toLowerCase()));

    const isMatchColumns = q.type === 'Match Columns' || (Array.isArray(q.matchingPairs) && q.matchingPairs.length > 0);
    if (isMatchColumns || isPairOrWordType) {
        if (!q.text && !q.textUrdu) {
            if (isMatchColumns) {
                q.text = 'Match the Columns';
                q.textUrdu = 'کالم الف کو کالم ب سے ملائیں';
            } else if (q.type?.includes('Word') || q.type?.includes('Meaning') || q.type?.includes('Pair')) {
                q.text = q.type;
                q.textUrdu = 'الفاظ و معانی / جوڑے';
            } else {
                q.text = q.type || 'Question';
                q.textUrdu = q.type || 'سوال';
            }
        }
    }

    // Fallbacks for missing text / textUrdu to ensure consistency
    if (!q.text && !q.textUrdu) {
        if ((Array.isArray(q.options) && q.options.length > 0) || (Array.isArray(q.optionsUrdu) && q.optionsUrdu.length > 0)) {
            const isSpell = String(q.type || '').toLowerCase().includes('spell');
            q.text = isSpell ? 'Choose the word with correct spelling:' : (q.type || 'Choose the correct option:');
            q.textUrdu = isSpell ? 'درست ہجے (Correct Spelling) والا لفظ منتخب کریں:' : (q.type || 'درست جواب کا انتخاب کریں:');
        }
    } else if (!q.text && q.textUrdu) {
        q.text = q.textUrdu;
    } else if (!q.textUrdu && q.text) {
        q.textUrdu = q.text;
    }

    q.options = ensureStringArray(q.options)
        .map((s: string) => s.trim())
        .filter(Boolean);
    q.optionsUrdu = ensureStringArray(q.optionsUrdu)
        .map((s: string) => s.trim())
        .filter(Boolean);

    // Auto-fallback options for Math/English/Physics/Chemistry where one language options apply to both
    if (q.options.length > 0 && q.optionsUrdu.length === 0) {
        q.optionsUrdu = [...q.options];
    } else if (q.optionsUrdu.length > 0 && q.options.length === 0) {
        q.options = [...q.optionsUrdu];
    }

    if (Array.isArray(q.matchingPairs)) {
        q.matchingPairs = q.matchingPairs.map((pair: any) => ({
            left: typeof pair.left === 'string' ? extractAndSaveEmbeddedMedia(pair.left, q.classLevel, q.subject) : (pair.left || ''),
            right: typeof pair.right === 'string' ? extractAndSaveEmbeddedMedia(pair.right, q.classLevel, q.subject) : (pair.right || ''),
            leftUrdu: typeof pair.leftUrdu === 'string' ? extractAndSaveEmbeddedMedia(pair.leftUrdu, q.classLevel, q.subject) : (pair.leftUrdu || ''),
            rightUrdu: typeof pair.rightUrdu === 'string' ? extractAndSaveEmbeddedMedia(pair.rightUrdu, q.classLevel, q.subject) : (pair.rightUrdu || '')
        }));
    }

    if (q.imageUrl) {
        q.imageUrl = extractAndSaveEmbeddedMedia(q.imageUrl, q.classLevel, q.subject);
    }

    // Ensure arrays required by Prisma schema are always present
    q.sources = ensureStringArray(q.sources).map((s: string) => s.trim()).filter(Boolean);
    if (!q.source && q.sources.length > 0) q.source = q.sources[0];
    if (!Array.isArray(q.sources) || q.sources.length === 0) q.sources = q.source ? [String(q.source)] : [];
    if (q.sources.length === 0) q.sources = ['Model Paper'];
    if (!q.source) q.source = q.sources[0];

    const inferredMedium = inferMedium(q);
    q.medium = inferredMedium;

    if (typeof q.topic !== 'string') q.topic = '';
    if (q.topic.trim() === '') q.topic = 'General';
    if (typeof q.difficulty !== 'string') q.difficulty = 'Medium';
    q.marks = Number.isFinite(Number(q.marks)) ? Number(q.marks) : 1;

    q.schoolId = schoolId;

    return q;
};

// --- HELPER: Validation for Questions ---
const validateQuestion = (question: any): { valid: boolean; errors: string[] } => {
    const errors: string[] = [];

    if (!question.type || String(question.type).trim() === '') errors.push('Question type (type) is required');
    if (!question.subject || String(question.subject).trim() === '') errors.push('Subject (subject) is required');
    if (!question.classLevel || String(question.classLevel).trim() === '') errors.push('Class level (classLevel) is required');
    if (!question.topic || String(question.topic).trim() === '') errors.push('Topic (topic) is required');

    const isMatch = question.type === 'Match Columns' || (Array.isArray(question.matchingPairs) && question.matchingPairs.length > 0);
    const hasPairs = Array.isArray(question.matchingPairs) && question.matchingPairs.length > 0;
    const isPairOrWordType = [
        'Match Columns', 'Match the Columns', 'Pair of Words', 'Words / Meanings', 'Words Meanings', 
        'Words / Sentences', 'Missing Spelling', 'Missing Letters', 'Synonyms', 'Antonyms', 
        'Definitions', 'Spelling Check', 'Missing Word', 'Fill in the Blanks'
    ].some(t => String(question.type || '').toLowerCase().includes(t.toLowerCase()));

    const hasEnText = typeof question.text === 'string' && question.text.trim() !== '';
    const hasUrText = typeof question.textUrdu === 'string' && question.textUrdu.trim() !== '';
    const hasOpts = (Array.isArray(question.options) && question.options.length > 0) || 
                    (Array.isArray(question.optionsUrdu) && question.optionsUrdu.length > 0);

    if (!hasEnText && !hasUrText && !isMatch && !hasPairs && !isPairOrWordType && !hasOpts) {
        errors.push('Question text (text or textUrdu) cannot be empty');
    }

    if (question.type === 'MCQ' || String(question.type || '').toLowerCase().includes('spelling')) {
        const hasEnOpts = Array.isArray(question.options) && question.options.length > 0;
        const hasUrOpts = Array.isArray(question.optionsUrdu) && question.optionsUrdu.length > 0;
        if (!hasEnOpts && !hasUrOpts) {
            errors.push('Options (options or optionsUrdu) required for MCQ/Spelling');
        }
    }

    return { valid: errors.length === 0, errors };
};

// --- HELPER: Audit Logger ---
const trackActivity = async (req: any, type: string, action: string, details?: string) => {
    if (!req.user) return;
    try {
        if (prisma.activityLog) {
            await prisma.activityLog.create({
                data: {
                    userId: req.user.id,
                    userName: req.user.name,
                    schoolId: req.user.schoolId,
                    type,
                    action,
                    details
                }
            });
        }
    } catch (e) {
        console.error("Log failed", e);
    }
};

// --- IN-MEMORY TRANSACTIONS STORE (Fallback) ---
let transactionsStore: any[] = [
    { id: 'tx_1', schoolId: 's1', schoolName: 'Beacon High', amount: 450, currency: '$', date: new Date().toISOString(), status: 'Completed', invoiceId: 'INV-2024-001', type: 'Subscription' },
    { id: 'tx_2', schoolId: 's2', schoolName: 'Green Valley', amount: 120, currency: '$', date: new Date(Date.now() - 86400000).toISOString(), status: 'Completed', invoiceId: 'INV-2024-002', type: 'Service' },
];

// --- STUDENT ROUTES ---
app.use('/api/student', studentRoutes as any);


// 1. File Upload Route (Placed early to avoid conflicts)
app.post('/api/upload', authenticate as any, upload.single('file') as any, async (req: any, res: any) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
    }
    try {
        const storageProvider = (process.env.STORAGE_PROVIDER || 'local').toLowerCase();
        const objectKey = `${req.user.id}/${req.file.filename}`;

        if (storageProvider === 'r2') {
            const endpoint = process.env.R2_ENDPOINT?.replace(/\/$/, '');
            const accessKeyId = process.env.R2_ACCESS_KEY_ID;
            const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
            const bucket = process.env.R2_BUCKET || 'examforge-uploads';
            const publicUrl = process.env.R2_PUBLIC_URL?.replace(/\/$/, '');
            if (!endpoint || !accessKeyId || !secretAccessKey || !publicUrl) {
                throw new Error('Cloudflare R2 is not configured. Set R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_PUBLIC_URL.');
            }

            const client = new S3Client({
                region: 'auto',
                endpoint,
                credentials: { accessKeyId, secretAccessKey },
            });
            const fileBody = await fs.promises.readFile(req.file.path);
            await client.send(new PutObjectCommand({
                Bucket: bucket,
                Key: objectKey,
                Body: fileBody,
                ContentType: req.file.mimetype,
            }));
            await fs.promises.unlink(req.file.path).catch(() => undefined);
            return res.json({ url: `${publicUrl}/${objectKey}`, filename: req.file.filename });
        }

        if (storageProvider === 'supabase') {
            const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
            const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
            const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'examforge-uploads';
            if (!baseUrl || !serviceKey) throw new Error('Supabase storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
            const fileBody = await fs.promises.readFile(req.file.path);
            const storageResponse = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${objectKey}`, {
                method: 'POST', headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, 'Content-Type': req.file.mimetype, 'x-upsert': 'true' }, body: fileBody
            });
            await fs.promises.unlink(req.file.path).catch(() => undefined);
            if (!storageResponse.ok) throw new Error((await storageResponse.text()) || 'Supabase storage upload failed');
            return res.json({ url: `${baseUrl}/storage/v1/object/public/${bucket}/${objectKey}`, filename: req.file.filename });
        }
        const publicBase = process.env.PUBLIC_API_URL?.replace(/\/$/, '') || '';
        return res.json({ url: `${publicBase}/uploads/${req.file.filename}`, filename: req.file.filename });
    } catch (error: any) {
        await fs.promises.unlink(req.file.path).catch(() => undefined);
        return res.status(500).json({ error: error.message || 'File upload failed' });
    }
});

// 2. Auth Routes
app.post('/api/auth/login', async (req: any, res: any) => {
    const { email, password } = req.body;

    try {
        // Auto-seed if database is empty (Fail-safe for first run)
        const userCount = await prisma.user.count();
        if (userCount === 0) {
            const hashedPassword = await bcrypt.hash('password', 10);

            // Create School
            const school = await prisma.school.create({
                data: {
                    name: 'Beacon High International',
                    contactEmail: 'info@beaconhigh.edu',
                    address: '123 Education St, New York, NY',
                    principalName: 'Dr. Robert Smith',
                    contactPhone: '555-0123',
                    subscriptionPlan: 'Enterprise',
                    status: 'Active',
                    validTill: new Date('2025-12-31'),
                    subscriptionStartDate: new Date('2024-01-01'),
                    branding: {
                        themeColor: '#4f46e5',
                        secondaryColor: '#4338ca',
                        lightColor: '#eef2ff',
                        appFont: "'Inter', sans-serif",
                        paperEnglishFont: "'Inter', sans-serif",
                        paperUrduFont: "'Noto Nastaliq Urdu', serif"
                    },
                    stats: { papersCount: 0, teachersCount: 1, studentCount: 0, dailyAiCount: 0, lastAiDate: new Date().toISOString().split('T')[0] }
                }
            });

            // Create Super Admin
            await prisma.user.create({
                data: {
                    email: 'admin@examforge.com',
                    name: 'Platform Administrator',
                    password: hashedPassword,
                    role: 'SUPER_ADMIN',
                    avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=150'
                }
            });

            // Create School Admin
            await prisma.user.create({
                data: {
                    email: 'principal@beaconhigh.edu',
                    name: 'Dr. Robert Smith',
                    password: hashedPassword,
                    role: 'SCHOOL_ADMIN',
                    schoolId: school.id,
                    avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=150'
                }
            });

            console.log("Database auto-seeded on login attempt.");
        }

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) return res.status(401).json({ error: 'User not found' });

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) return res.status(401).json({ error: 'Invalid password' });

        // Update last login
        await prisma.user.update({
            where: { id: user.id },
            data: { lastLogin: new Date() }
        });

        const token = jwt.sign(
            {
                id: user.id,
                role: user.role,
                schoolId: user.schoolId,
                name: user.name,
                assignedSyllabuses: user.assignedSyllabuses || [],
                assignedClasses: user.assignedClasses || [],
                assignedSubjects: user.assignedSubjects || []
            },
            JWT_SECRET,
            { expiresIn: '24h' }
        );

        // Return user WITHOUT password
        res.json({
            token,
            user: excludePassword(user)
        });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/auth/me', authenticate, async (req: any, res: any) => {
    try {
        const user = await prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user) return res.status(404).json({ error: 'User not found' });
        res.json(excludePassword(user));
    } catch (e) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Public Plans Endpoint
app.get('/api/public/plans', async (req: any, res: any) => {
    try {
        const plans = await prisma.subscriptionPlan.findMany({ orderBy: { price: 'asc' } });
        if (!plans || plans.length === 0) {
            return res.json([
                { id: 'starter', name: 'Starter', price: 0, currencySymbol: '$', features: ['50 Papers / Month', 'Basic AI Generation', '2 Staff Accounts', 'Standard Support'], limits: { papers: 50 } },
                { id: 'enterprise', name: 'Enterprise', price: 199, currencySymbol: '$', features: ['Unlimited Papers', 'Fine-tuned AI Models', 'Unlimited Staff', '24/7 Dedicated Support'], limits: { papers: 99999 } }
            ]);
        }
        res.json(plans);
    } catch (e) {
        res.json([
            { id: 'starter', name: 'Starter', price: 0, currencySymbol: '$', features: ['50 Papers / Month', 'Basic AI Generation'], limits: { papers: 50 } },
            { id: 'enterprise', name: 'Enterprise', price: 199, currencySymbol: '$', features: ['Unlimited Papers', 'Fine-tuned AI Models'], limits: { papers: 99999 } }
        ]);
    }
});

// Public School Registration Endpoint
app.post('/api/auth/register-school', async (req: any, res: any) => {
    const { name, principalName, contactEmail, contactPhone, address, adminPassword, subscriptionPlan } = req.body;
    if (!name || !contactEmail || !adminPassword) {
        return res.status(400).json({ error: 'Missing required fields' });
    }

    try {
        const existingUser = await prisma.user.findUnique({ where: { email: contactEmail } });
        if (existingUser) {
            return res.status(400).json({ error: 'Email is already registered.' });
        }

        const selectedPlanName = subscriptionPlan || 'Starter';
        const planRecord = await prisma.subscriptionPlan.findFirst({
            where: { name: { equals: selectedPlanName, mode: 'insensitive' } }
        }).catch(() => null);

        const isFree = planRecord ? planRecord.price === 0 : (selectedPlanName.toLowerCase().includes('starter') || selectedPlanName.toLowerCase().includes('trial'));
        const planName = planRecord ? planRecord.name : selectedPlanName;
        const initialStatus = isFree ? 'Trial' : 'Suspended';
        const validTillDays = isFree ? 14 : 365;

        // For Trial: auto-assign ONLY PTB (Punjab Board / Punjab Textbook Board) syllabus
        let assignedSyllabuses: string[] = [];
        if (isFree) {
            try {
                const ptbSyllabus = await prisma.syllabus.findFirst({
                    where: {
                        OR: [
                            { name: { contains: 'PTB', mode: 'insensitive' } },
                            { name: { contains: 'Punjab', mode: 'insensitive' } },
                            { name: { contains: 'PCTB', mode: 'insensitive' } },
                            { name: { contains: 'Punjab Board', mode: 'insensitive' } }
                        ]
                    },
                    select: { id: true }
                });

                if (ptbSyllabus) {
                    assignedSyllabuses = [ptbSyllabus.id];
                } else {
                    // Fallback to first available syllabus if specific PTB entry is not found
                    const firstSyllabus = await prisma.syllabus.findFirst({ select: { id: true } });
                    if (firstSyllabus) {
                        assignedSyllabuses = [firstSyllabus.id];
                    }
                }
            } catch (e) {
                // Non-critical: proceed with empty list if syllabuses table not ready
            }
        }

        const school = await prisma.school.create({
            data: {
                name,
                principalName: principalName || name,
                contactEmail,
                contactPhone: contactPhone || '',
                address: address || '',
                subscriptionPlan: planName,
                status: initialStatus as any,
                validTill: new Date(Date.now() + validTillDays * 24 * 60 * 60 * 1000),
                subscriptionStartDate: new Date(),
                discount: 0,
                totalPaid: 0,
                assignedSyllabuses,
                stats: { papersCount: 0, teachersCount: 1, studentCount: 0, dailyAiCount: 0, lastAiDate: new Date().toISOString().split('T')[0] }
            }
        });

        const hashedPassword = await bcrypt.hash(adminPassword, 10);
        const user = await prisma.user.create({
            data: {
                name: principalName || name,
                email: contactEmail,
                password: hashedPassword,
                role: 'SCHOOL_ADMIN',
                schoolId: school.id,
                assignedSyllabuses,
                avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(principalName || name)}`
            }
        });

        if (isFree) {
            const token = jwt.sign(
                { id: user.id, role: user.role, schoolId: user.schoolId, name: user.name },
                JWT_SECRET,
                { expiresIn: '24h' }
            );
            return res.json({
                success: true,
                isTrial: true,
                token,
                user: excludePassword(user)
            });
        } else {
            if (prisma.notification) {
                await prisma.notification.create({
                    data: {
                        title: `New ${planName} Plan Request`,
                        message: `Institution "${school.name}" (${school.contactEmail}) registered for the ${planName} plan. Approval required to activate access and generate invoice. [schoolId:${school.id}]`,
                        type: 'WARNING',
                        targetSchoolId: 'ALL',
                        createdBy: 'System'
                    }
                });
            }

            return res.json({
                success: true,
                isTrial: false,
                pending: true,
                message: `Registration successful! Your ${planName} subscription request has been submitted for Super Admin approval. You will receive access once approved.`
            });
        }
    } catch (error: any) {
        console.error("School registration failed", error);
        res.status(500).json({ error: error.message || 'Registration failed' });
    }
});

// AI Usage Tracking Endpoint
app.post('/api/schools/track-ai-usage', authenticate, async (req: any, res: any) => {
    // Skip check for super admin
    if (req.user.role === 'SUPER_ADMIN') {
        return res.json({ success: true, remaining: 9999 });
    }

    const schoolId = req.user.schoolId;
    if (!schoolId) return res.status(400).json({ error: "No school context" });

    try {
        const school = await prisma.school.findUnique({ where: { id: schoolId } });
        if (!school) return res.status(404).json({ error: "School not found" });

        // Get Plan
        const plan = await prisma.subscriptionPlan.findFirst({ where: { name: school.subscriptionPlan } });
        // Use default fallback if plan not found in DB
        const planLimits = plan?.limits || { aiRequestsPerDay: 5 };

        // Trial Logic: Override limit to 1
        const dailyLimit = school.status === 'Trial' ? 1 : (planLimits.aiRequestsPerDay || 5);

        const today = new Date().toISOString().split('T')[0];
        let currentCount = school.stats?.dailyAiCount || 0;
        const lastDate = school.stats?.lastAiDate || '';

        // Reset if new day
        if (lastDate !== today) {
            currentCount = 0;
        }

        if (currentCount >= dailyLimit) {
            return res.status(403).json({
                error: `Daily AI limit reached (${dailyLimit}/${dailyLimit}). Upgrade plan for more.`
            });
        }

        // Increment
        const newStats = {
            ...school.stats,
            dailyAiCount: currentCount + 1,
            lastAiDate: today
        };

        await prisma.school.update({
            where: { id: schoolId },
            data: { stats: newStats }
        });

        res.json({ success: true, remaining: dailyLimit - (currentCount + 1) });

    } catch (e) {
        console.error("AI Tracking Error", e);
        res.status(500).json({ error: "Failed to track AI usage" });
    }
});

// 3. Public Routes
app.get('/api/public/stats', async (req: any, res: any) => {
    try {
        const papers = await prisma.examPaper.count();
        const schools = await prisma.school.count();
        const questions = await prisma.question.count();
        res.json({ papers, schools, questions });
    } catch (e) {
        res.status(500).json({ error: "Failed to fetch stats" });
    }
});

app.get('/api/public/settings', async (req: any, res: any) => {
    try {
        const settings = await prisma.systemSetting.findFirst();
        if (!settings) {
            // Return defaults if DB is empty
            return res.json({
                platformName: 'ExamForge AI',
                platformEmail: 'support@examforge.com',
                platformAddress: '123 Education St, Tech City',
                currencySymbol: '$',
                branding: { themeColor: '#4f46e5' }
            });
        }
        res.json(settings);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Failed to fetch settings" });
    }
});

app.get('/api/public/curriculum', async (req: any, res: any) => {
    try {
        const curriculum = await getOrSet('public:curriculum', 3600, async () => {
            const syllabuses = await prisma.syllabus.findMany();
            const classes = await prisma.classLevel.findMany();
            const subjects = await prisma.subject.findMany();
            const sources = await prisma.source.findMany();
            const allChapters = await prisma.chapter.findMany();
            return {
                syllabuses,
                classes,
                subjects,
                chapters: allChapters,
                sources
            };
        });
        res.json(curriculum);
    } catch (e) {
        res.status(500).json({ error: "Failed to fetch curriculum" });
    }
});

app.post('/api/public/quiz/generate', async (req: any, res: any) => {
    const { board, grade, subject, chapter, sources, count, medium } = req.body;
    try {
        const where: any = { type: 'MCQ' };

        if (subject) where.subject = subject;
        if (grade) where.classLevel = grade;
        if (chapter) where.chapter = chapter;

        if (sources && sources.length > 0 && !sources.includes('All')) {
            where.source = { in: sources };
        }

        if (medium === 'Urdu') {
            where.textUrdu = { not: '' };
        } else if (medium === 'English') {
            where.text = { not: '' };
        } else if (medium === 'Bilingual') {
            where.text = { not: '' };
            where.textUrdu = { not: '' };
        }

        const questions = await prisma.question.findMany({ where, take: 100 });

        if (questions.length === 0) return res.json([]);

        const shuffled = questions.sort(() => 0.5 - Math.random());
        const selected = shuffled.slice(0, parseInt(count) || 10);

        res.json(selected);
    } catch (e) {
        console.error("Quiz gen error:", e);
        res.status(500).json({ error: "Failed to generate quiz" });
    }
});

app.get('/api/public/plans', async (req: any, res: any) => {
    try {
        const plans = await getOrSet('public:plans', 3600, async () => {
            let p = await prisma.subscriptionPlan.findMany({ orderBy: { price: 'asc' } });

            if (p.length === 0) {
                const defaultPlans = [
                    {
                        id: 'starter',
                        name: 'Starter',
                        price: 0,
                        currencySymbol: '$',
                        features: ['50 Papers / Month', 'Basic AI Generation', '2 Staff Accounts', 'Standard Support'],
                        limits: { papers: 50, staff: 2, storageGB: 1, aiRequestsPerDay: 5 }
                    },
                    {
                        id: 'pro',
                        name: 'Professional',
                        price: 49,
                        currencySymbol: '$',
                        features: ['Unlimited Papers', 'Advanced AI Models', '10 Staff Accounts', 'Priority Support'],
                        limits: { papers: 9999, staff: 10, storageGB: 10, aiRequestsPerDay: 50 }
                    },
                    {
                        id: 'enterprise',
                        name: 'Enterprise',
                        price: 199,
                        currencySymbol: '$',
                        features: ['Unlimited Everything', 'Fine-tuned AI Models', 'Unlimited Staff', '24/7 Dedicated Support'],
                        limits: { papers: 99999, staff: 999, storageGB: 100, aiRequestsPerDay: 500 }
                    }
                ];

                try {
                    for (const plan of defaultPlans) {
                        await prisma.subscriptionPlan.create({ data: plan });
                    }
                    p = defaultPlans;
                } catch (seedErr) {
                    p = defaultPlans;
                }
            }
            return p;
        });

        res.json(plans);
    } catch (e) {
        console.error("Error fetching plans:", e);
        res.status(500).json({ error: "Failed to fetch plans" });
    }
});

// 4. Content Routes
app.get('/api/blogs', async (req: any, res: any) => {
    try {
        const blogs = await getOrSet('public:blogs', 1800, async () => {
            return await prisma.blogPost.findMany({ orderBy: { date: 'desc' } });
        });
        res.json(blogs);
    } catch (e) { res.json([]) }
});
app.post('/api/blogs', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const data = sanitizeBlogPayload(req.body);
        const blog = await prisma.blogPost.create({
            data: {
                title: data.title || 'Untitled Post',
                excerpt: data.excerpt ?? '',
                content: data.content ?? '',
                category: data.category ?? 'General',
                author: data.author ?? 'PakParcha AI Team',
                role: data.role ?? null,
                readTime: data.readTime ?? '5 min read',
                image: data.image ?? null,
                featured: Boolean(data.featured),
                ...(data.date ? { date: data.date } : {}),
                // SEO defaults: meta title falls back to the post title, meta description to the excerpt.
                metaTitle: data.metaTitle ?? (data.title || null),
                metaDescription: data.metaDescription ?? (data.excerpt || null),
                slug: data.slug ?? null,
                tags: data.tags ?? []
            }
        });
        await cacheDelPattern('public:blogs*');
        res.json(blog);
    } catch (e: any) {
        console.error('Error creating blog:', e);
        res.status(500).json({ error: e.message || 'Failed to create blog post' });
    }
});
app.delete('/api/blogs/:id', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    await prisma.blogPost.delete({ where: { id: req.params.id } });
    await cacheDelPattern('public:blogs*');
    res.json({ success: true });
});
app.put('/api/blogs/:id', authenticate, async (req: any, res: any) => {
    try {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
        const updateData = sanitizeBlogPayload(req.body);
        const current = await prisma.blogPost.findUnique({ where: { id: req.params.id } });
        if (!current) return res.status(404).json({ error: 'Blog post not found' });
        // Keep SEO fields populated: fall back to title / excerpt when cleared or missing.
        if (updateData.metaTitle !== undefined || !current.metaTitle) {
            updateData.metaTitle = updateData.metaTitle ?? (updateData.title ?? current.title) ?? null;
        }
        if (updateData.metaDescription !== undefined || !current.metaDescription) {
            updateData.metaDescription = updateData.metaDescription ?? (updateData.excerpt ?? current.excerpt) ?? null;
        }
        const updated = await prisma.blogPost.update({
            where: { id: req.params.id },
            data: updateData
        });
        await cacheDelPattern('public:blogs*');
        res.json(updated);
    } catch (e: any) {
        console.error('Error updating blog:', e);
        res.status(500).json({ error: e.message || 'Failed to update blog post' });
    }
});

// ─── Content CMS helpers ─────────────────────────────────────────────────────
// StudyNote.unit is an integer column while the CMS form posts strings (or an
// empty string when left blank), which Prisma rejects with
// "Invalid unit: Expected an integer, but received a string".
const parseUnitValue = (value: any): number | null => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : null;
    const raw = String(value).trim();
    if (!raw) return null;
    const match = raw.match(/\d+/);
    if (!match) return null;
    const parsed = parseInt(match[0], 10);
    return Number.isFinite(parsed) ? parsed : null;
};

// Collapse duplicated prefixes so "Class Class 4" can never be stored.
const normalizeGradeValue = (value: any): string =>
    String(value ?? '').trim().replace(/\s+/g, ' ').replace(/^(class|grade)(\s+(?:class|grade))+/i, '$1');

const cleanOptionalString = (value: any): string | null => {
    if (value === null || value === undefined) return null;
    const trimmed = String(value).trim();
    return trimmed ? trimmed : null;
};

const NOTE_WRITABLE_FIELDS = ['title', 'subject', 'grade', 'board', 'noteType', 'book', 'author', 'fileUrl', 'description', 'scope', 'resource', 'status'] as const;

const sanitizeNotePayload = (body: any, isCreate = false) => {
    const data: any = {};
    for (const key of NOTE_WRITABLE_FIELDS) {
        if (body?.[key] !== undefined) {
            data[key] = typeof body[key] === 'string' ? body[key].trim() : body[key];
        }
    }
    if (body && 'unit' in body) data.unit = parseUnitValue(body.unit);

    if (data.title !== undefined && !data.title) delete data.title;
    if (data.subject !== undefined && !data.subject) delete data.subject;
    if (data.grade !== undefined) {
        data.grade = normalizeGradeValue(data.grade);
        if (!data.grade) delete data.grade;
    }
    if (data.noteType !== undefined) data.noteType = cleanOptionalString(data.noteType);
    if (data.board !== undefined) data.board = cleanOptionalString(data.board);
    if (data.book !== undefined) data.book = cleanOptionalString(data.book);
    if (data.fileUrl !== undefined) data.fileUrl = cleanOptionalString(data.fileUrl);
    if (data.description !== undefined) data.description = cleanOptionalString(data.description);
    if (data.resource !== undefined) data.resource = cleanOptionalString(data.resource);
    if (data.scope !== undefined) {
        const scope = cleanOptionalString(data.scope);
        data.scope = scope ? scope.toUpperCase() : null;
    }
    if (data.author !== undefined) data.author = cleanOptionalString(data.author);
    if (data.status !== undefined) {
        data.status = String(data.status || '').toUpperCase() === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';
    }

    if (isCreate && !data.author) data.author = 'ExamForge';
    // `author` is NOT NULL in the database – never push null on update.
    if (!isCreate && data.author === null) delete data.author;
    return data;
};

const getOptionalAuthUser = (req: any): any => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return null;
    try { return jwt.verify(token, JWT_SECRET) as any; } catch { return null; }
};

const BLOG_WRITABLE_FIELDS = ['title', 'excerpt', 'content', 'category', 'author', 'role', 'readTime', 'image', 'featured', 'date', 'metaTitle', 'metaDescription', 'slug', 'tags'] as const;

const sanitizeBlogPayload = (body: any) => {
    const data: any = {};
    for (const key of BLOG_WRITABLE_FIELDS) {
        if (body?.[key] !== undefined) data[key] = body[key];
    }
    if (data.title !== undefined) data.title = String(data.title || '').trim();
    if (data.excerpt !== undefined) data.excerpt = String(data.excerpt || '').trim();
    if (data.category !== undefined) data.category = String(data.category || '').trim() || 'General';
    if (data.author !== undefined) data.author = String(data.author || '').trim() || 'PakParcha AI Team';
    if (data.metaTitle !== undefined) data.metaTitle = cleanOptionalString(data.metaTitle);
    if (data.metaDescription !== undefined) data.metaDescription = cleanOptionalString(data.metaDescription);
    if (data.slug !== undefined) {
        const slug = cleanOptionalString(data.slug);
        data.slug = slug ? slug.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '') : null;
    }
    if (data.tags !== undefined) {
        const raw = Array.isArray(data.tags) ? data.tags : String(data.tags || '').split(',');
        data.tags = raw.map((t: any) => String(t || '').trim()).filter(Boolean);
    }
    if (data.date !== undefined) {
        const d = new Date(data.date);
        data.date = Number.isNaN(d.getTime()) ? undefined : d;
        if (data.date === undefined) delete data.date;
    }
    return data;
};

app.get('/api/notes', async (req: any, res: any) => {
    try {
        const search = String(req.query.search || '').trim();
        const subject = String(req.query.subject || '').trim();
        const grade = String(req.query.grade || '').trim();
        const board = String(req.query.board || '').trim();
        const noteType = String(req.query.noteType || '').trim();

        // Drafts are only returned to an authenticated Super Admin using the CMS.
        const wantsDrafts = String(req.query.includeDrafts || '') === 'true';
        const requester = wantsDrafts ? getOptionalAuthUser(req) : null;
        const isAdminRequest = wantsDrafts && requester?.role === 'SUPER_ADMIN';

        const cacheKey = `notes:${isAdminRequest ? 'adm' : 'pub'}:s=${search}:sub=${subject}:g=${grade}:b=${board}:nt=${noteType}`;
        const notes = await getOrSet(cacheKey, 900, async () => {
            const where: any = {};
            if (!isAdminRequest) where.status = { not: 'DRAFT' };
            if (subject) where.subject = { contains: subject, mode: 'insensitive' };
            
            if (grade) {
                const rawNum = grade.replace(/[^0-9]/g, '');
                if (rawNum) {
                    where.OR = [
                        { grade: { equals: grade, mode: 'insensitive' } },
                        { grade: { equals: rawNum, mode: 'insensitive' } },
                        { grade: { contains: `Class ${rawNum}`, mode: 'insensitive' } },
                        { grade: { contains: `Grade ${rawNum}`, mode: 'insensitive' } }
                    ];
                } else {
                    where.grade = { contains: grade, mode: 'insensitive' };
                }
            }

            if (board) {
                const boardKeyword = board.split('(')[0].trim() || board.trim();
                where.board = { contains: boardKeyword, mode: 'insensitive' };
            }

            if (noteType) {
                if (noteType.toLowerCase() === 'textbook' || noteType.toLowerCase() === 'book') {
                    const bookOr = [
                        { noteType: { contains: 'Textbook', mode: 'insensitive' } },
                        { noteType: { contains: 'Book', mode: 'insensitive' } }
                    ];
                    if (where.OR) {
                        where.AND = [{ OR: where.OR }, { OR: bookOr }];
                        delete where.OR;
                    } else {
                        where.OR = bookOr;
                    }
                } else {
                    where.noteType = { contains: noteType, mode: 'insensitive' };
                }
            }

            if (search) {
                const searchOr = [
                    { title: { contains: search, mode: 'insensitive' } },
                    { subject: { contains: search, mode: 'insensitive' } },
                    { author: { contains: search, mode: 'insensitive' } },
                    { book: { contains: search, mode: 'insensitive' } },
                    { description: { contains: search, mode: 'insensitive' } }
                ];
                if (where.AND) {
                    where.AND.push({ OR: searchOr });
                } else if (where.OR) {
                    where.AND = [
                        { OR: where.OR },
                        { OR: searchOr }
                    ];
                    delete where.OR;
                } else {
                    where.OR = searchOr;
                }
            }

            return await prisma.studyNote.findMany({ where, orderBy: { createdAt: 'desc' } });
        });
        res.json(notes);
    } catch (e) {
        res.json([]);
    }
});

app.post('/api/notes', authenticate, async (req: any, res: any) => {
    try {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
        const data = sanitizeNotePayload(req.body, true);
        if (!data.title || !data.subject || !data.grade) {
            return res.status(400).json({ error: 'Title, subject, and grade are required' });
        }
        const note = await prisma.studyNote.create({ data });
        await cacheDelPattern('notes:*');
        res.json(note);
    } catch (e: any) {
        console.error('Error creating note:', e);
        res.status(500).json({ error: e.message || 'Failed to create note' });
    }
});

app.delete('/api/notes/:id', authenticate, async (req: any, res: any) => {
    try {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
        await prisma.studyNote.delete({ where: { id: req.params.id } });
        await cacheDelPattern('notes:*');
        res.json({ success: true });
    } catch (e: any) {
        console.error('Error deleting note:', e);
        res.status(500).json({ error: e.message || 'Failed to delete note' });
    }
});

app.put('/api/notes/:id', authenticate, async (req: any, res: any) => {
    try {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
        const updateData = sanitizeNotePayload(req.body);
        for (const required of ['title', 'subject', 'grade'] as const) {
            if (req.body?.[required] !== undefined && !updateData[required]) {
                return res.status(400).json({ error: `${required.charAt(0).toUpperCase() + required.slice(1)} cannot be empty` });
            }
        }
        const updated = await prisma.studyNote.update({
            where: { id: req.params.id },
            data: updateData
        });
        await cacheDelPattern('notes:*');
        res.json(updated);
    } catch (e: any) {
        console.error('Error updating note:', e);
        res.status(500).json({ error: e.message || 'Failed to update note' });
    }
});

app.get('/api/past-papers', async (req: any, res: any) => {
    try {
        if (req.query.filters === 'true') {
            const filters = await getOrSet('past-papers:filters', 3600, async () => {
                const [boards, levels, subjects, years] = await Promise.all([
                    prisma.pastPaper.groupBy({ by: ['board'], orderBy: { board: 'asc' } }),
                    prisma.pastPaper.groupBy({ by: ['level'], orderBy: { level: 'asc' } }),
                    prisma.pastPaper.groupBy({ by: ['subject'], where: { subject: { not: null } }, orderBy: { subject: 'asc' } }),
                    prisma.pastPaper.groupBy({ by: ['year'], orderBy: { year: 'desc' } })
                ]);
                return {
                    boards: boards.map((item: any) => item.board),
                    levels: levels.map((item: any) => item.level),
                    subjects: subjects.map((item: any) => item.subject),
                    years: years.map((item: any) => String(item.year))
                };
            });
            return res.json(filters);
        }

        const { skip, pageSize, page } = getPaginationParams(req);
        const search = String(req.query.search || '').trim();
        const board = String(req.query.board || '').trim();
        const level = String(req.query.level || '').trim();
        const subject = String(req.query.subject || '').trim();
        const year = Number(req.query.year);

        const cacheKey = `past-papers:p=${page}:ps=${pageSize}:s=${search}:b=${board}:l=${level}:sub=${subject}:y=${year}`;
        const result = await getOrSet(cacheKey, 900, async () => {
            const where: any = {};
            if (board) where.board = { equals: board, mode: 'insensitive' };
            if (level) where.level = { equals: level, mode: 'insensitive' };
            if (subject) where.subject = { equals: subject, mode: 'insensitive' };
            if (Number.isInteger(year) && year > 0) where.year = year;
            if (search) {
                where.OR = [
                    { title: { contains: search, mode: 'insensitive' } },
                    { board: { contains: search, mode: 'insensitive' } },
                    { level: { contains: search, mode: 'insensitive' } },
                    { subject: { contains: search, mode: 'insensitive' } },
                    ...(Number.isInteger(Number(search)) ? [{ year: Number(search) }] : [])
                ];
            }

            const [papers, total] = await Promise.all([
                prisma.pastPaper.findMany({ where, orderBy: [{ year: 'desc' }, { createdAt: 'desc' }], skip, take: pageSize }),
                prisma.pastPaper.count({ where })
            ]);
            return { data: papers, pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } };
        });
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch past papers' });
    }
});

app.post('/api/past-papers', authenticate, async (req: any, res: any) => {
    try {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
        const { title, year, board, level, subject, fileUrl } = req.body;
        if (!title || !board || !level) {
            return res.status(400).json({ error: 'Title, board, and level are required' });
        }
        const paper = await prisma.pastPaper.create({
            data: {
                title,
                year: Number(year) || new Date().getFullYear(),
                board,
                level,
                subject: subject || null,
                fileUrl: fileUrl || null
            }
        });
        await cacheDelPattern('past-papers:*');
        res.json(paper);
    } catch (e: any) {
        console.error('Error creating past paper:', e);
        res.status(500).json({ error: e.message || 'Failed to create past paper' });
    }
});

app.delete('/api/past-papers/:id', authenticate, async (req: any, res: any) => {
    try {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
        await prisma.pastPaper.delete({ where: { id: req.params.id } });
        await cacheDelPattern('past-papers:*');
        res.json({ success: true });
    } catch (e: any) {
        console.error('Error deleting past paper:', e);
        res.status(500).json({ error: e.message || 'Failed to delete past paper' });
    }
});
app.put('/api/past-papers/:id', authenticate, async (req: any, res: any) => {
    try {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
        const { id, createdAt, updatedAt, ...updateData } = req.body;
        if (updateData.year) updateData.year = Number(updateData.year);
        const updated = await prisma.pastPaper.update({
            where: { id: req.params.id },
            data: updateData
        });
        await cacheDelPattern('past-papers:*');
        res.json(updated);
    } catch (e: any) {
        console.error('Error updating past paper:', e);
        res.status(500).json({ error: e.message || 'Failed to update past paper' });
    }
});

app.post('/api/contact', async (req: any, res: any) => {
    try {
        const { firstName, lastName, email, message } = req.body;
        if (prisma.contactQuery) {
            const query = await prisma.contactQuery.create({ data: { firstName, lastName, email, message } });
            res.json(query);
        } else {
            res.json({ success: true });
        }
    } catch (e) {
        res.status(500).json({ error: "Failed to submit query" });
    }
});

app.get('/api/contact', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        res.json(await prisma.contactQuery.findMany({ orderBy: { createdAt: 'desc' } }));
    } catch (e) {
        res.status(500).json({ error: "Failed to fetch queries" });
    }
});

// 5. School & User Management Routes
app.get('/api/schools', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });

    try {
        const { skip, pageSize, page } = getPaginationParams(req);

        const [schools, total] = await Promise.all([
            prisma.school.findMany({
                orderBy: { createdAt: 'desc' },
                include: {
                    _count: {
                        select: { papers: true, users: true }
                    }
                },
                skip,
                take: pageSize
            }),
            prisma.school.count()
        ]);

        const mapped = schools.map((s: any) => ({
            ...s,
            stats: {
                papersCount: s._count?.papers || 0,
                teachersCount: s._count?.users || 0,
                studentCount: 0,
                dailyAiCount: s.stats?.dailyAiCount || 0,
                lastAiDate: s.stats?.lastAiDate || ''
            }
        }));

        res.json({
            data: mapped,
            pagination: {
                page,
                pageSize,
                total,
                pages: Math.ceil(total / pageSize)
            }
        });
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch schools' });
    }
});

app.get('/api/schools/:id', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN' && req.user.schoolId !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' });
    }

    const school = await prisma.school.findUnique({
        where: { id: req.params.id },
        include: { _count: { select: { papers: true, users: true } } }
    });

    if (!school) return res.status(404).json({ error: "School not found" });

    res.json({
        ...school,
        stats: {
            papersCount: school._count?.papers || 0,
            teachersCount: school._count?.users || 0,
            studentCount: 1200,
            dailyAiCount: school.stats?.dailyAiCount || 0,
            lastAiDate: school.stats?.lastAiDate || ''
        }
    });
});

app.get('/api/teacher/stats', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'TEACHER') return res.status(403).json({ error: 'Forbidden' });

    const submissionWhere: any = {
        paper: { schoolId: req.user.schoolId }
    };

    let paperFilter: any = {};

    // 1. Class Isolation
    if (req.user.assignedClasses?.length > 0) {
        // Filter students by class IDs
        submissionWhere.student = { classId: { in: req.user.assignedClasses } };

        // Filter papers by class names (for papers created for these classes)
        const classNames = await prisma.classLevel.findMany({
            where: { id: { in: req.user.assignedClasses } },
            select: { name: true }
        });
        const names = classNames.map((c: any) => c.name);
        paperFilter.classLevel = { in: names };
    }

    // 2. Subject Isolation
    if (req.user.assignedSubjects?.length > 0) {
        const subjects = await prisma.subject.findMany({
            where: { id: { in: req.user.assignedSubjects } },
            select: { name: true }
        });
        const names = subjects.map((s: any) => s.name);
        paperFilter.subject = { in: names };
    } else if (req.user.assignedSyllabuses?.length > 0) {
        paperFilter.subject = { in: req.user.assignedSyllabuses };
    }

    if (Object.keys(paperFilter).length > 0) {
        submissionWhere.paper = { ...submissionWhere.paper, ...paperFilter };
    }

    const [submissions, papersCount, studentCount] = await Promise.all([
        prisma.examSubmission.findMany({
            where: { ...submissionWhere, isGraded: true },
            select: { totalScore: true, paper: { select: { totalMarks: true } } }
        }),
        prisma.examPaper.count({
            where: {
                schoolId: req.user.schoolId,
                ...paperFilter
            }
        }),
        prisma.student.count({
            where: {
                schoolId: req.user.schoolId,
                classId: req.user.assignedClasses?.length > 0 ? { in: req.user.assignedClasses } : undefined
            }
        })
    ]);

    const totalSubmissions = submissions.length;
    const avgScore = totalSubmissions > 0
        ? Math.round(submissions.reduce((a: number, s: any) => a + ((s.totalScore / (s.paper.totalMarks || 1)) * 100), 0) / totalSubmissions)
        : 0;

    res.json({
        papersCount,
        studentCount,
        avgScore: `${avgScore}%`,
        submissionsCount: totalSubmissions
    });
});

app.post('/api/schools', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });

    const { stats, id, adminPassword, _count, users, papers, activityLogs, ...data } = req.body;

    try {
        const school = await prisma.school.create({
            data: {
                ...data,
                validTill: new Date(data.validTill),
                subscriptionStartDate: new Date(data.subscriptionStartDate),
                stats: { papersCount: 0, teachersCount: 1, studentCount: 0, dailyAiCount: 0, lastAiDate: new Date().toISOString().split('T')[0] }
            }
        });

        if (data.contactEmail && adminPassword) {
            const hash = await bcrypt.hash(adminPassword, 10);
            await prisma.user.create({
                data: {
                    name: data.principalName,
                    email: data.contactEmail,
                    password: hash,
                    role: 'SCHOOL_ADMIN',
                    schoolId: school.id,
                    assignedSyllabuses: school.assignedSyllabuses || [],
                    avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(data.principalName)}`
                }
            });
        }

        await trackActivity(req, 'SCHOOL', `Onboarded ${school.name}`);
        res.json(school);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Creation failed" });
    }
});

app.put('/api/schools/:id', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN' && req.user.schoolId !== req.params.id) return res.status(403).json({ error: 'Forbidden' });

    const { stats, _count, users, papers, activityLogs, id, ...data } = req.body;

    if (data.validTill) data.validTill = new Date(data.validTill);
    if (data.subscriptionStartDate) data.subscriptionStartDate = new Date(data.subscriptionStartDate);

    const school = await prisma.school.update({
        where: { id: req.params.id },
        data
    });
    await trackActivity(req, 'SCHOOL', `Updated school settings`);
    res.json(school);
});

app.delete('/api/schools/:id', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    await prisma.school.delete({ where: { id: req.params.id } });
    res.json({ success: true });
});

// Approve Pending School Subscription Request
app.post('/api/schools/:id/approve', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });

    try {
        const schoolId = req.params.id;
        const school = await prisma.school.findUnique({ where: { id: schoolId } });
        if (!school) return res.status(404).json({ error: 'School not found' });

        const plan = await prisma.subscriptionPlan.findFirst({ where: { name: school.subscriptionPlan } });
        const price = plan?.price ?? (school.subscriptionPlan === 'Enterprise' ? 199 : 0);
        const currency = plan?.currencySymbol || '$';

        const updatedSchool = await prisma.school.update({
            where: { id: schoolId },
            data: {
                status: 'Active',
                totalPaid: { increment: price },
                subscriptionStartDate: new Date(),
                validTill: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
            }
        });

        const invoiceId = `INV-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
        let newTx: any = null;

        try {
            newTx = await prisma.transaction.create({
                data: {
                    schoolId: school.id,
                    schoolName: school.name,
                    amount: price,
                    currency: currency,
                    date: new Date(),
                    status: 'Completed',
                    invoiceId: invoiceId,
                    type: 'Subscription'
                }
            });
        } catch (txErr) {
            newTx = {
                id: `tx_${Date.now()}`,
                schoolId: school.id,
                schoolName: school.name,
                amount: price,
                currency: currency,
                date: new Date().toISOString(),
                status: 'Completed',
                invoiceId: invoiceId,
                type: 'Subscription'
            };
            transactionsStore.unshift(newTx);
        }

        if (prisma.notification) {
            await prisma.notification.deleteMany({
                where: { message: { contains: `[schoolId:${school.id}]` } }
            }).catch(() => null);
        }

        await trackActivity(req, 'SCHOOL', `Approved ${school.name} (${school.subscriptionPlan}) - Invoice ${invoiceId}`);

        res.json({
            success: true,
            school: updatedSchool,
            transaction: newTx
        });
    } catch (e: any) {
        console.error("Failed to approve school", e);
        res.status(500).json({ error: e.message || 'Approval failed' });
    }
});

// Users
app.get('/api/users', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });

    try {
        const { skip, pageSize, page } = getPaginationParams(req);
        const [users, total] = await Promise.all([
            prisma.user.findMany({
                skip,
                take: pageSize,
                orderBy: { createdAt: 'desc' },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    schoolId: true,
                    createdAt: true
                }
            }),
            prisma.user.count()
        ]);

        res.json({
            data: users,
            pagination: {
                page,
                pageSize,
                total,
                pages: Math.ceil(total / pageSize)
            }
        });
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

app.post('/api/users', authenticate, async (req: any, res: any) => {
    const { name, email, password, role, schoolId, assignedSyllabuses, assignedClasses, assignedSubjects, avatar } = req.body;

    if (!password) return res.status(400).json({ error: "Password required" });
    const hash = await bcrypt.hash(password, 10);

    try {
        const payload: any = {
            name,
            email,
            password: hash,
            role,
            avatar: avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}`,
            lastLogin: null,
            assignedSyllabuses: assignedSyllabuses || req.body.subjects || [],
            assignedClasses: assignedClasses || [],
            assignedSubjects: assignedSubjects || []
        };

        if (role !== 'SUPER_ADMIN' && schoolId && schoolId.trim() !== '') {
            payload.schoolId = schoolId;
        } else {
            payload.schoolId = null;
        }

        const user = await prisma.user.create({ data: payload });
        res.json(excludePassword(user));
    } catch (e: any) {
        console.error("User creation failed:", e.message);
        res.status(500).json({ error: "User creation failed." });
    }
});

app.put('/api/users/:id', authenticate, async (req: any, res: any) => {
    // Authorization: only SUPER_ADMIN and SCHOOL_ADMIN can update users, or user updating themselves
    if (req.user.role !== 'SUPER_ADMIN' && req.user.role !== 'SCHOOL_ADMIN' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Not authorized to update this user' });
    }
    // Prevent non-super-admins from escalating roles
    if (req.body.role === 'SUPER_ADMIN' && req.user.role !== 'SUPER_ADMIN') {
        return res.status(403).json({ error: 'Cannot assign SUPER_ADMIN role' });
    }

    const { password, school, papers, activityLogs, id, subjects, assignedClasses, assignedSubjects, ...data } = req.body;

    if (subjects) data.assignedSyllabuses = subjects;
    if (assignedClasses) data.assignedClasses = assignedClasses;
    if (assignedSubjects) data.assignedSubjects = assignedSubjects;

    if (password && password.length > 0) {
        data.password = await bcrypt.hash(password, 10);
    }
    if (data.schoolId === '') data.schoolId = null;

    try {
        const user = await prisma.user.update({
            where: { id: req.params.id },
            data
        });
        res.json(excludePassword(user));
    } catch (e) {
        res.status(500).json({ error: "Update failed" });
    }
});

app.delete('/api/users/:id', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN' && req.user.role !== 'SCHOOL_ADMIN') {
        return res.status(403).json({ error: 'Not authorized to delete users' });
    }
    try {
        await prisma.user.delete({ where: { id: req.params.id } });
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Delete failed' });
    }
});

// Staff
app.get('/api/staff', authenticate, async (req: any, res: any) => {
    if (!req.user?.schoolId) return res.json([]);
    const staff = await prisma.user.findMany({
        where: { schoolId: req.user.schoolId, role: { not: 'SUPER_ADMIN' } }
    });
    res.json(staff.map((u: any) => ({
        ...excludePassword(u),
        subjects: u.assignedSyllabuses || []
    })));
});

// --- STUDENT MANAGEMENT (FOR SCHOOL ADMINS) ---
app.get('/api/students', authenticate, requireOnlineTestFeature as any, async (req: any, res: any) => {
    if (!req.user?.schoolId) return res.json({ data: [], pagination: { page: 1, pageSize: 20, total: 0, pages: 0 } });
    try {
        const { skip, pageSize, page } = getPaginationParams(req);
        const where: any = { schoolId: req.user.schoolId };

        // Add filter support
        if (req.query.classId) {
            where.classId = req.query.classId;
        }

        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        if (q) {
            where.OR = [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { rollNo: { contains: q, mode: 'insensitive' } }
            ];
        }

        const [students, total] = await Promise.all([
            prisma.student.findMany({
                where,
                include: { classLevel: { select: { name: true } } },
                skip,
                take: pageSize,
                orderBy: { createdAt: 'desc' }
            }),
            prisma.student.count({ where })
        ]);

        res.json({
            data: students,
            pagination: {
                page,
                pageSize,
                total,
                pages: Math.ceil(total / pageSize)
            }
        });
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch students' });
    }
});

app.post('/api/students', authenticate, requireOnlineTestFeature as any, async (req: any, res: any) => {
    if (req.user.role !== 'SCHOOL_ADMIN' && req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { password, ...data } = req.body;
    const hash = await bcrypt.hash(password || 'student123', 10);
    try {
        const student = await prisma.student.create({
            data: { ...data, password: hash, schoolId: req.user.schoolId || data.schoolId }
        });
        res.json(student);
    } catch (e) { res.status(500).json({ error: "Failed to create student" }); }
});

app.post('/api/students/bulk', authenticate, requireOnlineTestFeature as any, async (req: any, res: any) => {
    if (req.user.role !== 'SCHOOL_ADMIN' && req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { students } = req.body;
    if (!Array.isArray(students)) return res.status(400).json({ error: "Invalid data format" });

    try {
        const hash = await bcrypt.hash('student123', 10);
        const created = await Promise.all(students.map(s => {
            const { id, classLevel, ...studentData } = s; // Remove UI added fields
            return prisma.student.create({
                data: {
                    ...studentData,
                    password: hash,
                    schoolId: req.user.schoolId
                }
            });
        }));
        res.json({ success: true, count: created.length });
    } catch (e) { res.status(500).json({ error: "Bulk import failed" }); }
});

app.put('/api/students/:id', authenticate, requireOnlineTestFeature as any, async (req: any, res: any) => {
    if (req.user.role !== 'SCHOOL_ADMIN' && req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { password, classLevel, id, ...data } = req.body;

    if (password && password.length > 0) {
        data.password = await bcrypt.hash(password, 10);
    }

    try {
        const student = await prisma.student.update({
            where: { id: req.params.id, schoolId: req.user.schoolId },
            data
        });
        res.json(student);
    } catch (e) {
        res.status(500).json({ error: "Update failed" });
    }
});


app.delete('/api/students/:id', authenticate, requireOnlineTestFeature as any, async (req: any, res: any) => {
    await prisma.student.deleteMany({
        where: { id: req.params.id, schoolId: req.user.schoolId }
    });
    res.json({ success: true });
});

// --- TEACHER GRADING ---
app.get('/api/teacher/submissions', authenticate, requireOnlineTestFeature as any, async (req: any, res: any) => {
    if (req.user.role !== 'TEACHER' && req.user.role !== 'SCHOOL_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const { skip, pageSize, page } = getPaginationParams(req);
        const where: any = { paper: { schoolId: req.user.schoolId } };

        // Data Isolation for Teachers
        if (req.user.role === 'TEACHER') {
            // 1. Filter by assigned subjects (resolve IDs to names for ExamPaper match)
            if (req.user.assignedSubjects?.length > 0) {
                const subjects = await prisma.subject.findMany({
                    where: { id: { in: req.user.assignedSubjects } },
                    select: { name: true }
                });
                const subjectNames = subjects.map((s: any) => s.name);
                where.paper.subject = { in: subjectNames };
            } else if (req.user.assignedSyllabuses?.length > 0) {
                where.paper.subject = { in: req.user.assignedSyllabuses };
            }

            // 2. Filter by assigned classes (both student.classId and paper.classLevel)
            if (req.user.assignedClasses?.length > 0) {
                // IDs for student filtering
                where.student = { classId: { in: req.user.assignedClasses } };

                // Names for paper filtering
                const classLevels = await prisma.classLevel.findMany({
                    where: { id: { in: req.user.assignedClasses } },
                    select: { name: true }
                });
                const classNames = classLevels.map((c: any) => c.name);
                where.paper.classLevel = { in: classNames };
            }
        }

        // --- NEW FILTERS ---
        const { classId, startDate, endDate, isGraded, paperId, studentId, q } = req.query;

        if (classId) {
            where.student = { ...(where.student || {}), classId };
        }

        if (paperId) {
            where.paperId = paperId;
        }

        if (studentId) {
            where.studentId = studentId;
        }

        if (typeof q === 'string' && q.trim()) {
            where.OR = [
                { student: { name: { contains: q.trim(), mode: 'insensitive' } } },
                { student: { rollNo: { contains: q.trim(), mode: 'insensitive' } } },
                { paper: { title: { contains: q.trim(), mode: 'insensitive' } } }
            ];
        }

        if (isGraded !== undefined) {
            where.isGraded = isGraded === 'true';
        }

        if (startDate || endDate) {
            where.submittedAt = {};
            if (startDate) where.submittedAt.gte = new Date(startDate as string);
            if (endDate) where.submittedAt.lte = new Date(endDate as string);
        }

        const [submissions, total] = await Promise.all([
            prisma.examSubmission.findMany({
                where,
                include: {
                    student: { select: { name: true, rollNo: true } },
                    paper: true
                },
                orderBy: { submittedAt: 'desc' },
                skip,
                take: pageSize
            }),
            prisma.examSubmission.count({ where })
        ]);

        // Dynamic Status Sync
        const processed = submissions.map((s: any) => {
            const answers = s.answers as any;
            let hasSubjective = false;
            Object.values(answers).forEach((ans: any) => {
                if (ans && !ans.isObjective) hasSubjective = true;
            });
            return {
                ...s,
                isGraded: s.isGraded || !hasSubjective
            };
        });

        res.json({
            data: processed,
            pagination: {
                page,
                pageSize,
                total,
                pages: Math.ceil(total / pageSize)
            }
        });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed to fetch submissions' });
    }
});

app.post('/api/teacher/grade', authenticate, async (req: any, res: any) => {
    const { submissionId, questionId, score, feedback } = req.body;
    try {
        const submission = await prisma.examSubmission.findUnique({ where: { id: submissionId } });
        if (!submission) return res.status(404).json({ error: 'Submission not found' });

        // Enforce 30-day grading window
        const submittedAt = new Date(submission.submittedAt);
        const daysSinceSubmission = (Date.now() - submittedAt.getTime()) / 86400000;
        if (daysSinceSubmission > 30) {
            return res.status(403).json({
                error: 'Grading window expired',
                message: 'This submission cannot be graded. The 30-day grading window has passed.'
            });
        }

        const answers = submission.answers as any;
        if (answers[questionId]) {
            answers[questionId].teacherScore = score;
            answers[questionId].feedback = feedback;
        }

        // Recalculate total score:
        // - Objective questions: use teacherScore if teacher has overridden it (>0), otherwise autoScore
        // - Subjective questions: use teacherScore (autoScore is 0 for subjective)
        let newTotal = 0;
        Object.values(answers).forEach((ans: any) => {
            if (ans.isObjective) {
                // Teacher override replaces auto-score; if not overridden (teacherScore=0), use autoScore
                const hasTeacherOverride = typeof ans.teacherScore === 'number' && ans.teacherScore > 0;
                newTotal += hasTeacherOverride ? Number(ans.teacherScore || 0) : Number(ans.autoScore || 0);
            } else {
                newTotal += Number(ans.teacherScore || 0);
            }
        });

        const updated = await prisma.examSubmission.update({
            where: { id: submissionId },
            data: {
                answers,
                totalScore: newTotal,
                isGraded: true,
                gradedBy: req.user.id,
                gradedAt: new Date()
            }
        });
        res.json(updated);
    } catch (e) { res.status(500).json({ error: 'Grading failed' }); }
});

app.post('/api/teacher/grade-all', authenticate, async (req: any, res: any) => {
    const { submissionId, grades } = req.body;
    try {
        const submission = await prisma.examSubmission.findUnique({ where: { id: submissionId } });
        if (!submission) return res.status(404).json({ error: 'Submission not found' });

        const submittedAt = new Date(submission.submittedAt);
        if ((Date.now() - submittedAt.getTime()) / 86400000 > 30) {
            return res.status(403).json({ error: 'Grading window expired' });
        }

        const answers = submission.answers as any;
        Object.entries(grades).forEach(([qId, data]: [string, any]) => {
            if (answers[qId]) {
                answers[qId].teacherScore = data.score;
                answers[qId].feedback = data.feedback;
            }
        });

        // Recalculate total score:
        // - Objective: teacherScore if overridden (>0), otherwise autoScore
        // - Subjective: teacherScore only
        let newTotal = 0;
        Object.values(answers).forEach((ans: any) => {
            if (ans.isObjective) {
                const hasTeacherOverride = typeof ans.teacherScore === 'number' && ans.teacherScore > 0;
                newTotal += hasTeacherOverride ? Number(ans.teacherScore || 0) : Number(ans.autoScore || 0);
            } else {
                newTotal += Number(ans.teacherScore || 0);
            }
        });

        const updated = await prisma.examSubmission.update({
            where: { id: submissionId },
            data: {
                answers,
                totalScore: newTotal,
                isGraded: true,
                gradedBy: req.user.id,
                gradedAt: new Date()
            }
        });
        res.json(updated);
    } catch (e) { res.status(500).json({ error: 'Bulk grading failed' }); }
});

// --- AUTO-CLEANUP JOB FOR GRADED SUBMISSIONS (72-HOUR WINDOW) ---
// Automatically clean up pending grading submissions once 72 hours pass after grading or submission
const run72HourGradedCleanup = async () => {
    try {
        const seventyTwoHoursAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);
        // Note: Clean up ungraded items older than 72 hours from active grading queue if school configured auto-expiry
        await prisma.examSubmission.deleteMany({
            where: {
                isGraded: false,
                submittedAt: { lt: seventyTwoHoursAgo }
            }
        });
    } catch (e) {
        console.error("Auto 72-hour grading cleanup error:", e);
    }
};
// Run 72-hour cleanup every 6 hours
setInterval(run72HourGradedCleanup, 6 * 60 * 60 * 1000);

app.post('/api/system/cleanup', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const seventyTwoHoursAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);

    try {
        const deleted = await prisma.examSubmission.deleteMany({
            where: {
                isGraded: false,
                submittedAt: { lt: seventyTwoHoursAgo }
            }
        });
        res.json({ success: true, count: deleted.count });
    } catch (e) { res.status(500).json({ error: 'Cleanup failed' }); }
});


app.post('/api/staff', authenticate, async (req: any, res: any) => {
    if (!req.user?.schoolId) return res.status(400).json({ error: "No school context" });

    const { password, subjects, status, lastActive, assignedClasses, assignedSubjects, ...data } = req.body;
    const hash = await bcrypt.hash(password || 'password', 10);

    let assignedRole = 'TEACHER';
    const incomingRole = (data.role || '').toUpperCase();
    if (incomingRole === 'ADMIN' || incomingRole === 'SCHOOL_ADMIN') {
        assignedRole = 'SCHOOL_ADMIN';
    }

    data.role = assignedRole;

    try {
        const staff = await prisma.user.create({
            data: {
                ...data,
                schoolId: req.user.schoolId,
                password: hash,
                role: assignedRole,
                assignedSyllabuses: subjects || [],
                assignedClasses: assignedClasses || [],
                assignedSubjects: assignedSubjects || []
            }
        });
        await trackActivity(req, 'USER', `Added staff member: ${staff.name}`);

        const responseData: any = excludePassword(staff);
        responseData.subjects = staff.assignedSyllabuses || [];
        res.json(responseData);
    } catch (e: any) {
        res.status(500).json({ error: "Failed to create staff member." });
    }
});

app.put('/api/staff/:id', authenticate, async (req: any, res: any) => {
    const staff = await prisma.user.findFirst({ where: { id: req.params.id, schoolId: req.user.schoolId } });
    if (!staff) return res.status(404).json({ error: "Staff not found" });

    const { password, school, papers, activityLogs, id, subjects, status, lastActive, assignedClasses, assignedSubjects, ...data } = req.body;

    if (password && password.length > 0) {
        data.password = await bcrypt.hash(password, 10);
    }

    if (data.role) {
        const incomingRole = data.role.toUpperCase();
        if (incomingRole === 'ADMIN' || incomingRole === 'SCHOOL_ADMIN') {
            data.role = 'SCHOOL_ADMIN';
        } else {
            data.role = 'TEACHER';
        }
    }

    if (subjects) {
        data.assignedSyllabuses = subjects;
    }

    if (assignedClasses) {
        data.assignedClasses = assignedClasses;
    }

    if (assignedSubjects) {
        data.assignedSubjects = assignedSubjects;
    }

    try {
        const updated = await prisma.user.update({ where: { id: req.params.id }, data });
        const responseData: any = excludePassword(updated);
        responseData.subjects = updated.assignedSyllabuses || [];
        res.json(responseData);
    } catch (e: any) {
        res.status(500).json({ error: "Failed to update staff." });
    }
});

app.delete('/api/staff/:id', authenticate, async (req: any, res: any) => {
    await prisma.user.deleteMany({
        where: { id: req.params.id, schoolId: req.user?.schoolId }
    });
    res.json({ success: true });
});

// 6. Curriculum & Questions
// Helper to register curriculum routes safely
const registerCurriculumRoutes = (modelName: string, model: any) => {
    if (!model) return;

    app.get(`/api/curriculum/${modelName}`, authenticate, async (req: any, res: any) => {
        try {
            let where: any = {};

            // --- DATA ISOLATION ---
            if (req.user.role !== 'SUPER_ADMIN') {
                let allowedSyllabuses: string[] = req.user.assignedSyllabuses || [];

                if (req.user.schoolId) {
                    const school = await prisma.school.findUnique({ where: { id: req.user.schoolId } });
                    if (school) {
                        // School Admins get everything the school has
                        if (req.user.role === 'SCHOOL_ADMIN') {
                            allowedSyllabuses = school.assignedSyllabuses || [];
                        } else {
                            // Teachers/Others get intersection of their assignment and school assignment
                            const schoolAssignments = school.assignedSyllabuses || [];
                            allowedSyllabuses = (req.user.assignedSyllabuses || []).filter((s: string) => schoolAssignments.includes(s));
                        }
                    }
                }

                if (modelName === 'syllabuses') {
                    where.id = { in: allowedSyllabuses };
                } else if (modelName === 'classes') {
                    where.syllabusId = { in: allowedSyllabuses };
                    if (req.user.role === 'TEACHER' && req.user.assignedClasses?.length > 0) {
                        where.id = { in: req.user.assignedClasses };
                    }
                } else if (modelName === 'subjects') {
                    where.syllabusId = { in: allowedSyllabuses };
                    if (req.user.role === 'TEACHER' && req.user.assignedSubjects?.length > 0) {
                        where.id = { in: req.user.assignedSubjects };
                    } else if (req.user.role === 'TEACHER' && req.user.assignedClasses?.length > 0) {
                        // If assigned to specific classes, only see subjects for those classes
                        where.classId = { in: req.user.assignedClasses };
                    }
                } else if (modelName === 'chapters') {
                    where.syllabusId = { in: allowedSyllabuses };
                    if (req.user.role === 'TEACHER' && req.user.assignedSubjects?.length > 0) {
                        where.subjectId = { in: req.user.assignedSubjects };
                    } else if (req.user.role === 'TEACHER' && req.user.assignedClasses?.length > 0) {
                        where.classId = { in: req.user.assignedClasses };
                    }
                } else if (modelName === 'topics') {
                    // Topics only link to Chapter, not direct to Syllabus/Class in schema
                    where.chapter = {
                        syllabusId: { in: allowedSyllabuses }
                    };
                    if (req.user.role === 'TEACHER' && req.user.assignedSubjects?.length > 0) {
                        where.chapter.subjectId = { in: req.user.assignedSubjects };
                    } else if (req.user.role === 'TEACHER' && req.user.assignedClasses?.length > 0) {
                        where.chapter.classId = { in: req.user.assignedClasses };
                    }
                }
            }

            res.json(await model.findMany({ where }));
        } catch (e) { res.status(500).json([]); }
    });

    app.post(`/api/curriculum/${modelName}`, authenticate, async (req: any, res: any) => {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Only Super Admin can modify curriculum' });
        const { id, ...data } = req.body;
        try { res.json(await model.create({ data })); } catch (e) { res.status(500).json({}); }
    });

    app.put(`/api/curriculum/${modelName}/:id`, authenticate, async (req: any, res: any) => {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Only Super Admin can modify curriculum' });
        const data: any = { name: String(req.body?.name || '').trim() };
        if (!data.name) return res.status(400).json({ error: 'A name is required' });
        if (modelName === 'syllabuses' && typeof req.body?.description === 'string') data.description = req.body.description.trim();
        if (['syllabuses', 'classes', 'subjects'].includes(modelName) && typeof req.body?.logo === 'string') data.logo = req.body.logo;
        if (modelName === 'classes' && typeof req.body?.syllabusId === 'string') data.syllabusId = req.body.syllabusId;
        if (modelName === 'subjects') {
            if (typeof req.body?.syllabusId === 'string') data.syllabusId = req.body.syllabusId;
            if (typeof req.body?.classId === 'string') data.classId = req.body.classId;
        }
        if (modelName === 'chapters') {
            if (typeof req.body?.syllabusId === 'string') data.syllabusId = req.body.syllabusId;
            if (typeof req.body?.classId === 'string') data.classId = req.body.classId;
            if (typeof req.body?.subjectId === 'string') data.subjectId = req.body.subjectId;
        }
        if (modelName === 'topics') {
            if (typeof req.body?.chapterId === 'string') data.chapterId = req.body.chapterId;
            if (typeof req.body?.isSmart === 'boolean') data.isSmart = req.body.isSmart;
        }
        try { res.json(await model.update({ where: { id: req.params.id }, data })); } catch (e) { res.status(500).json({ error: 'Unable to update curriculum item' }); }
    });

    app.delete(`/api/curriculum/${modelName}/:id`, authenticate, async (req: any, res: any) => {
        if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Only Super Admin can modify curriculum' });
        const id = req.params.id;
        const { password } = req.body || {};

        if (!password) {
            return res.status(400).json({ error: 'Administrator password is required to delete curriculum items.' });
        }

        try {
            // Verify Super Admin password
            const currentUser = await prisma.user.findUnique({ where: { id: req.user.id } });
            if (!currentUser) {
                return res.status(401).json({ error: 'User not found' });
            }
            const isPasswordValid = await bcrypt.compare(password, currentUser.password);
            if (!isPasswordValid) {
                return res.status(403).json({ error: 'Incorrect administrator password. Deletion cancelled.' });
            }

            // Safe curriculum deletion: delete curriculum nodes without wiping the global question repository
            if (modelName === 'syllabuses') {
                const targetSyllabus = await prisma.syllabus.findUnique({ where: { id } });
                await prisma.pairingScheme.deleteMany({ where: { syllabusId: id } });
                await prisma.topic.deleteMany({ where: { chapter: { syllabusId: id } } });
                await prisma.chapter.deleteMany({ where: { syllabusId: id } });
                await prisma.subject.deleteMany({ where: { syllabusId: id } });
                await prisma.classLevel.deleteMany({ where: { syllabusId: id } });
                await prisma.syllabus.delete({ where: { id } });

                await trackActivity(req, 'CURRICULUM', `Deleted Board "${targetSyllabus?.name || id}"`);

            } else if (modelName === 'classes') {
                const targetClass = await prisma.classLevel.findUnique({ where: { id } });
                const className = targetClass?.name;

                await prisma.pairingScheme.deleteMany({ where: { classId: id } });
                await prisma.topic.deleteMany({ where: { chapter: { classId: id } } });
                await prisma.chapter.deleteMany({ where: { classId: id } });
                await prisma.subject.deleteMany({ where: { classId: id } });
                await prisma.classLevel.delete({ where: { id } });

                await trackActivity(req, 'CURRICULUM', `Deleted Grade "${className || id}"`);

            } else if (modelName === 'subjects') {
                const targetSubject = await prisma.subject.findUnique({ where: { id } });
                const subjectName = targetSubject?.name;

                await prisma.pairingScheme.deleteMany({ where: { subjectId: id } });
                await prisma.topic.deleteMany({ where: { chapter: { subjectId: id } } });
                await prisma.chapter.deleteMany({ where: { subjectId: id } });
                await prisma.subject.delete({ where: { id } });

                await trackActivity(req, 'CURRICULUM', `Deleted Subject "${subjectName || id}"`);

            } else if (modelName === 'chapters') {
                const targetChapter = await prisma.chapter.findUnique({ where: { id } });
                const chapterName = targetChapter?.name;

                await prisma.topic.deleteMany({ where: { chapterId: id } });
                await prisma.chapter.delete({ where: { id } });

                await trackActivity(req, 'CURRICULUM', `Deleted Chapter "${chapterName || id}"`);

            } else if (modelName === 'topics') {
                const targetTopic = await prisma.topic.findUnique({ where: { id } });
                const topicName = targetTopic?.name;
                await prisma.topic.delete({ where: { id } });

                await trackActivity(req, 'CURRICULUM', `Deleted Topic "${topicName || id}"`);

            } else {
                await model.delete({ where: { id } });
            }
            res.json({ success: true });
        } catch (e: any) {
            console.error(`Cascade delete failed for ${modelName}/${id}:`, e?.message);
            res.status(500).json({ error: `Failed to delete ${modelName}: ${e?.message || 'unknown error'}` });
        }
    });
};

registerCurriculumRoutes('syllabuses', prisma.syllabus);
registerCurriculumRoutes('classes', prisma.classLevel);
registerCurriculumRoutes('subjects', prisma.subject);
registerCurriculumRoutes('chapters', prisma.chapter);
registerCurriculumRoutes('topics', prisma.topic);
registerCurriculumRoutes('sources', prisma.source);

// ─── Built-in question types (hardcoded, always available, cannot be deleted) ───
const BUILT_IN_QUESTION_TYPES = [
    { id: 'MCQ',                       name: 'Multiple Choice (MCQ)',        category: 'Objective',  isBuiltIn: true },
    { id: 'True/False',                name: 'True/False',                   category: 'Objective',  isBuiltIn: true },
    { id: 'Fill in the Blanks',        name: 'Fill in the Blanks',           category: 'Objective',  isBuiltIn: true },
    { id: 'Match Columns',             name: 'Match Columns',                category: 'Objective',  isBuiltIn: true },
    { id: 'Short Answer',              name: 'Short Answer',                 category: 'Subjective', isBuiltIn: true },
    { id: 'Long Answer',               name: 'Long Answer',                  category: 'Subjective', isBuiltIn: true },
    { id: 'Diagram Based',             name: 'Diagram Based',                category: 'Subjective', isBuiltIn: true },
    { id: 'Definitions',               name: 'Definitions',                  category: 'Subjective', isBuiltIn: true },
    { id: 'Numerical Problem',         name: 'Numerical Problem',            category: 'Subjective', isBuiltIn: true },
    { id: 'Spelling Check',            name: 'Spelling Check / Dictation',   category: 'Language',   isBuiltIn: true },
    { id: 'Missing Word',              name: 'Missing Word',                 category: 'Language',   isBuiltIn: true },
    { id: 'Comprehension',             name: 'Comprehension (Passage)',       category: 'Language',   isBuiltIn: true },
    { id: 'Composition / Essay',       name: 'Composition / Essay Writing',  category: 'Language',   isBuiltIn: true },
    { id: 'Translation',               name: 'Translation',                  category: 'Language',   isBuiltIn: true },
    { id: 'Letter Writing',            name: 'Letter / Application Writing', category: 'Language',   isBuiltIn: true },
    { id: 'Story / Paragraph Writing', name: 'Story / Paragraph Writing',    category: 'Language',   isBuiltIn: true },
    { id: 'Direct / Indirect Speech',  name: 'Direct / Indirect Speech',     category: 'Language',   isBuiltIn: true },
    { id: 'Active / Passive Voice',    name: 'Active / Passive Voice',       category: 'Language',   isBuiltIn: true },
    { id: 'Forms of Verbs',            name: 'Forms of Verbs',               category: 'Language',   isBuiltIn: true },
    { id: 'Words & Opposites',         name: 'Words & Opposites / Antonyms', category: 'Language',   isBuiltIn: true },
    { id: 'Singular / Plural',         name: 'Singular & Plural (واحد جمع)', category: 'Language',   isBuiltIn: true },
    { id: 'Words / Meanings',          name: 'Words & Meanings (الفاظ معانی)',category: 'Language',  isBuiltIn: true },
    { id: 'Words / Sentences',         name: 'Words & Sentences (جملے بنائیں)',category: 'Language',  isBuiltIn: true },
    { id: 'Masculine / Feminine',      name: 'Masculine & Feminine (مذکر مؤنث)',category: 'Language',isBuiltIn: true },
    { id: 'Pair of Words',             name: 'Pair of Words (الفاظ کے جوڑے)', category: 'Language',  isBuiltIn: true },
];
const BUILT_IN_TYPE_IDS = new Set(BUILT_IN_QUESTION_TYPES.map(t => t.id.toLowerCase()));
const BUILT_IN_NAMES_SET = new Set(BUILT_IN_QUESTION_TYPES.map(t => t.name.toLowerCase()));

// Known aliases to prevent duplicate / messy custom entries in DB from cluttering the UI
const KNOWN_TYPE_ALIASES: Record<string, string> = {
    'singular plulrar': 'Singular / Plural',
    'singular plural': 'Singular / Plural',
    'singular / plural': 'Singular / Plural',
    'word meaning': 'Words / Meanings',
    'words meaning': 'Words / Meanings',
    'words & meanings': 'Words / Meanings',
    'words / meanings': 'Words / Meanings',
    'word sentence': 'Words / Sentences',
    'words sentence': 'Words / Sentences',
    'words & sentences': 'Words / Sentences',
    'words / sentences': 'Words / Sentences',
    'words and sentences': 'Words / Sentences',
    'forms of verb': 'Forms of Verbs',
    'forms of verbs': 'Forms of Verbs',
    'form of verbs': 'Forms of Verbs',
    'words opposite': 'Words & Opposites',
    'words & opposites': 'Words & Opposites',
    'word opposite': 'Words & Opposites',
    'masculine feminine': 'Masculine / Feminine',
    'masculine / feminine': 'Masculine / Feminine',
    'gender': 'Masculine / Feminine',
    'application': 'Letter Writing',
    'letter': 'Letter Writing',
    'mcqs': 'MCQ',
    'mcq': 'MCQ'
};



// GET – merge built-ins with user-added custom types from DB
app.get('/api/curriculum/question-types', authenticate, async (req: any, res: any) => {
    try {
        const customTypes = await prisma.questionType.findMany({ orderBy: { name: 'asc' } });
        const custom = customTypes
            .filter((t: any) => {
                const normId = (t.id || '').toLowerCase().trim();
                const normName = (t.name || '').toLowerCase().trim();
                return !BUILT_IN_TYPE_IDS.has(normId) && 
                       !BUILT_IN_NAMES_SET.has(normName) && 
                       !KNOWN_TYPE_ALIASES[normName] && 
                       !KNOWN_TYPE_ALIASES[normId];
            })
            .map((t: any) => ({ id: t.id, name: t.name, category: 'Custom', isBuiltIn: false }));
        res.json([...BUILT_IN_QUESTION_TYPES, ...custom]);
    } catch {
        res.json(BUILT_IN_QUESTION_TYPES);
    }
});

// POST – add a new custom question type
app.post('/api/curriculum/question-types', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { name, category, format } = req.body;
    if (!name || String(name).trim() === '') return res.status(400).json({ error: 'Name is required' });
    const trimmed = String(name).trim();
    if (BUILT_IN_TYPE_IDS.has(trimmed.toLowerCase())) return res.status(409).json({ error: 'This is a built-in type and cannot be duplicated' });
    try {
        const created = await prisma.questionType.upsert({
            where: { name: trimmed },
            update: {},
            create: { id: trimmed, name: trimmed }
        });
        res.json({ ...created, category: category || 'Custom', format: format || 'TEXT', isBuiltIn: false });
    } catch (e: any) {
        res.status(500).json({ error: 'Failed to create question type', details: e?.message });
    }
});

// PUT – update a custom question type
app.put('/api/curriculum/question-types/:id', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { id } = req.params;
    if (BUILT_IN_TYPE_IDS.has(id)) return res.status(403).json({ error: 'Built-in types cannot be modified' });
    const { name } = req.body;
    try {
        const updated = await prisma.questionType.update({ where: { id }, data: { name } });
        res.json({ ...updated, category: 'Custom', isBuiltIn: false });
    } catch (e: any) {
        res.status(500).json({ error: 'Failed to update', details: e?.message });
    }
});

// DELETE – delete a custom question type only
app.delete('/api/curriculum/question-types/:id', authenticate, async (req: any, res: any) => {
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { id } = req.params;
    if (BUILT_IN_TYPE_IDS.has(id)) return res.status(403).json({ error: 'Built-in types cannot be deleted' });
    try {
        await prisma.questionType.delete({ where: { id } });
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ error: 'Failed to delete', details: e?.message });
    }
});

// ─── /api/metadata – provides distinct types & sources for filter dropdowns ───
app.get('/api/metadata', authenticate, async (req: any, res: any) => {
    try {
        const [distinctTypes, distinctQuestions, customTypes, sources] = await Promise.all([
            prisma.question.findMany({ select: { type: true }, distinct: ['type'] }),
            prisma.question.findMany({ select: { source: true, sources: true }, take: 1000 }),
            prisma.questionType.findMany({ select: { name: true } }),
            prisma.source ? prisma.source.findMany({ select: { name: true } }).catch(() => []) : Promise.resolve([]),
        ]);

        // Merge built-in type ids with any types actually used in questions + custom types from DB
        const typeSet = new Set<string>([
            ...BUILT_IN_QUESTION_TYPES.map(t => t.id),
            ...distinctTypes.map((t: any) => t.type).filter(Boolean),
            ...customTypes.map((t: any) => t.name).filter(Boolean),
        ]);

        const defaultSources = [
            'Past Paper', 'Model Paper', 'Textbook Exercise', 'Review Exercise', 'Important Concept',
            'Past Board 2024', 'Past Board 2023', 'Past Board 2022', 'Past Board 2021', 'FBISE Board', 'Punjab Board', 'Sindh Board', 'KPK Board'
        ];

        // Merge source table + distinct sources from questions + default sources
        const sourceSet = new Set<string>([
            ...defaultSources,
            ...sources.map((s: any) => s.name).filter(Boolean),
            ...distinctQuestions.map((s: any) => s.source).filter(Boolean),
            ...distinctQuestions.flatMap((s: any) => Array.isArray(s.sources) ? s.sources : []).filter(Boolean),
        ]);

        res.json({
            types: Array.from(typeSet).sort(),
            sources: Array.from(sourceSet).sort(),
        });
    } catch (e: any) {
        // Graceful fallback — at minimum return built-in types
        res.json({
            types: BUILT_IN_QUESTION_TYPES.map(t => t.id),
            sources: [],
        });
    }
});

app.post('/api/curriculum/sync', authenticate, async (req: any, res: any) => {
    const { board, grade, subject, chapter, topic } = req.body;
    try {
        const syl = await prisma.syllabus.upsert({
            where: { name: board },
            update: {},
            create: { name: board, description: `${board} Board` }
        });

        const cls = await prisma.classLevel.findFirst({ where: { name: grade, syllabusId: syl.id } })
            || await prisma.classLevel.create({ data: { name: grade, syllabusId: syl.id } });

        const sub = await prisma.subject.findFirst({ where: { name: subject, classId: cls.id } })
            || await prisma.subject.create({ data: { name: subject, classId: cls.id, syllabusId: syl.id } });

        const chap = await prisma.chapter.findFirst({ where: { name: chapter, subjectId: sub.id } })
            || await prisma.chapter.create({ data: { name: chapter, subjectId: sub.id, classId: cls.id, syllabusId: syl.id } });

        let top = null;
        if (topic) {
            top = await prisma.topic.findFirst({ where: { name: topic, chapterId: chap.id } })
                || await prisma.topic.create({ data: { name: topic, chapterId: chap.id } });
        }

        res.json({ success: true, path: { syllabus: syl, class: cls, subject: sub, chapter: chap, topic: top } });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Sync failed" });
    }
});

// Questions â€” with Redis caching + rate limiting
app.get('/api/questions/topic-counts', authenticate, questionLimiter as any, async (req: any, res: any) => {
    try {
        const where: any = {};
        const subject = typeof req.query.subject === 'string' ? req.query.subject.trim() : '';
        const classLevel = typeof req.query.classLevel === 'string' ? req.query.classLevel.trim() : '';

        if (req.user?.role !== 'SUPER_ADMIN') {
            where.AND = [{
                OR: [{ schoolId: null }, { schoolId: req.user?.schoolId }]
            }];
        }

        if (subject) {
            const knownSubjects = await prisma.subject.findMany({
                where: { name: { equals: subject, mode: 'insensitive' } },
                select: { name: true },
                distinct: ['name'],
            });
            where.subject = knownSubjects.length ? { in: knownSubjects.map((item: any) => item.name) } : subject;
        }

        if (classLevel) {
            const match = classLevel.match(/\b([1-9]|1[0-2])\b/);
            const candidates = match
                ? [classLevel, match[1], `Class ${match[1]}`, `Grade ${match[1]}`, `class ${match[1]}`, `grade ${match[1]}`]
                : [classLevel];
            const knownClasses = await prisma.classLevel.findMany({
                where: { OR: Array.from(new Set(candidates)).map(name => ({ name: { equals: name, mode: 'insensitive' } })) },
                select: { name: true },
                distinct: ['name'],
            });
            const names = knownClasses.length ? knownClasses.map((item: any) => item.name) : candidates;
            where.classLevel = names.length === 1 ? names[0] : { in: names };
        }

        const grouped = await prisma.question.groupBy({
            by: ['chapter', 'topic'],
            where,
            _count: { _all: true },
        });
        const topics = grouped
            .filter((item: any) => item.chapter?.trim() && item.topic?.trim())
            .map((item: any) => ({ chapter: item.chapter.trim(), topic: item.topic.trim(), count: item._count._all }));

        res.json(topics);
    } catch (e) {
        console.error('Failed to count question topics:', e);
        res.status(500).json({ error: 'Failed to load topics from the Question Bank' });
    }
});

app.get('/api/questions/type-counts', authenticate, questionLimiter as any, async (req: any, res: any) => {
    try {
        const where: any = {};
        const subject = typeof req.query.subject === 'string' ? req.query.subject.trim() : '';
        const classLevel = typeof req.query.classLevel === 'string' ? req.query.classLevel.trim() : '';

        if (req.user?.role !== 'SUPER_ADMIN') {
            where.AND = [{
                OR: [{ schoolId: null }, { schoolId: req.user?.schoolId }]
            }];
        }

        if (subject) {
            const knownSubjects = await prisma.subject.findMany({
                where: { name: { equals: subject, mode: 'insensitive' } },
                select: { name: true },
                distinct: ['name'],
            });
            where.subject = knownSubjects.length ? { in: knownSubjects.map((item: any) => item.name) } : subject;
        }

        if (classLevel) {
            const match = classLevel.match(/\b([1-9]|1[0-2])\b/);
            const candidates = match
                ? [classLevel, match[1], `Class ${match[1]}`, `Grade ${match[1]}`, `class ${match[1]}`, `grade ${match[1]}`]
                : [classLevel];
            const knownClasses = await prisma.classLevel.findMany({
                where: { OR: Array.from(new Set(candidates)).map(name => ({ name: { equals: name, mode: 'insensitive' } })) },
                select: { name: true },
                distinct: ['name'],
            });
            const names = knownClasses.length ? knownClasses.map((item: any) => item.name) : candidates;
            where.classLevel = names.length === 1 ? names[0] : { in: names };
        }

        const grouped = await prisma.question.groupBy({
            by: ['type'],
            where,
            _count: { _all: true },
        });
        const counts = new Map<string, number>();
        grouped.forEach((item: any) => {
            if (!item.type) return;
            const type = normalizeQuestionType(item.type);
            counts.set(type, (counts.get(type) || 0) + item._count._all);
        });

        res.json(Array.from(counts, ([type, count]) => ({ type, count })).sort((a, b) => a.type.localeCompare(b.type)));
    } catch (e) {
        console.error('Failed to count question types:', e);
        res.status(500).json({ error: 'Failed to count available question types' });
    }
});

app.get('/api/questions', authenticate, questionLimiter as any, async (req: any, res: any) => {
    try {
        const { skip, pageSize, page } = getPaginationParams(req);
        const where: any = {};
        const AND: any[] = [];

        if (req.user?.role !== 'SUPER_ADMIN') {
            AND.push({
                OR: [{ schoolId: null }, { schoolId: req.user?.schoolId }]
            });
        }

        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        if (q) {
            AND.push({
                OR: [
                    { text: { contains: q, mode: 'insensitive' } },
                    { textUrdu: { contains: q, mode: 'insensitive' } },
                    { subject: { contains: q, mode: 'insensitive' } },
                    { classLevel: { contains: q, mode: 'insensitive' } },
                    { topic: { contains: q, mode: 'insensitive' } },
                    { chapter: { contains: q, mode: 'insensitive' } },
                    { type: { contains: q, mode: 'insensitive' } },
                    { source: { contains: q, mode: 'insensitive' } }
                ]
            });
        }

        if (req.query.medium) where.medium = req.query.medium;
        
        if (req.query.subject) {
            const rawSub = req.query.subject;
            const requested = (Array.isArray(rawSub) ? rawSub : [rawSub]).map(String).filter(Boolean);
            // Questions store the canonical subject name, so resolve the (possibly
            // differently-cased) filter against the curriculum and match exactly.
            // A case-insensitive ILIKE here cannot use the (classLevel, subject, createdAt)
            // index and costs ~350ms per request over the full question bank.
            const known: { name: string }[] = requested.length
                ? await prisma.subject.findMany({
                    where: { OR: requested.map((s: string) => ({ name: { equals: s, mode: 'insensitive' } })) },
                    select: { name: true },
                    distinct: ['name'],
                })
                : [];
            const names = known.length ? known.map((k) => k.name) : requested;
            if (names.length === 1) where.subject = names[0];
            else if (names.length > 1) where.subject = { in: names };
        }
        if (req.query.classLevel) {
            const rawCls = req.query.classLevel;
            const inputArr = (Array.isArray(rawCls) ? rawCls : [rawCls]).filter(Boolean);
            const expandCls = (val: string): string[] => {
                if (!val) return [];
                const trimmed = String(val).trim();
                const numMatch = trimmed.match(/\b([1-9]|1[0-2])\b/);
                if (numMatch) {
                    const n = numMatch[1];
                    return [trimmed, n, `Class ${n}`, `Grade ${n}`, `class ${n}`, `grade ${n}`];
                }
                return [trimmed];
            };
            const expandedCandidates = Array.from(new Set(inputArr.flatMap((c: string) => expandCls(c))));
            // Resolve to the stored canonical class name so the query uses the
            // (classLevel, subject, createdAt) index instead of scanning by date.
            const knownClasses: { name: string }[] = expandedCandidates.length
                ? await prisma.classLevel.findMany({
                    where: { OR: expandedCandidates.map((v: string) => ({ name: { equals: v, mode: 'insensitive' } })) },
                    select: { name: true },
                    distinct: ['name'],
                })
                : [];
            const expanded = knownClasses.length ? knownClasses.map((c) => c.name) : expandedCandidates;
            where.classLevel = expanded.length === 1 ? expanded[0] : { in: expanded };
        }
        if (req.query.type && req.query.type !== 'All') {
            const rawType = req.query.type;
            const typeList = Array.isArray(rawType) ? rawType.map(String) : [String(rawType)];
            const expandedTypes = new Set<string>();
            for (const t of typeList) {
                if (!t || t === 'All') continue;
                expandedTypes.add(t);
                const norm = normalizeQuestionType(t);
                if (norm) expandedTypes.add(norm);
            }
            if (expandedTypes.size === 1) {
                const single = Array.from(expandedTypes)[0];
                AND.push({
                    type: { equals: single, mode: 'insensitive' }
                });
            } else if (expandedTypes.size > 1) {
                AND.push({
                    OR: Array.from(expandedTypes).map(t => ({ type: { equals: t, mode: 'insensitive' } }))
                });
            }
        }
        if (req.query.difficulty && req.query.difficulty !== 'All') {
            where.difficulty = Array.isArray(req.query.difficulty) ? { in: req.query.difficulty } : req.query.difficulty;
        }
        // ── Source filter: support both string source and sources array ──
        if (req.query.source && req.query.source !== 'All') {
            const srcVal = req.query.source;
            const srcArr = (Array.isArray(srcVal) ? srcVal : [srcVal]).filter((s: string) => s && s !== 'All');
            if (srcArr.length > 0) {
                const sourceConditions: any[] = [];
                for (const s of srcArr) {
                    sourceConditions.push({ source: { contains: s, mode: 'insensitive' } });
                    sourceConditions.push({ sources: { has: s } });
                }
                AND.push({ OR: sourceConditions });
            }
        }

        if (AND.length > 0) {
            where.AND = AND;
        }

        // ─── Redis Cache: skip cache for text searches or source filters ───
        const schoolKey = req.user?.schoolId || 'global';
        const useCache = !q && !req.query.source; // Don't cache free-text or dynamic source queries
        const cacheKey = `questions:${schoolKey}:p${page}:ps${pageSize}:sub=${req.query.subject || ''}:cls=${req.query.classLevel || ''}:typ=${req.query.type || ''}:dif=${req.query.difficulty || ''}:med=${req.query.medium || ''}:src=${req.query.source || ''}`;

        const runQuery = async (db: any) => {
            const [questions, total] = await Promise.all([
                db.question.findMany({
                    where,
                    // Free-text results have no meaningful time order; ordering by id keeps
                    // paging stable while letting the trigram indexes drive the scan.
                    orderBy: q ? { id: 'asc' } : { createdAt: 'desc' },
                    skip,
                    take: pageSize
                }),
                db.question.count({ where })
            ]);
            return {
                data: questions,
                pagination: {
                    page,
                    pageSize,
                    total,
                    pages: Math.ceil(total / pageSize)
                }
            };
        };

        // Free-text search matches a few hundred of 205k rows. With a small LIMIT the
        // planner prefers walking the primary-key index to satisfy ORDER BY id and
        // filters ~200k rows (~1.2s); forcing bitmap scans over the trigram indexes
        // returns the same page in ~20ms. SET LOCAL reverts when the transaction ends.
        const result = useCache
            ? await getOrSet(cacheKey, 600, () => runQuery(prisma))
            : q
                ? await prisma.$transaction(async (tx: any) => {
                    await tx.$executeRawUnsafe('SET LOCAL enable_indexscan = off');
                    return runQuery(tx);
                }, { timeout: 20000 })
                : await runQuery(prisma);

        res.json(result);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed to fetch questions' });
    }
});

app.post('/api/questions', authenticate, async (req: any, res: any) => {
    try {
        const { id, createdAt, updatedAt, schoolId: _schoolId, ...data } = req.body || {};
        const schoolId = req.user?.role === 'SUPER_ADMIN' ? null : req.user?.schoolId;
        const fallbackBaseUrl = `${req.protocol}://${req.get('host')}`;
        let sanitized = sanitizeQuestionInput(data, schoolId);
        sanitized = await processQuestionImages(sanitized, req.user?.id || 'admin', fallbackBaseUrl);
        const validation = validateQuestion(sanitized);
        if (!validation.valid) {
            return res.status(400).json({ error: 'Validation failed', details: validation.errors });
        }

        const question = await prisma.question.create({ data: sanitized });
        // Invalidate question cache so next fetch gets fresh data
        await cacheDelPattern(`questions:${schoolId || 'global'}:*`);
        await cacheDelPattern('questions:global:*');
        await trackActivity(req, 'CURRICULUM', `Added question`);
        res.json(question);
    } catch (e: any) {
        console.error('Create question failed:', e);
        res.status(500).json({ error: 'Failed to create question', details: e?.message });
    }
});

async function processImagesInText(text: string, userId: string, fallbackBaseUrl: string, classLevel?: string, subject?: string): Promise<string> {
    if (!text || typeof text !== 'string') return text;

    let processedText = text;
    let match;
    const matches: any[] = [];
    
    // 1. Find all base64 matches (SVG, PNG, JPG, WEBP, GIF)
    const regexB64 = /src=["']?(data:image\/([^;]+);base64,([a-zA-Z0-9+/=\s]+))["']?/g;
    while ((match = regexB64.exec(text)) !== null) {
        matches.push({
            fullMatch: match[0],
            isBase64: true,
            ext: match[2].includes('svg') ? 'svg' : match[2],
            base64Data: match[3].replace(/\s+/g, '')
        });
    }

    // 2. Find URL-encoded or UTF-8 SVG data URIs
    const regexUtf8Svg = /src=["']?(data:image\/svg\+xml(?:;utf8)?,([\s\S]*?))["']/gi;
    while ((match = regexUtf8Svg.exec(text)) !== null) {
        let decoded = '';
        try {
            decoded = decodeURIComponent(match[2]);
        } catch {
            decoded = match[2];
        }
        matches.push({
            fullMatch: match[0],
            isRawSvg: true,
            isBase64: false,
            ext: 'svg',
            svgContent: decoded
        });
    }

    // 3. Find raw inline <svg ...>...</svg> blocks to extract and upload as permanent .svg files
    const regexRawSvg = /<svg\b[^>]*>[\s\S]*?<\/svg>/gi;
    while ((match = regexRawSvg.exec(text)) !== null) {
        matches.push({
            fullMatch: match[0],
            isRawSvg: true,
            isInlineSvgTag: true,
            isBase64: false,
            ext: 'svg',
            svgContent: match[0]
        });
    }

    // 4. Find all HTTP/HTTPS matches
    const regexHttp = /src=["']?(https?:\/\/[^"'\s>]+)["']?/gi;
    while ((match = regexHttp.exec(text)) !== null) {
        const url = match[1];
        if (url.includes('supabase.co') || url.includes('/storage/v1/object/public') || url.includes('examforge-uploads')) {
            continue;
        }
        const extMatch = url.match(/\.(svg|png|jpg|jpeg|gif|webp)(?:[?#]|$)/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'png';
        matches.push({
            fullMatch: match[0],
            isBase64: false,
            url: url,
            ext: ext
        });
    }

    // 5. Find relative /uploads/ matches - if storageProvider is supabase/r2 and file exists on disk, upload to cloud storage!
    const regexLocalUpload = /src=["']?(\/uploads\/([^"'\s>]+))["']?/gi;
    while ((match = regexLocalUpload.exec(text)) !== null) {
        const subPath = match[2];
        const localCandidate = path.join(uploadDir, subPath);
        if (fs.existsSync(localCandidate)) {
            const extMatch = subPath.match(/\.([a-zA-Z0-9]+)$/);
            const ext = extMatch ? extMatch[1].toLowerCase() : 'png';
            matches.push({
                fullMatch: match[0],
                isLocalFile: true,
                localPath: localCandidate,
                ext: ext === 'svg' ? 'svg' : ext
            });
        }
    }

    if (matches.length > 0) {
        console.log(`Found ${matches.length} media items in text payload to process into cloud storage.`);
    }

    const processedReplacements = await Promise.all(matches.map(async (img) => {
        try {
            let buffer: Buffer;
            
            if (img.isBase64) {
                buffer = Buffer.from(img.base64Data, 'base64');
            } else if (img.isRawSvg) {
                buffer = Buffer.from(img.svgContent, 'utf-8');
            } else if (img.isLocalFile) {
                buffer = await fs.promises.readFile(img.localPath);
            } else {
                console.log(`Downloading external image: ${img.url}`);
                const fetchRes = await fetch(img.url);
                if (!fetchRes.ok) {
                    console.error(`Failed to download ${img.url}: ${fetchRes.statusText}`);
                    return null;
                }
                const arrayBuffer = await fetchRes.arrayBuffer();
                buffer = Buffer.from(arrayBuffer);
            }

            const filename = `img_${Date.now()}_${Math.random().toString(36).substring(2, 9)}.${img.ext}`;
            
            // Organize into class and subject folders, replace spaces with underscores
            const cLevel = classLevel ? classLevel.replace(/\s+/g, '_') : 'General';
            const subj = subject ? subject.replace(/\s+/g, '_') : 'General';
            const objectKey = `${userId || 'public'}/${cLevel}/${subj}/${filename}`;
            
            // Auto-detect Supabase if credentials are provided in environment
            const storageProvider = (
                process.env.STORAGE_PROVIDER || 
                (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? 'supabase' : 'local')
            ).toLowerCase();

            let publicUrlToReplace = '';

            if (storageProvider === 'r2') {
                const endpoint = process.env.R2_ENDPOINT?.replace(/\/$/, '');
                const accessKeyId = process.env.R2_ACCESS_KEY_ID;
                const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
                const bucket = process.env.R2_BUCKET || 'examforge-uploads';
                const publicUrl = process.env.R2_PUBLIC_URL?.replace(/\/$/, '');
                if (endpoint && accessKeyId && secretAccessKey && publicUrl) {
                    const client = new S3Client({
                        region: 'auto',
                        endpoint,
                        credentials: { accessKeyId, secretAccessKey },
                    });
                    await client.send(new PutObjectCommand({
                        Bucket: bucket,
                        Key: objectKey,
                        Body: buffer,
                        ContentType: img.ext === 'svg' ? 'image/svg+xml' : `image/${img.ext}`,
                    }));
                    publicUrlToReplace = `${publicUrl}/${objectKey}`;
                }
            } else if (storageProvider === 'supabase') {
                const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
                const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
                const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'examforge-uploads';
                
                if (!baseUrl || !serviceKey) {
                    console.error("Supabase config missing on backend! SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set.");
                }

                if (baseUrl && serviceKey) {
                    try {
                        const storageResponse = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${objectKey}`, {
                            method: 'POST', 
                            headers: { 
                                Authorization: `Bearer ${serviceKey}`, 
                                apikey: serviceKey, 
                                'Content-Type': img.ext === 'svg' ? 'image/svg+xml' : `image/${img.ext}`, 
                                'x-upsert': 'true' 
                            }, 
                            body: buffer as any
                        });
                        
                        if (storageResponse.ok) {
                            publicUrlToReplace = `${baseUrl}/storage/v1/object/public/${bucket}/${objectKey}`;
                            console.log(`Successfully uploaded SVG/media to Supabase: ${publicUrlToReplace}`);
                        } else {
                            const errText = await storageResponse.text();
                            console.error(`Supabase upload failed! Status: ${storageResponse.status}, Error: ${errText}`);
                        }
                    } catch (fetchErr) {
                        console.error(`Fetch to Supabase failed:`, fetchErr);
                    }
                }
            }
            
            if (!publicUrlToReplace) {
                console.log(`Falling back to local storage for: ${filename}`);
                const targetFolder = path.join(uploadDir, cLevel, subj);
                if (!fs.existsSync(targetFolder)) {
                    fs.mkdirSync(targetFolder, { recursive: true });
                }
                const localFilePath = path.join(targetFolder, filename);
                await fs.promises.writeFile(localFilePath, buffer);
                const publicBase = process.env.PUBLIC_API_URL?.replace(/\/$/, '') || fallbackBaseUrl;
                publicUrlToReplace = `${publicBase}/uploads/${cLevel}/${subj}/${filename}`;
            }

            return { 
                fullMatch: img.fullMatch, 
                url: publicUrlToReplace,
                isInlineSvgTag: img.isInlineSvgTag 
            };
        } catch (e) {
            console.error('Failed to process image:', e);
            return null;
        }
    }));

    for (const item of processedReplacements) {
        if (item && item.url) {
            if (item.isInlineSvgTag) {
                processedText = processedText.replace(
                    item.fullMatch, 
                    `<img src="${item.url}" style="max-height:160px; max-width:100%; object-fit:contain; display:inline-block; vertical-align:middle; margin:4px 2px;" />`
                );
            } else {
                processedText = processedText.replace(item.fullMatch, `src="${item.url}"`);
            }
        }
    }

    return processedText;
}

async function processQuestionImages(q: any, userId: string, fallbackBaseUrl: string): Promise<any> {
    const fieldsToProcess = ['text', 'textUrdu', 'options', 'optionsUrdu', 'modelAnswer', 'modelAnswerUrdu', 'pairingConfig'];
    const classLevel = q.classLevel;
    const subject = q.subject;
    
    for (const field of fieldsToProcess) {
        if (q[field] && typeof q[field] === 'string') {
            q[field] = await processImagesInText(q[field], userId, fallbackBaseUrl, classLevel, subject);
        } else if (Array.isArray(q[field])) {
            for (let j = 0; j < q[field].length; j++) {
                if (typeof q[field][j] === 'string') {
                    q[field][j] = await processImagesInText(q[field][j], userId, fallbackBaseUrl, classLevel, subject);
                } else if (typeof q[field][j] === 'object' && q[field][j] !== null) {
                    if (typeof q[field][j].left === 'string') {
                        q[field][j].left = await processImagesInText(q[field][j].left, userId, fallbackBaseUrl, classLevel, subject);
                    }
                    if (typeof q[field][j].right === 'string') {
                        q[field][j].right = await processImagesInText(q[field][j].right, userId, fallbackBaseUrl, classLevel, subject);
                    }
                }
            }
        }
    }
    return q;
}

app.post('/api/questions/bulk', authenticate, async (req: any, res: any) => {
    const { questions } = req.body;
    const schoolId = req.user?.role === 'SUPER_ADMIN' ? null : req.user?.schoolId;

    if (!Array.isArray(questions)) {
        return res.status(400).json({ error: 'Questions must be an array' });
    }

    try {
        const results = {
            imported: 0,
            skipped: 0,
            failed: 0,
            errors: [] as any[]
        };

        const validQuestions = [];
        const fallbackBaseUrl = `${req.protocol}://${req.get('host')}`;

        const batchConcurrency = 5;
        for (let i = 0; i < questions.length; i += batchConcurrency) {
            const batch = questions.slice(i, i + batchConcurrency);
            const processedBatch = await Promise.all(batch.map(async (rawQ, offset) => {
                const idx = i + offset;
                let q = sanitizeQuestionInput(rawQ, schoolId);
                q = await processQuestionImages(q, req.user?.id || 'admin', fallbackBaseUrl);
                const validation = validateQuestion(q);
                return { q, validation, index: idx };
            }));

            for (const item of processedBatch) {
                if (!item.validation.valid) {
                    results.skipped++;
                    results.errors.push({
                        index: item.index,
                        text: item.q.text?.substring(0, 50),
                        errors: item.validation.errors
                    });
                } else {
                    validQuestions.push(item.q);
                }
            }
        }

        // Batch insert valid questions in chunks of 500
        const chunkSize = 500;
        for (let i = 0; i < validQuestions.length; i += chunkSize) {
            const chunk = validQuestions.slice(i, i + chunkSize);
            try {
                const created = await prisma.question.createMany({
                    data: chunk,
                    skipDuplicates: true
                });
                results.imported += created.count;
            } catch (e: any) {
                results.failed += chunk.length;
                results.errors.push({
                    chunk: Math.floor(i / chunkSize),
                    error: e.message
                });
            }
        }

        // Bust cache after bulk import
        await cacheDelPattern(`questions:${schoolId || 'global'}:*`);
        await cacheDelPattern('questions:global:*');
        await trackActivity(req, 'CURRICULUM', `Bulk imported ${results.imported}/${questions.length} questions`);

        res.json({
            success: true,
            ...results,
            message: `Imported ${results.imported} questions, skipped ${results.skipped}, failed ${results.failed}`
        });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Bulk import failed", details: (e as any).message });
    }
});

app.put('/api/questions/:id', authenticate, async (req: any, res: any) => {
    const { id, ...data } = req.body;
    try {
        const schoolId = req.user?.role === 'SUPER_ADMIN' ? null : req.user?.schoolId;
        const fallbackBaseUrl = `${req.protocol}://${req.get('host')}`;
        let sanitized = sanitizeQuestionInput(data, schoolId);
        sanitized = await processQuestionImages(sanitized, req.user?.id || 'admin', fallbackBaseUrl);
        const updated = await prisma.question.update({ where: { id: req.params.id }, data: sanitized });
        // Bust caches for both school-specific and global questions
        const cacheSchoolId = req.user?.schoolId || 'global';
        await cacheDelPattern(`questions:${cacheSchoolId}:*`);
        await cacheDelPattern('questions:global:*');
        res.json(updated);
    } catch (e: any) {
        console.error('Update question failed:', e);
        res.status(500).json({ error: "Update failed", details: e?.message });
    }
});

app.delete('/api/questions/:id', authenticate, async (req: any, res: any) => {
    await prisma.question.delete({ where: { id: req.params.id } });
    // Bust caches
    const schoolId = req.user?.schoolId || 'global';
    await cacheDelPattern(`questions:${schoolId}:*`);
    await cacheDelPattern('questions:global:*');
    res.json({ success: true });
});

// Papers
app.get('/api/papers', authenticate, async (req: any, res: any) => {
    try {
        const { skip, pageSize, page } = getPaginationParams(req);
        const where: any = { status: { not: 'Archived' } };
        if (req.user?.role !== 'SUPER_ADMIN') where.schoolId = req.user?.schoolId;

        const [papers, total] = await Promise.all([
            prisma.examPaper.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip,
                take: pageSize,
                select: {
                    id: true,
                    title: true,
                    subject: true,
                    classLevel: true,
                    totalMarks: true,
                    durationMinutes: true,
                    examDate: true,
                    testType: true,
                    status: true,
                    createdBy: true,
                    createdAt: true
                }
            }),
            prisma.examPaper.count({ where })
        ]);

        // The repository and result screens use the SavedPaper shape.  Prisma
        // stores the creation timestamp as createdAt, so expose a stable date
        // string instead of leaving the client to render an undefined value.
        const savedPapers = papers.map((paper: any) => ({
            ...paper,
            author: paper.createdBy,
            dateCreated: paper.createdAt.toISOString().split('T')[0]
        }));

        res.json({
            data: savedPapers,
            pagination: {
                page,
                pageSize,
                total,
                pages: Math.ceil(total / pageSize)
            }
        });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed to fetch papers' });
    }
});

app.get('/api/papers/:id', authenticate, async (req: any, res: any) => {
    try {
        const paper = await prisma.examPaper.findFirst({
            where: {
                id: req.params.id,
                ...(req.user.role !== 'SUPER_ADMIN' ? { schoolId: req.user.schoolId } : {})
            }
        });
        if (!paper) return res.status(404).json({ error: 'Paper not found' });
        res.json(paper);
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch paper' });
    }
});

app.post('/api/papers', authenticate, async (req: any, res: any) => {
    const targetSchoolId = req.user.role === 'SUPER_ADMIN' ? req.body.schoolId : req.user.schoolId;
    if (!targetSchoolId) return res.status(400).json({ error: "School ID required" });

    const data = req.body;
    const idempotencyKey = typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key'].trim()
        : '';
    if (idempotencyKey.length > 128) return res.status(400).json({ error: 'Invalid idempotency key.' });
    let parsedExamDate = null;
    if (data.examDate) parsedExamDate = new Date(data.examDate);

    // Package enforcement: Online papers require Online Test feature in the school's plan
    if (data.isOnline) {
        const enabled = await schoolHasOnlineTest(targetSchoolId);
        if (!enabled) {
            return res.status(403).json({ error: 'Online Test feature is not enabled for this school package. Please upgrade to create online exams.' });
        }
    }

    try {
        const paperData = {
            title: data.title || 'Untitled Exam',
            subject: data.subject || 'General',
            classLevel: data.classLevel || 'General',
            totalMarks: Number(data.totalMarks) || 100,
            durationMinutes: Number(data.durationMinutes) || 60,
            questions: data.questions || [],
            headerConfig: data.headerConfig || {},
            structure: data.structure || {},
            watermark: data.watermark || 'None',
            layoutMode: data.layoutMode || 'Standard',
            status: data.status || 'Draft',
            examDate: parsedExamDate,
            testType: data.testType,
            isOnline: Boolean(data.isOnline),
            onlineStartDate: data.onlineStartDate ? new Date(data.onlineStartDate) : null,
            onlineEndDate: data.onlineEndDate ? new Date(data.onlineEndDate) : null,
            languageMode: data.languageMode || data.languageMedium || 'Bilingual',
            printConfig: data.printConfig || {},
            schoolId: targetSchoolId,
            userId: req.user.id,
            createdBy: req.user.name
        };
        const isAdSupported = req.user.role !== 'SUPER_ADMIN' && await getAdSupportedPlan(targetSchoolId);
        let paper;

        if (isAdSupported) {
            if (!idempotencyKey) return res.status(400).json({ error: 'An idempotency key is required to save a token-based paper.' });
            paper = await prisma.$transaction(async (tx: any) => {
                const today = getPakistanDayStart();
                const resetCount = await tx.user.updateMany({
                    where: {
                        id: req.user.id,
                        OR: [{ dailyPaperDate: null }, { dailyPaperDate: { lt: today } }]
                    },
                    data: { dailyPaperDate: today, dailyPaperCount: 1 }
                });

                if (resetCount.count === 0) {
                    const incrementCount = await tx.user.updateMany({
                        where: {
                            id: req.user.id,
                            dailyPaperDate: today,
                            dailyPaperCount: { lt: 5 }
                        },
                        data: { dailyPaperCount: { increment: 1 } }
                    });
                    if (incrementCount.count === 0) {
                        throw new PaperAccessError('Daily limit reached: free accounts can generate up to 5 papers per day.', 429);
                    }
                }

                const debit = await tx.user.updateMany({
                    where: { id: req.user.id, tokenBalance: { gte: 10 } },
                    data: { tokenBalance: { decrement: 10 } }
                });
                if (debit.count === 0) {
                    throw new PaperAccessError('This paper requires 10 tokens. Rewarded ads are not available until Google Ad Manager verification is configured.', 402);
                }

                const createdPaper = await tx.examPaper.create({ data: paperData });
                await tx.tokenTransaction.create({
                    data: {
                        userId: req.user.id,
                        amount: -10,
                        type: 'PAPER_GENERATION',
                        referenceId: createdPaper.id,
                        idempotencyKey
                    }
                });
                return createdPaper;
            });
        } else {
            paper = await prisma.examPaper.create({ data: paperData });
        }

        await trackActivity(req, 'PAPER', `Generated Exam: ${paper.title}`);
        res.json(paper);
    } catch (e: any) {
        if (e instanceof PaperAccessError) {
            return res.status(e.statusCode).json({ error: e.message });
        }
        if (e?.code === 'P2002' && idempotencyKey) {
            const previousCharge = await prisma.tokenTransaction.findUnique({
                where: { userId_idempotencyKey: { userId: req.user.id, idempotencyKey } }
            });
            if (previousCharge?.referenceId) {
                const existingPaper = await prisma.examPaper.findUnique({ where: { id: previousCharge.referenceId } });
                if (existingPaper) return res.json(existingPaper);
            }
        }
        console.error("POST /api/papers Error:", e);
        res.status(500).json({ error: "Failed to save paper.", details: e.message });
    }
});

app.delete('/api/papers/:id', authenticate, async (req: any, res: any) => {
    try {
        const { id } = req.params;
        // Parse flags explicitly from query string
        const deleteSaved = req.query.deleteSaved === 'true';
        const deleteGrading = req.query.deleteGrading === 'true';
        const deleteResult = req.query.deleteResult === 'true';

        // 1. Delete ungraded/pending submissions from Exam Grading if selected
        if (deleteGrading) {
            await prisma.examSubmission.deleteMany({
                where: { paperId: id, isGraded: false }
            });
        }

        // 2. Delete graded submissions from Result Center if selected
        if (deleteResult) {
            await prisma.examSubmission.deleteMany({
                where: { paperId: id, isGraded: true }
            });
        }

        // 3. Delete Paper definition from Saved Papers if selected
        if (deleteSaved) {
            // Check if there are submissions attached (e.g., results preserved for Result Center / future reporting)
            const remainingSubmissions = await prisma.examSubmission.count({ where: { paperId: id } });
            if (remainingSubmissions > 0) {
                // Keep the submissions intact so student marks & Result Center stay preserved!
                // Mark the paper as Archived so it disappears from Saved Papers list without deleting student submissions.
                await prisma.examPaper.updateMany({
                    where: { id, schoolId: req.user.schoolId },
                    data: { status: 'Archived' }
                });
            } else {
                // Safe to permanently delete from DB since no submissions exist
                await prisma.examPaper.deleteMany({ where: { id, schoolId: req.user.schoolId } });
            }
        }

        res.json({ success: true });
    } catch (e: any) {
        console.error("Delete paper error:", e);
        res.status(500).json({ error: "Failed to delete paper" });
    }
});

// Delete specific submission (Result Center & Grading deletion)
app.delete('/api/teacher/submissions/:id', authenticate, async (req: any, res: any) => {
    try {
        await prisma.examSubmission.deleteMany({
            where: { id: req.params.id }
        });
        res.json({ success: true });
    } catch (e: any) {
        res.status(500).json({ error: "Failed to delete submission" });
    }
});

// Delete all submissions for a paper (Batch result delete)
app.delete('/api/teacher/submissions/paper/:paperId', authenticate, async (req: any, res: any) => {
    try {
        const { paperId } = req.params;
        const deleted = await prisma.examSubmission.deleteMany({
            where: { paperId }
        });
        res.json({ success: true, count: deleted.count });
    } catch (e: any) {
        res.status(500).json({ error: "Failed to delete paper submissions" });
    }
});

// 7. System Routes
app.get('/api/plans', authenticate, async (req: any, res: any) => res.json(await prisma.subscriptionPlan.findMany()));
app.post('/api/plans', authenticate, async (req: any, res: any) => {
    const { id, ...data } = req.body;
    res.json(await prisma.subscriptionPlan.create({ data }));
});
app.put('/api/plans/:id', authenticate, async (req: any, res: any) => res.json(await prisma.subscriptionPlan.update({ where: { id: req.params.id }, data: req.body })));
app.delete('/api/plans/:id', authenticate, async (req: any, res: any) => { await prisma.subscriptionPlan.delete({ where: { id: req.params.id } }); res.json({ success: true }); });

// Revenue
app.get('/api/revenue/transactions', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const txs = await prisma.transaction.findMany({ orderBy: { date: 'desc' } });
        res.json(txs);
    } catch (e) {
        res.json(transactionsStore);
    }
});

app.post('/api/revenue/transactions', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { id, schoolName, ...data } = req.body;
    try {
        const tx = await prisma.transaction.create({
            data: { ...data, date: new Date(data.date), schoolName: schoolName }
        });
        await trackActivity(req, 'BILLING', `Registered Transaction ${tx.invoiceId}`);
        res.json(tx);
    } catch (e) {
        const newTx = { ...req.body, id: `tx_${Date.now()}` };
        transactionsStore.unshift(newTx);
        res.json(newTx);
    }
});

// Notifications
app.get('/api/notifications', authenticate, async (req: any, res: any) => {
    if (!prisma.notification) return res.json([]);
    const where: any = { OR: [{ targetSchoolId: 'ALL' }] };
    if (req.user?.schoolId) where.OR.push({ targetSchoolId: req.user.schoolId });
    res.json(await prisma.notification.findMany({ where, orderBy: { timestamp: 'desc' } }));
});
app.post('/api/notifications', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { id, ...data } = req.body;
    res.json(await prisma.notification.create({ data: { ...data, createdBy: req.user?.name } }));
});
app.delete('/api/notifications/:id', authenticate, async (req: any, res: any) => {
    await prisma.notification.delete({ where: { id: req.params.id } });
    res.json({ success: true });
});

app.get('/api/logs', authenticate, async (req: any, res: any) => {
    try {
        const { skip, pageSize, page } = getPaginationParams(req);
        const where: any = {};
        if (req.user?.role !== 'SUPER_ADMIN') where.schoolId = req.user?.schoolId;

        const [logs, total] = await Promise.all([
            prisma.activityLog.findMany({
                where,
                orderBy: { timestamp: 'desc' },
                skip,
                take: pageSize,
                select: {
                    id: true,
                    userName: true,
                    type: true,
                    action: true,
                    timestamp: true
                }
            }),
            prisma.activityLog.count({ where })
        ]);

        res.json({
            data: logs,
            pagination: {
                page,
                pageSize,
                total,
                pages: Math.ceil(total / pageSize)
            }
        });
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch logs' });
    }
});



app.put('/api/settings', authenticate, async (req: any, res: any) => {
    if (req.user?.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    const { id, ...data } = req.body;
    const current = await prisma.systemSetting.findFirst();
    let settings;
    if (current) {
        settings = await prisma.systemSetting.update({ where: { id: current.id }, data });
    } else {
        settings = await prisma.systemSetting.create({ data: { ...data, id: 'global' } });
    }
    await trackActivity(req, 'SYSTEM', 'Updated Global Configuration');
    res.json(settings);
});

// --- CRON JOBS (Automated Cleanups) ---
// Job 1: Delete all saved drafts on the 1st of every month at midnight
cron.schedule('0 0 1 * *', async () => {
    try {
        const deleted = await prisma.examDraft.deleteMany({});
        console.log(`[CRON] Monthly cleanup executed. Deleted ${deleted.count} old ExamDraft records.`);
    } catch (e) {
        console.error('[CRON] Failed to delete exam drafts', e);
    }
});

// Job 2: Clear 'answers' payload from ExamSubmissions older than 48 hours to save space (Preserving totalScore)
// Runs every hour
cron.schedule('0 * * * *', async () => {
    try {
        const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);

        // Find submissions graded more than 48 hours ago that still have answers
        const submissions = await prisma.examSubmission.findMany({
            where: {
                isGraded: true,
                gradedAt: { lt: fortyEightHoursAgo }
            },
            select: { id: true }
        });

        if (submissions.length > 0) {
            const result = await prisma.examSubmission.updateMany({
                where: { id: { in: submissions.map((s: any) => s.id) } },
                data: { answers: {} }
            });
            console.log(`[CRON] 48h cleanup executed. Cleared answers JSON payload from ${result.count} old graded ExamSubmission records.`);
        }

        const expiredGuestWallets = await prisma.guestWallet.deleteMany({
            where: { expiresAt: { lt: new Date() } }
        });
        if (expiredGuestWallets.count > 0) {
            console.log(`[CRON] Removed ${expiredGuestWallets.count} expired guest wallets.`);
        }
        await prisma.guestPaperUsage.deleteMany({
            where: { day: { lt: getPakistanDayStart() } }
        });
    } catch (e) {
        console.error('[CRON] Failed to cleanup guest wallets and exam submissions', e);
    }
});


// ─────────────────────────────────────────────────────────────────────────────
// PAIRING SCHEME ROUTES
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/schemes
app.get('/api/schemes', authenticate, async (req: any, res: any) => {
    try {
        const { syllabusId, classId, subjectId, includeGlobal } = req.query as any;
        const where: any = {};
        if (syllabusId) where.syllabusId = syllabusId;
        if (classId) where.classId = classId;
        if (subjectId) where.subjectId = subjectId;

        if (req.user.role !== 'SUPER_ADMIN') {
            const showGlobal = includeGlobal !== 'false';
            const orClauses: any[] = [];
            if (showGlobal) orClauses.push({ isGlobal: true });
            if (req.user.schoolId) orClauses.push({ schoolId: req.user.schoolId });
            if (orClauses.length > 0) where.OR = orClauses;
        }

        const schemes = await (prisma as any).pairingScheme.findMany({
            where,
            orderBy: [{ isGlobal: 'desc' }, { updatedAt: 'desc' }]
        });
        res.json(schemes);
    } catch (e: any) {
        console.error('Error fetching schemes:', e);
        res.status(500).json({ error: e.message || 'Failed to fetch schemes' });
    }
});

// POST /api/schemes
app.post('/api/schemes', authenticate, async (req: any, res: any) => {
    try {
        const { name, syllabusId, classId, subjectId, schemeVersion, totalMarks, durationMin, attemptLongQuestions, compulsoryQuestionNumber, structure, isGlobal } = req.body;
        if (!name || !syllabusId || !classId || !subjectId || !structure) return res.status(400).json({ error: 'name, syllabusId, classId, subjectId, structure are required' });
        const normalizedVersion = schemeVersion === 'NEW' ? 'NEW' : 'OLD';
        const globalFlag = req.user.role === 'SUPER_ADMIN' ? Boolean(isGlobal) : false;
        const scheme = await (prisma as any).pairingScheme.create({
            data: { name, syllabusId, classId, subjectId, schemeVersion: normalizedVersion, totalMarks: Number(totalMarks) || 0, durationMin: Number(durationMin) || 180, attemptLongQuestions: attemptLongQuestions == null ? null : Number(attemptLongQuestions), compulsoryQuestionNumber: compulsoryQuestionNumber == null ? null : Number(compulsoryQuestionNumber), structure, isGlobal: globalFlag, createdBy: req.user.id, schoolId: globalFlag ? null : (req.user.schoolId || null) }
        });
        await trackActivity(req, 'PAPER', `Created pairing scheme: ${name}`, scheme.id);
        res.json(scheme);
    } catch (e: any) { res.status(500).json({ error: e.message || 'Failed to create scheme' }); }
});

// PUT /api/schemes/:id
app.put('/api/schemes/:id', authenticate, async (req: any, res: any) => {
    try {
        const existing = await (prisma as any).pairingScheme.findUnique({ where: { id: req.params.id } });
        if (!existing) return res.status(404).json({ error: 'Scheme not found' });
        if (existing.isGlobal && req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Only Super Admin can edit global board schemes' });
        if (!existing.isGlobal && existing.schoolId && existing.schoolId !== req.user.schoolId && req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'You can only edit your own schemes' });
        const { name, schemeVersion, totalMarks, durationMin, attemptLongQuestions, compulsoryQuestionNumber, structure, isGlobal } = req.body;
        const globalFlag = req.user.role === 'SUPER_ADMIN' ? Boolean(isGlobal) : existing.isGlobal;
        const updated = await (prisma as any).pairingScheme.update({ where: { id: req.params.id }, data: { ...(name && { name }), ...(schemeVersion !== undefined && { schemeVersion: schemeVersion === 'NEW' ? 'NEW' : 'OLD' }), ...(totalMarks !== undefined && { totalMarks: Number(totalMarks) }), ...(durationMin !== undefined && { durationMin: Number(durationMin) }), ...(attemptLongQuestions !== undefined && { attemptLongQuestions: attemptLongQuestions == null ? null : Number(attemptLongQuestions) }), ...(compulsoryQuestionNumber !== undefined && { compulsoryQuestionNumber: compulsoryQuestionNumber == null ? null : Number(compulsoryQuestionNumber) }), ...(structure && { structure }), isGlobal: globalFlag, schoolId: globalFlag ? null : existing.schoolId } });
        res.json(updated);
    } catch (e: any) { res.status(500).json({ error: e.message || 'Failed to update scheme' }); }
});

// DELETE /api/schemes/:id
app.delete('/api/schemes/:id', authenticate, async (req: any, res: any) => {
    try {
        const existing = await (prisma as any).pairingScheme.findUnique({ where: { id: req.params.id } });
        if (!existing) return res.status(404).json({ error: 'Scheme not found' });
        if (existing.isGlobal && req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Only Super Admin can delete global schemes' });
        if (!existing.isGlobal && existing.schoolId !== req.user.schoolId && req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'You can only delete your own schemes' });
        await (prisma as any).pairingScheme.delete({ where: { id: req.params.id } });
        await trackActivity(req, 'PAPER', `Deleted pairing scheme: ${existing.name}`, req.params.id);
        res.json({ success: true });
    } catch (e: any) { res.status(500).json({ error: e.message || 'Failed to delete scheme' }); }
});

// 404 Handler (MUST BE AFTER ALL ROUTES)
app.use((req, res) => {
    res.status(404).json({ error: `Not Found: ${req.method} ${req.url}` });
});

app.listen(PORT, async () => {
    console.log(`ðŸš€ PakParcha AI â€” API Server running on port ${PORT}`);
    console.log(`   ðŸ“¦ DB connection pool size: ${POOL_SIZE}`);
    console.log(`   ðŸ”’ Rate limiting: enabled (global 500/15min, auth 20/15min, AI 30/10min)`);
    console.log(`   ðŸ—„ï¸  Redis cache: ${process.env.REDIS_URL ? 'enabled' : 'disabled (set REDIS_URL to enable)'}`);
});

