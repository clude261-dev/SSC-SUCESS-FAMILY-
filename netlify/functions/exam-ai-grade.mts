import { GoogleGenAI } from '@google/genai';
import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';
import firebaseConfig from '../../firebase-applet-config.json';

const STORE_NAME = 'ssc-study-files';
const UUID_RX = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const MAX_FETCH_BYTES = 6 * 1024 * 1024;
const MAX_ANSWER_FILES = 6;
const FETCH_TIMEOUT_MS = 12_000;

interface IncomingQuestion {
  question?: string;
  options?: string[];
  correctIndex?: number;
  explanation?: string;
}

interface IncomingAnswerFile {
  url?: string;
  name?: string;
  kind?: 'image' | 'pdf' | 'file';
}

interface GradeRequestBody {
  examTitle?: string;
  subject?: string;
  examMode?: 'mcq' | 'written';
  totalMarks?: number;
  description?: string;
  questions?: IncomingQuestion[];
  questionPaperUrl?: string;
  questionPaperType?: string;
  answerText?: string;
  answerFiles?: IncomingAnswerFile[];
  studentName?: string;
}

interface GradeItem {
  questionLabel: string;
  status: 'correct' | 'wrong' | 'partial' | 'unanswered';
  studentAnswer: string;
  expectedAnswer: string;
  feedback: string;
}

interface GradeReport {
  totalMarks: number;
  suggestedScore: number;
  correctCount: number;
  wrongCount: number;
  partialCount: number;
  summary: string;
  items: GradeItem[];
}

type InputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(req: Request): Promise<string | null> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  const projectId = firebaseConfig.projectId;
  const apiKey = firebaseConfig.apiKey;
  if (!projectId || !apiKey) return null;

  const payload = decodeJwtPayload(idToken);
  if (!payload) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; disabled?: boolean; emailVerified?: boolean }>;
    };
    const account = data?.users?.[0];
    if (!account?.localId || account.disabled || account.emailVerified !== true) {
      return null;
    }
    return account.localId;
  } catch {
    return null;
  }
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '0.0.0.0' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

function normalizeMime(rawMime: string, urlPath: string): string {
  const clean = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (clean.startsWith('image/') || clean === 'application/pdf') return clean;
  const lower = urlPath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return clean;
}

function extractBlobId(rawUrl: string, reqOrigin: string): string | null {
  try {
    const parsed = rawUrl.startsWith('/') ? new URL(rawUrl, reqOrigin) : new URL(rawUrl);
    if (rawUrl.startsWith('/') || parsed.origin === reqOrigin) {
      const m = parsed.pathname.match(/^\/api\/files\/([a-f0-9\-]{36})(?:\/|$)/);
      if (m && UUID_RX.test(m[1])) return m[1];
    }
    return null;
  } catch {
    return null;
  }
}

async function loadMediaBlock(rawUrl: string, reqOrigin: string): Promise<InputBlock | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  // Fast path: read directly from Netlify Blobs when file is hosted on /api/files/:id
  const blobId = extractBlobId(rawUrl, reqOrigin);
  if (blobId) {
    try {
      const store = getStore({ name: STORE_NAME, consistency: 'strong' });
      const meta = (await store.get(`${blobId}.meta`, { type: 'json' })) as {
        mimeType?: string;
        safeName?: string;
        size?: number;
        totalChunks?: number;
      } | null;
      if (!meta || (meta.size && meta.size > MAX_FETCH_BYTES)) return null;
      const mime = normalizeMime(meta.mimeType || '', meta.safeName || '');
      if (!mime.startsWith('image/') && mime !== 'application/pdf') return null;

      let buf: Buffer | null = null;
      if (!meta.totalChunks || meta.totalChunks <= 0) {
        const ab = await store.get(`${blobId}.data`, { type: 'arrayBuffer' });
        if (ab) buf = Buffer.from(ab);
      } else {
        const parts: Buffer[] = [];
        let total = 0;
        for (let i = 0; i < meta.totalChunks; i++) {
          const ab = await store.get(`${blobId}.part.${i}`, { type: 'arrayBuffer' });
          if (!ab) return null;
          total += ab.byteLength;
          if (total > MAX_FETCH_BYTES) return null;
          parts.push(Buffer.from(ab));
        }
        buf = Buffer.concat(parts);
      }
      if (!buf || buf.byteLength === 0 || buf.byteLength > MAX_FETCH_BYTES) return null;
      return {
        type: mime === 'application/pdf' ? 'document' : 'image',
        mime_type: mime,
        data: buf.toString('base64'),
      };
    } catch {
      return null;
    }
  }

  // Fallback: safe public HTTPS fetch with SSRF guard
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || isBlockedHostname(parsed.hostname)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const len = Number(resp.headers.get('content-length') || 0);
    if (len > MAX_FETCH_BYTES) return null;
    const mime = normalizeMime(resp.headers.get('content-type') || '', parsed.pathname);
    if (!mime.startsWith('image/') && mime !== 'application/pdf') return null;

    const ab = await resp.arrayBuffer();
    if (!ab || ab.byteLength === 0 || ab.byteLength > MAX_FETCH_BYTES) return null;
    return {
      type: mime === 'application/pdf' ? 'document' : 'image',
      mime_type: mime,
      data: Buffer.from(ab).toString('base64'),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeReport(raw: unknown, totalMarks: number): GradeReport {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<GradeReport>;
  const rawItems = Array.isArray(obj.items) ? obj.items.slice(0, 20) : [];
  const items: GradeItem[] = rawItems.map((it, idx) => {
    const row = (it && typeof it === 'object' ? it : {}) as Partial<GradeItem>;
    const st =
      row.status === 'correct' || row.status === 'wrong' || row.status === 'partial' || row.status === 'unanswered'
        ? row.status
        : 'partial';
    return {
      questionLabel: String(row.questionLabel || `প্রশ্ন ${idx + 1}`).slice(0, 80),
      status: st,
      studentAnswer: String(row.studentAnswer || '—').slice(0, 220),
      expectedAnswer: String(row.expectedAnswer || '—').slice(0, 220),
      feedback: String(row.feedback || '').slice(0, 240),
    };
  });

  const correctCount =
    typeof obj.correctCount === 'number' && Number.isFinite(obj.correctCount)
      ? Math.max(0, Math.round(obj.correctCount))
      : items.filter((i) => i.status === 'correct').length;
  const wrongCount =
    typeof obj.wrongCount === 'number' && Number.isFinite(obj.wrongCount)
      ? Math.max(0, Math.round(obj.wrongCount))
      : items.filter((i) => i.status === 'wrong' || i.status === 'unanswered').length;
  const partialCount =
    typeof obj.partialCount === 'number' && Number.isFinite(obj.partialCount)
      ? Math.max(0, Math.round(obj.partialCount))
      : items.filter((i) => i.status === 'partial').length;

  const suggestedRaw =
    typeof obj.suggestedScore === 'number' && Number.isFinite(obj.suggestedScore)
      ? Math.round(obj.suggestedScore)
      : 0;
  const suggestedScore = Math.max(0, Math.min(totalMarks, suggestedRaw));

  return {
    totalMarks,
    suggestedScore,
    correctCount,
    wrongCount,
    partialCount,
    summary: String(obj.summary || 'AI খাতা যাচাই সম্পন্ন হয়েছে।').slice(0, 500),
    items,
  };
}

export default async (req: Request): Promise<Response> => {
  const method = req.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      },
    });
  }
  if (method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const uid = await verifyFirebaseIdToken(req);
  if (!uid) {
    return jsonResponse({ error: 'AI খাতা যাচাই করতে আগে লগইন করো।' }, 401);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'AI খাতা যাচাই সেবাটি এখনো সার্ভার কী ছাড়া আছে। Netlify Environment Variables-এ GEMINI_API_KEY যোগ করলে এটি চালু হবে।' },
      503
    );
  }

  let body: GradeRequestBody;
  try {
    body = (await req.json()) as GradeRequestBody;
  } catch {
    return jsonResponse({ error: 'অবৈধ অনুরোধ ডেটা।' }, 400);
  }

  const reqOrigin = new URL(req.url).origin;
  const totalMarks = Math.max(1, Math.min(100, Math.round(Number(body.totalMarks) || 20)));
  const examTitle = String(body.examTitle || 'পরীক্ষা').slice(0, 140);
  const subject = String(body.subject || '').slice(0, 60);
  const description = String(body.description || '').slice(0, 1000);
  const studentName = String(body.studentName || 'শিক্ষার্থী').slice(0, 80);
  const answerText = String(body.answerText || '').slice(0, 4000);
  const questions = Array.isArray(body.questions) ? body.questions.slice(0, 40) : [];
  const answerFiles = Array.isArray(body.answerFiles) ? body.answerFiles.slice(0, MAX_ANSWER_FILES) : [];

  const blocks: InputBlock[] = [];
  let loadedFilesCount = 0;

  blocks.push({
    type: 'text',
    text:
      `পরীক্ষার নাম: ${examTitle}\n` +
      `বিষয়: ${subject}\n` +
      `ধরন: ${body.examMode === 'written' ? 'লিখিত / ছবি প্রশ্নপত্র' : 'MCQ'}\n` +
      `পূর্ণমান: ${totalMarks}\n` +
      `শিক্ষার্থী: ${studentName}\n` +
      (description ? `নির্দেশনা / প্রশ্ন টেক্সট:\n${description}\n` : ''),
  });

  if (questions.length > 0) {
    const qLines = questions
      .map((q, idx) => {
        const opts = Array.isArray(q.options) ? q.options.map((o, oi) => `${oi + 1}) ${o}`).join(' | ') : '';
        const corr =
          typeof q.correctIndex === 'number' && Array.isArray(q.options) && q.options[q.correctIndex]
            ? q.options[q.correctIndex]
            : '';
        return `প্রশ্ন ${idx + 1}: ${q.question || ''}\nঅপশন: ${opts}\nসঠিক উত্তর: ${corr}`;
      })
      .join('\n\n');
    blocks.push({ type: 'text', text: `MCQ প্রশ্ন ও সঠিক উত্তর:\n${qLines}` });
  }

  if (body.questionPaperUrl) {
    const paperBlock = await loadMediaBlock(body.questionPaperUrl, reqOrigin);
    if (paperBlock) {
      blocks.push({ type: 'text', text: 'নিচে প্রশ্নপত্রের ছবি/PDF দেওয়া হলো:' });
      blocks.push(paperBlock);
      loadedFilesCount += 1;
    }
  }

  if (answerText.trim()) {
    blocks.push({ type: 'text', text: `শিক্ষার্থীর টাইপ করা উত্তর:\n${answerText}` });
  }

  for (let i = 0; i < answerFiles.length; i++) {
    const f = answerFiles[i];
    if (!f?.url) continue;
    const block = await loadMediaBlock(f.url, reqOrigin);
    if (block) {
      blocks.push({ type: 'text', text: `শিক্ষার্থীর খাতার পৃষ্ঠা/ফাইল ${i + 1} (${f.name || 'file'}):` });
      blocks.push(block);
      loadedFilesCount += 1;
    }
  }

  if (!answerText.trim() && loadedFilesCount === 0 && questions.length === 0) {
    return jsonResponse({ error: 'যাচাই করার মতো কোনো উত্তরপত্র বা ছবি পাওয়া যায়নি।' }, 400);
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'তুমি SSC Success Point Family-এর একজন দক্ষ, নিরপেক্ষ ও যত্নশীল বাংলাদেশি শিক্ষক। ' +
        'প্রশ্নপত্র (ছবি/PDF/টেক্সট) এবং শিক্ষার্থীর খাতার ছবি/PDF/লিখিত উত্তর ভালোভাবে পড়ে প্রতিটি প্রশ্নের উত্তর মিলিয়ে দেখো। ' +
        'কোন প্রশ্নে কোন উত্তর লেখা আছে তা বের করো, সঠিক উত্তরের সাথে তুলনা করো, কয়টি সঠিক/ভুল/আংশিক হলো তা গণনা করো এবং ' +
        `পূর্ণমান ${totalMarks}-এর মধ্যে বাস্তবসম্মত suggestedScore দাও। ` +
        'প্রতিটি প্রশ্ন সংক্ষিপ্ত ও পরিষ্কার বাংলায় items লিস্টে দাও (সর্বোচ্চ ২০টি প্রশ্ন)। ' +
        'যদি ছবি ঝাপসা হয় বা প্রশ্নপত্র/উত্তর না বোঝা যায়, তা feedback ও summary-তে স্পষ্ট করে জানাও।',
      input: blocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            totalMarks: { type: 'integer', description: 'পরীক্ষার পূর্ণমান' },
            suggestedScore: { type: 'integer', description: '০ থেকে পূর্ণমানের মধ্যে প্রস্তাবিত নম্বর' },
            correctCount: { type: 'integer', description: 'কয়টি প্রশ্ন সম্পূর্ণ সঠিক' },
            wrongCount: { type: 'integer', description: 'কয়টি প্রশ্ন ভুল বা উত্তর দেওয়া হয়নি' },
            partialCount: { type: 'integer', description: 'কয়টি প্রশ্ন আংশিক সঠিক' },
            summary: { type: 'string', description: 'বাংলায় সংক্ষিপ্ত সারসংক্ষেপ ও কোন প্রশ্নগুলোতে ভুল হয়েছে তার উল্লেখ' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  questionLabel: { type: 'string', description: 'যেমন: প্রশ্ন ১ বা ১(ক)' },
                  status: {
                    type: 'string',
                    enum: ['correct', 'wrong', 'partial', 'unanswered'],
                  },
                  studentAnswer: { type: 'string', description: 'শিক্ষার্থী খাতায় যা লিখেছে (সংক্ষেপে)' },
                  expectedAnswer: { type: 'string', description: 'সঠিক উত্তর কী হওয়া উচিত (সংক্ষেপে)' },
                  feedback: { type: 'string', description: 'সংক্ষিপ্ত বাংলা মন্তব্য' },
                },
                required: ['questionLabel', 'status', 'studentAnswer', 'expectedAnswer', 'feedback'],
              },
            },
          },
          required: ['totalMarks', 'suggestedScore', 'correctCount', 'wrongCount', 'partialCount', 'summary', 'items'],
        },
      },
    });

    const rawJson = interaction.output_text?.trim();
    if (!rawJson) {
      return jsonResponse({ error: 'AI থেকে উত্তর পাওয়া যায়নি। একটু পরে আবার চেষ্টা করো।' }, 502);
    }
    const parsed = JSON.parse(rawJson);
    const report = sanitizeReport(parsed, totalMarks);
    return jsonResponse({ report });
  } catch (err) {
    console.error('AI exam grading error:', err);
    return jsonResponse(
      { error: 'AI দিয়ে খাতা যাচাই করতে সমস্যা হয়েছে। ছবি স্পষ্ট আছে কিনা দেখে আবার চেষ্টা করো।' },
      502
    );
  }
};

export const config: Config = {
  path: '/api/exam-ai-grade',
};
