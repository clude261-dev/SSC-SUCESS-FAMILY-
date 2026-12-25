import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Dynamically load Firebase public web apiKey for verifying Auth ID tokens server-side
let FIREBASE_WEB_API_KEY = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
  if (typeof rawCfg?.apiKey === 'string') {
    FIREBASE_WEB_API_KEY = rawCfg.apiKey.trim();
  }
} catch {
  // Handled cleanly at request time
}

// Explicitly block active/executable/scriptable formats regardless of spoofed MIME type
const BLOCKED_UPLOAD_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.svg', '.xml', '.xsl', '.xslt',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json',
  '.php', '.phtml', '.py', '.rb', '.pl', '.sh', '.bash',
  '.exe', '.msi', '.bat', '.cmd', '.com', '.scr', '.vbs', '.ps1', '.jar', '.apk', '.dll',
]);

const ALLOWED_UPLOAD_EXT_BY_MIME: Record<string, string> = {
  // Images
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  // Videos
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/3gpp': '.3gp',
  'video/x-matroska': '.mkv',
  'video/x-msvideo': '.avi',
  'video/ogg': '.ogv',
  // Audio / voice notes
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/aac': '.aac',
  'audio/flac': '.flac',
  'audio/opus': '.opus',
  'audio/webm': '.weba',
  // Study documents & notes
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/markdown': '.md',
  'text/csv': '.csv',
  'application/rtf': '.rtf',
  'text/rtf': '.rtf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.oasis.opendocument.text': '.odt',
  'application/vnd.oasis.opendocument.spreadsheet': '.ods',
  'application/vnd.oasis.opendocument.presentation': '.odp',
  'application/epub+zip': '.epub',
  // Archives (e.g. bundled class notes)
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/vnd.rar': '.rar',
  'application/x-rar-compressed': '.rar',
  'application/x-7z-compressed': '.7z',
};

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.3gp': 'video/3gpp',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.weba': 'audio/webm',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.rtf': 'application/rtf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.epub': 'application/epub+zip',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.7z': 'application/x-7z-compressed',
};

const INLINE_SAFE_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif',
  '.mp4', '.webm', '.mov', '.m4v', '.3gp', '.ogv',
  '.mp3', '.m4a', '.wav', '.ogg', '.aac', '.flac', '.opus', '.weba',
  '.pdf',
]);

const ALLOWED_UPLOAD_EXTENSIONS = new Set(Object.keys(MIME_BY_EXT));
const MAX_UPLOAD_BYTES = 35 * 1024 * 1024; // 35 MB max (supports short phone videos & full note packs)
const ALLOWED_AI_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
const MAX_AI_IMAGE_BASE64_CHARS = 5_600_000; // ~4 MB decoded

function resolveConfinedUploadPath(filename: string): string | null {
  const safeBase = path.basename(filename);
  if (!/^[a-zA-Z0-9_\-]+\.[a-zA-Z0-9]+$/.test(safeBase)) return null;
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

// Lightweight per-IP sliding-window rate limiter for AI endpoints
const aiRateBuckets = new Map<string, number[]>();
function isRateLimited(key: string, maxRequests = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const recent = (aiRateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxRequests) {
    aiRateBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  aiRateBuckets.set(key, recent);
  if (aiRateBuckets.size > 500) {
    for (const [k, arr] of aiRateBuckets) {
      if (arr.every((t) => now - t >= windowMs)) aiRateBuckets.delete(k);
    }
  }
  return false;
}

// Verify Firebase Auth ID token for protected upload route
async function verifyFirebaseIdToken(req: Request): Promise<string | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096 || !FIREBASE_WEB_API_KEY) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { users?: Array<{ localId?: string; disabled?: boolean }> };
    const account = data?.users?.[0];
    if (!account?.localId || account.disabled) return null;
    return account.localId;
  } catch {
    return null;
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

// Raw streaming file upload route (must be registered BEFORE express.json)
app.post('/api/uploads', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseIdToken(req);
  if (!uid) {
    return res.status(401).json({
      error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।',
    });
  }

  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > MAX_UPLOAD_BYTES) {
    return res.status(413).json({
      error: 'ফাইলের সাইজ সর্বোচ্চ ৩৫ MB হতে পারবে।',
    });
  }

  const rawMime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const rawNameHeader = String(req.headers['x-file-name'] || 'file');
  let decodedName = 'file';
  try {
    decodedName = decodeURIComponent(rawNameHeader);
  } catch {
    decodedName = rawNameHeader;
  }
  const safeOriginalName =
    decodedName.replace(/[^a-zA-Z0-9\u0980-\u09FF._\-\s]/g, '_').trim().slice(0, 120) || 'file';
  const origExt = path.extname(safeOriginalName).toLowerCase();

  if (origExt && BLOCKED_UPLOAD_EXTENSIONS.has(origExt)) {
    return res.status(400).json({
      error: 'নিরাপত্তার কারণে এই ধরনের স্ক্রিপ্ট বা অ্যাপ ফাইল আপলোড করা যাবে না।',
    });
  }

  let ext = '';
  if (origExt && ALLOWED_UPLOAD_EXTENSIONS.has(origExt)) {
    ext = origExt;
  } else if (ALLOWED_UPLOAD_EXT_BY_MIME[rawMime]) {
    ext = ALLOWED_UPLOAD_EXT_BY_MIME[rawMime];
  }

  if (!ext || !ALLOWED_UPLOAD_EXTENSIONS.has(ext) || BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
    return res.status(400).json({
      error: 'এই ফাইল ফরম্যাটটি সাপোর্টেড নয়। ছবি, ভিডিও, অডিও, PDF, DOC, PPT, XLS, TXT, MD, CSV, EPUB বা ZIP ফাইল আপলোড করো।',
    });
  }

  const filename = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
  const targetPath = resolveConfinedUploadPath(filename);
  if (!targetPath) {
    return res.status(400).json({ error: 'ফাইলের নামটি বৈধ নয়।' });
  }

  const writeStream = fs.createWriteStream(targetPath);

  let receivedBytes = 0;
  let aborted = false;

  const cleanup = () => {
    try {
      writeStream.destroy();
    } catch {
      // ignore
    }
    if (fs.existsSync(targetPath)) {
      fs.unlink(targetPath, () => {});
    }
  };

  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    receivedBytes += chunk.length;
    if (receivedBytes > MAX_UPLOAD_BYTES) {
      aborted = true;
      cleanup();
      if (!res.headersSent) {
        res.status(413).json({ error: 'ফাইলের সাইজ সর্বোচ্চ ৩৫ MB হতে পারবে।' });
      }
      req.destroy();
    }
  });

  req.on('aborted', () => {
    if (aborted) return;
    aborted = true;
    cleanup();
  });

  writeStream.on('error', () => {
    if (aborted) return;
    aborted = true;
    cleanup();
    if (!res.headersSent) {
      res.status(500).json({ error: 'ফাইল সেভ করতে সমস্যা হয়েছে।' });
    }
  });

  writeStream.on('finish', () => {
    if (aborted || res.headersSent) return;
    if (receivedBytes === 0) {
      cleanup();
      return res.status(400).json({ error: 'খালি ফাইল আপলোড করা যাবে না।' });
    }
    res.json({
      url: `/api/uploads/${filename}`,
      name: safeOriginalName,
      size: receivedBytes,
      mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
    });
  });

  req.pipe(writeStream);
});

app.get('/api/uploads/:filename', (req: Request, res: Response) => {
  const rawParam = String(req.params.filename || '');
  const filePath = resolveConfinedUploadPath(rawParam);
  if (!filePath) {
    return res.status(400).send('Invalid file name');
  }
  const ext = path.extname(filePath).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext) || BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
    return res.status(403).send('Forbidden file type');
  }
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('File not found');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; media-src 'self'; img-src 'self'");
  res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  if (!INLINE_SAFE_EXTENSIONS.has(ext)) {
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
  }
  return res.sendFile(filePath);
});

app.use(express.json({ limit: '10mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const MODEL_ID = 'gemini-helium';

function handleGeminiError(res: Response, error: unknown, context: string) {
  console.error(`[Gemini Error - ${context}]`, error);
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('403')) {
    return res.status(403).json({
      error: 'Gemini API কী যাচাই করা যায়নি। অনুগ্রহ করে Settings > Secrets প্যানেলে আপনার API কী চেক করুন।',
    });
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return res.status(429).json({
      error: 'এই মুহূর্তে AI কোটা পূর্ণ হয়ে গেছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    });
  }
  return res.status(500).json({
    error: 'AI উত্তর তৈরি করতে সাময়িক সমস্যা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।',
  });
}

// Health endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// 1. Bilingual AI Study Tutor (supports text + optional image attachment + conversation history)
app.post('/api/ai/tutor', async (req: Request, res: Response) => {
  const ipKey = `tutor:${req.ip || 'unknown'}`;
  if (isRateLimited(ipKey, 30, 60_000)) {
    return res.status(429).json({ error: 'একটু ধীরে প্রশ্ন করো—এক মিনিট পর আবার চেষ্টা করো।' });
  }
  try {
    const {
      prompt,
      studentClass = 'Class 10 / SSC',
      subject = 'General',
      history = [],
      imageData,
      imageMimeType,
    } = req.body ?? {};

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return res.status(400).json({ error: 'অনুগ্রহ করে একটি প্রশ্ন লিখুন।' });
    }

    const trimmedPrompt = prompt.trim().slice(0, 3000);
    const systemInstruction = `You are the friendly, expert AI Study Tutor for "SSC Success Point Family", a supportive Bangladesh/Bangla-speaking study group for Class 6 to Class 10 & SSC candidates.
Student Class: ${String(studentClass).slice(0, 40)}
Subject Focus: ${String(subject).slice(0, 60)}

Rules:
- Reply naturally in the same language the user writes (if Bangla or Banglish, reply in clear, warm, easy-to-read Bangla script while keeping necessary English terms/formulas/equations clear).
- Explain math and science step by step with clean Markdown formatting (headings, bold key formulas, numbered steps, neat tables when comparing).
- When asked for SSC suggestions, list high-priority chapters, CQ/MCQ patterns, and practical exam tips tailored for Class 6–10 NCTB syllabus.
- Keep answers accurate, encouraging, well-structured, and never dismissive.`;

    // Build stateless turn history or single-turn multimodal input
    let inputPayload: unknown;
    const validHistory = Array.isArray(history)
      ? history
          .filter(
            (m: { role?: string; text?: string }) =>
              m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim().length > 0
          )
          .slice(-8)
      : [];

    const userContentBlocks: Array<Record<string, string>> = [];
    if (imageData && typeof imageData === 'string' && imageMimeType && typeof imageMimeType === 'string') {
      const normalizedMime = imageMimeType.trim().toLowerCase();
      if (!ALLOWED_AI_IMAGE_MIMES.has(normalizedMime)) {
        return res.status(400).json({ error: 'শুধু JPG, PNG, WebP বা GIF ছবি যুক্ত করা যাবে।' });
      }
      if (imageData.length > MAX_AI_IMAGE_BASE64_CHARS) {
        return res.status(413).json({ error: 'ছবির সাইজ ৪ MB এর কম হতে হবে।' });
      }
      userContentBlocks.push({
        type: 'image',
        mime_type: normalizedMime,
        data: imageData,
      });
    }
    userContentBlocks.push({
      type: 'text',
      text: trimmedPrompt,
    });

    if (validHistory.length > 0) {
      inputPayload = [
        ...validHistory.map((turn: { role: string; text: string }) =>
          turn.role === 'user'
            ? { type: 'user_input', content: [{ type: 'text', text: turn.text.slice(0, 2000) }] }
            : { type: 'model_output', content: [{ type: 'text', text: turn.text.slice(0, 2500) }] }
        ),
        { type: 'user_input', content: userContentBlocks },
      ];
    } else if (userContentBlocks.length > 1) {
      inputPayload = userContentBlocks;
    } else {
      inputPayload = trimmedPrompt;
    }

    const interaction = await ai.interactions.create({
      model: MODEL_ID,
      input: inputPayload as Parameters<typeof ai.interactions.create>[0]['input'],
      system_instruction: systemInstruction,
      store: false,
    });

    const answer = interaction.output_text?.trim();
    if (!answer) {
      return res.status(502).json({ error: 'AI থেকে কোনো উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।' });
    }

    return res.json({ answer });
  } catch (error) {
    return handleGeminiError(res, error, 'tutor');
  }
});

// 2. Quick Group Chat AI Assistant (for @AI mentions in WhatsApp-style chat)
app.post('/api/ai/chat-assist', async (req: Request, res: Response) => {
  const ipKey = `chat:${req.ip || 'unknown'}`;
  if (isRateLimited(ipKey, 30, 60_000)) {
    return res.status(429).json({ error: 'একটু ধীরে প্রশ্ন করো—এক মিনিট পর আবার চেষ্টা করো।' });
  }
  try {
    const { question, channelName = 'সাধারণ আড্ডা', replyContext = '' } = req.body ?? {};
    if (!question || typeof question !== 'string' || question.trim().length === 0) {
      return res.status(400).json({ error: 'প্রশ্ন ফাঁকা রাখা যাবে না।' });
    }

    const contextBlock = replyContext
      ? `\nReferenced message context: "${String(replyContext).slice(0, 400)}"`
      : '';

    const interaction = await ai.interactions.create({
      model: MODEL_ID,
      input: `Channel: ${String(channelName).slice(0, 60)}${contextBlock}\nStudent question: ${question.trim().slice(0, 1200)}`,
      system_instruction:
        'You are the friendly AI study buddy inside the "SSC Success Point Family" group chat (Class 6–10 & SSC students). Give a concise, crystal-clear, helpful answer (under 180 words) in warm Bangla (or matching the student language) with exact formulas or steps if needed.',
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const answer = interaction.output_text?.trim();
    if (!answer) {
      return res.status(502).json({ error: 'AI উত্তর তৈরি হয়নি।' });
    }
    return res.json({ answer });
  } catch (error) {
    return handleGeminiError(res, error, 'chat-assist');
  }
});

// 3. Structured MCQ Quiz Generator
app.post('/api/ai/quiz', async (req: Request, res: Response) => {
  const ipKey = `quiz:${req.ip || 'unknown'}`;
  if (isRateLimited(ipKey, 20, 60_000)) {
    return res.status(429).json({ error: 'একটু অপেক্ষা করে নতুন কুইজ তৈরি করো।' });
  }
  try {
    const {
      studentClass = 'SSC / Class 10',
      subject = 'গণিত (General Math)',
      topic = 'গুরুত্বপূর্ণ অধ্যায়সমূহ',
      language = 'Bangla',
      count = 5,
    } = req.body ?? {};

    const safeCount = Math.min(Math.max(Number(count) || 5, 3), 10);

    const interaction = await ai.interactions.create({
      model: MODEL_ID,
      input: `Generate exactly ${safeCount} high-quality NCTB-style multiple-choice questions (MCQ) for ${String(
        studentClass
      ).slice(0, 40)}, Subject: ${String(subject).slice(0, 60)}, Topic: ${String(topic).slice(
        0,
        120
      )}. Output language: ${language === 'English' ? 'English' : 'Bangla (keep math/science symbols standard)'}. Each question must have exactly 4 distinct options and a concise explanation.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  options: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  correctIndex: { type: 'integer' },
                  explanation: { type: 'string' },
                },
                required: ['question', 'options', 'correctIndex', 'explanation'],
              },
            },
          },
          required: ['questions'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      return res.status(502).json({ error: 'কুইজ তৈরি করা যায়নি। আবার চেষ্টা করুন।' });
    }

    const parsed = JSON.parse(raw);
    const questions = Array.isArray(parsed?.questions)
      ? parsed.questions
          .filter(
            (q: { question?: string; options?: string[]; correctIndex?: number; explanation?: string }) =>
              typeof q.question === 'string' &&
              Array.isArray(q.options) &&
              q.options.length === 4 &&
              typeof q.correctIndex === 'number' &&
              q.correctIndex >= 0 &&
              q.correctIndex < 4
          )
          .slice(0, safeCount)
      : [];

    if (questions.length === 0) {
      return res.status(502).json({ error: 'সঠিক কুইজ প্রশ্ন তৈরি হয়নি। আবার চেষ্টা করুন।' });
    }

    return res.json({ questions });
  } catch (error) {
    return handleGeminiError(res, error, 'quiz');
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use('/api', (_req: Request, res: Response) => {
      res.status(404).json({ error: 'API endpoint not found' });
    });
    app.use(express.static(distPath));
    app.use('/src/assets', express.static(path.resolve(distPath, 'src/assets')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SSC Success Point Family server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
