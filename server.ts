import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express, { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';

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

function resolveConfinedUploadPath(filename: string): string | null {
  const safeBase = path.basename(filename);
  if (!/^[a-zA-Z0-9_\-]+\.[a-zA-Z0-9]+$/.test(safeBase)) return null;
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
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
  res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  if (ext === '.pdf') {
    // Avoid sandbox CSP on PDFs so Brave/Chrome/Edge native PDF viewers work when opened full-screen
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(filePath)}"`);
  } else {
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; media-src 'self'; img-src 'self'");
    if (!INLINE_SAFE_EXTENSIONS.has(ext)) {
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
    }
  }
  return res.sendFile(filePath);
});

// --- Built-in /api/files endpoints (mirrors netlify/functions/files.mts for local/preview testing) ---
const FILES_DIR = path.resolve(__dirname, 'uploads_v2');
fs.mkdirSync(FILES_DIR, { recursive: true });
const UUID_RX = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const MAX_V2_BYTES = 20 * 1024 * 1024;
const MAX_V2_CHUNKS = 12;

interface LocalFileMeta {
  id: string;
  originalName: string;
  safeName: string;
  ext: string;
  mimeType: string;
  size: number;
  totalChunks: number;
  ownerUid: string;
  createdAt: number;
}

function buildFileMetaPath(id: string, suffix: 'meta' | 'init' | 'data'): string | null {
  if (!UUID_RX.test(id)) return null;
  const resolved = path.resolve(FILES_DIR, `${id}.${suffix}`);
  if (!resolved.startsWith(FILES_DIR + path.sep)) return null;
  return resolved;
}

function buildChunkPath(id: string, index: number): string | null {
  if (!UUID_RX.test(id) || !Number.isInteger(index) || index < 0 || index >= MAX_V2_CHUNKS) return null;
  const resolved = path.resolve(FILES_DIR, `${id}.part.${index}`);
  if (!resolved.startsWith(FILES_DIR + path.sep)) return null;
  return resolved;
}

function sanitizeLocalFileInfo(rawName: string, rawMime: string): {
  originalName: string;
  safeName: string;
  ext: string;
  mimeType: string;
} | { error: string } {
  let decoded = 'file';
  try {
    decoded = decodeURIComponent(rawName || 'file');
  } catch {
    decoded = rawName || 'file';
  }
  const originalName =
    decoded.replace(/[\u0000-\u001F\u007F/\\]/g, '_').trim().slice(0, 120) || 'file';
  const origExt = path.extname(originalName).toLowerCase();
  if (origExt && BLOCKED_UPLOAD_EXTENSIONS.has(origExt)) {
    return { error: 'নিরাপত্তার কারণে এই ধরনের স্ক্রিপ্ট বা অ্যাপ ফাইল আপলোড করা যাবে না।' };
  }
  let ext = '';
  if (origExt && ALLOWED_UPLOAD_EXTENSIONS.has(origExt)) {
    ext = origExt;
  } else if (ALLOWED_UPLOAD_EXT_BY_MIME[rawMime]) {
    ext = ALLOWED_UPLOAD_EXT_BY_MIME[rawMime];
  }
  if (!ext || !ALLOWED_UPLOAD_EXTENSIONS.has(ext) || BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
    return {
      error: 'এই ফাইল ফরম্যাটটি সাপোর্টেড নয়। ছবি, ভিডিও, অডিও, PDF, DOC, PPT, XLS, TXT, MD, CSV, EPUB বা ZIP ফাইল আপলোড করো।',
    };
  }
  const baseRaw = origExt ? originalName.slice(0, -origExt.length) : originalName;
  const safeBase =
    baseRaw.replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 48) ||
    'study_file';
  return {
    originalName,
    safeName: `${safeBase}${ext}`,
    ext,
    mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
  };
}

function buildContentDispositionHeader(disposition: 'inline' | 'attachment', safeName: string, originalName: string): string {
  const asciiFallback = safeName.replace(/["\\\r\n]/g, '_');
  const utf8Encoded = encodeURIComponent(originalName).replace(/['()*]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

app.post('/api/files/upload', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseIdToken(req);
  if (!uid) {
    return res.status(401).json({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' });
  }
  const rawMime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const info = sanitizeLocalFileInfo(String(req.headers['x-file-name'] || 'file'), rawMime);
  if ('error' in info) {
    return res.status(400).json({ error: info.error });
  }
  const id = crypto.randomUUID();
  const dataPath = buildFileMetaPath(id, 'data');
  const metaPath = buildFileMetaPath(id, 'meta');
  if (!dataPath || !metaPath) {
    return res.status(500).json({ error: 'ফাইল সেভ করা যায়নি।' });
  }
  const ws = fs.createWriteStream(dataPath);
  let bytes = 0;
  let aborted = false;
  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    bytes += chunk.length;
    if (bytes > MAX_V2_BYTES) {
      aborted = true;
      ws.destroy();
      if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
      if (!res.headersSent) res.status(413).json({ error: 'ফাইলের সাইজ সর্বোচ্চ ২০ MB হতে পারবে।' });
      req.destroy();
    }
  });
  ws.on('finish', () => {
    if (aborted || res.headersSent) return;
    if (bytes === 0) {
      if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
      return res.status(400).json({ error: 'খালি ফাইল আপলোড করা যাবে না।' });
    }
    const meta: LocalFileMeta = {
      id,
      originalName: info.originalName,
      safeName: info.safeName,
      ext: info.ext,
      mimeType: info.mimeType,
      size: bytes,
      totalChunks: 0,
      ownerUid: uid,
      createdAt: Date.now(),
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta));
    res.json({
      id,
      url: `/api/files/${id}/${encodeURIComponent(info.safeName)}`,
      name: info.originalName,
      size: bytes,
      mimeType: info.mimeType,
    });
  });
  ws.on('error', () => {
    if (aborted || res.headersSent) return;
    aborted = true;
    res.status(500).json({ error: 'ফাইল সেভ করতে সমস্যা হয়েছে।' });
  });
  req.pipe(ws);
});

app.post('/api/files/chunk', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseIdToken(req);
  if (!uid) {
    return res.status(401).json({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' });
  }
  const id = String(req.query.id || '').trim();
  const index = Number(req.query.index);
  const initPath = buildFileMetaPath(id, 'init');
  const partPath = buildChunkPath(id, index);
  if (!initPath || !partPath || !fs.existsSync(initPath)) {
    return res.status(404).json({ error: 'আপলোড সেশন পাওয়া যায়নি। আবার চেষ্টা করো।' });
  }
  const session = JSON.parse(fs.readFileSync(initPath, 'utf8')) as LocalFileMeta;
  if (session.ownerUid !== uid) {
    return res.status(403).json({ error: 'এই আপলোডে অনুমতি নেই।' });
  }
  const ws = fs.createWriteStream(partPath);
  let bytes = 0;
  let aborted = false;
  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    bytes += chunk.length;
    if (bytes > 4 * 1024 * 1024) {
      aborted = true;
      ws.destroy();
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      if (!res.headersSent) res.status(413).json({ error: 'ফাইলের অংশটি খুব বড়।' });
      req.destroy();
    }
  });
  ws.on('finish', () => {
    if (aborted || res.headersSent) return;
    res.json({ ok: true, index, receivedBytes: bytes });
  });
  ws.on('error', () => {
    if (!res.headersSent) res.status(500).json({ error: 'অংশ সেভ করা যায়নি।' });
  });
  req.pipe(ws);
});

app.use(express.json({ limit: '10mb' }));

app.post('/api/files/init', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseIdToken(req);
  if (!uid) {
    return res.status(401).json({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' });
  }
  const { name, size, mimeType, totalChunks } = req.body as {
    name?: string;
    size?: number;
    mimeType?: string;
    totalChunks?: number;
  };
  const numSize = Number(size || 0);
  const numChunks = Number(totalChunks || 0);
  if (!Number.isFinite(numSize) || numSize <= 0 || numSize > MAX_V2_BYTES) {
    return res.status(413).json({ error: 'ফাইলের সাইজ সর্বোচ্চ ২০ MB হতে পারবে।' });
  }
  if (!Number.isInteger(numChunks) || numChunks < 1 || numChunks > MAX_V2_CHUNKS) {
    return res.status(400).json({ error: 'অবৈধ ফাইল অংশ সংখ্যা।' });
  }
  const rawMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const info = sanitizeLocalFileInfo(String(name || 'file'), rawMime);
  if ('error' in info) {
    return res.status(400).json({ error: info.error });
  }
  const id = crypto.randomUUID();
  const initPath = buildFileMetaPath(id, 'init');
  if (!initPath) {
    return res.status(500).json({ error: 'সেশন তৈরি করা যায়নি।' });
  }
  const session: LocalFileMeta = {
    id,
    originalName: info.originalName,
    safeName: info.safeName,
    ext: info.ext,
    mimeType: info.mimeType,
    size: numSize,
    totalChunks: numChunks,
    ownerUid: uid,
    createdAt: Date.now(),
  };
  fs.writeFileSync(initPath, JSON.stringify(session));
  res.json({ id, safeName: info.safeName });
});

app.post('/api/files/finalize', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseIdToken(req);
  if (!uid) {
    return res.status(401).json({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' });
  }
  const id = String((req.body as { id?: string })?.id || '').trim();
  const initPath = buildFileMetaPath(id, 'init');
  const metaPath = buildFileMetaPath(id, 'meta');
  const dataPath = buildFileMetaPath(id, 'data');
  if (!initPath || !metaPath || !dataPath || !fs.existsSync(initPath)) {
    return res.status(404).json({ error: 'আপলোড সেশন পাওয়া যায়নি। আবার চেষ্টা করো।' });
  }
  const session = JSON.parse(fs.readFileSync(initPath, 'utf8')) as LocalFileMeta;
  if (session.ownerUid !== uid) {
    return res.status(403).json({ error: 'এই আপলোডে অনুমতি নেই।' });
  }
  let totalActual = 0;
  const out = fs.createWriteStream(dataPath);
  for (let i = 0; i < session.totalChunks; i++) {
    const partPath = buildChunkPath(id, i);
    if (!partPath || !fs.existsSync(partPath)) {
      out.destroy();
      if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
      return res.status(400).json({ error: `ফাইলের অংশ ${i + 1} পাওয়া যায়নি। আবার আপলোড করো।` });
    }
    const buf = fs.readFileSync(partPath);
    totalActual += buf.length;
    if (totalActual > MAX_V2_BYTES) {
      out.destroy();
      if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
      return res.status(413).json({ error: 'ফাইলের সাইজ সর্বোচ্চ ২০ MB হতে পারবে।' });
    }
    out.write(buf);
    fs.unlinkSync(partPath);
  }
  out.end();
  await new Promise<void>((resolve, reject) => {
    out.on('finish', resolve);
    out.on('error', reject);
  });
  const meta: LocalFileMeta = { ...session, size: totalActual, totalChunks: 0 };
  fs.writeFileSync(metaPath, JSON.stringify(meta));
  fs.unlinkSync(initPath);
  res.json({
    id: meta.id,
    url: `/api/files/${meta.id}/${encodeURIComponent(meta.safeName)}`,
    name: meta.originalName,
    size: meta.size,
    mimeType: meta.mimeType,
  });
});

app.get(['/api/files/:id', '/api/files/:id/:safeName'], (req: Request, res: Response) => {
  const id = String(req.params.id || '').trim();
  const metaPath = buildFileMetaPath(id, 'meta');
  const dataPath = buildFileMetaPath(id, 'data');
  if (!metaPath || !dataPath || !fs.existsSync(metaPath) || !fs.existsSync(dataPath)) {
    return res.status(404).send('File not found');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as LocalFileMeta;
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(meta.ext) || BLOCKED_UPLOAD_EXTENSIONS.has(meta.ext)) {
    return res.status(403).send('Forbidden file type');
  }
  const forceDownload = req.query.download === '1';
  const inlineSafe = !forceDownload && INLINE_SAFE_EXTENSIONS.has(meta.ext);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', meta.mimeType || MIME_BY_EXT[meta.ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader(
    'Content-Disposition',
    buildContentDispositionHeader(inlineSafe ? 'inline' : 'attachment', meta.safeName, meta.originalName)
  );
  return res.sendFile(dataPath);
});

// Health endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

function isBlockedHostnameLocal(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '0.0.0.0' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

function normalizeAiMime(rawMime: string, nameOrPath: string): string {
  const clean = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (clean.startsWith('image/') || clean === 'application/pdf') return clean;
  const lower = nameOrPath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return clean;
}

type AiInputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string };

async function loadMediaBlockExpress(rawUrl: string): Promise<AiInputBlock | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const MAX_BYTES = 6 * 1024 * 1024;

  // Read local /api/files/:id directly from disk (no HTTP loopback, zero SSRF risk)
  const localFileMatch = rawUrl.match(/\/api\/files\/([a-f0-9\-]{36})(?:\/|$)/);
  if (localFileMatch && UUID_RX.test(localFileMatch[1])) {
    const metaPath = buildFileMetaPath(localFileMatch[1], 'meta');
    const dataPath = buildFileMetaPath(localFileMatch[1], 'data');
    if (metaPath && dataPath && fs.existsSync(metaPath) && fs.existsSync(dataPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as LocalFileMeta;
      const stat = fs.statSync(dataPath);
      if (stat.size > 0 && stat.size <= MAX_BYTES) {
        const mime = normalizeAiMime(meta.mimeType || '', meta.safeName || '');
        if (mime.startsWith('image/') || mime === 'application/pdf') {
          const buf = fs.readFileSync(dataPath);
          return {
            type: mime === 'application/pdf' ? 'document' : 'image',
            mime_type: mime,
            data: buf.toString('base64'),
          };
        }
      }
    }
    return null;
  }

  // Safe public HTTPS fetch fallback
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || isBlockedHostnameLocal(parsed.hostname)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(parsed.toString(), { method: 'GET', redirect: 'error', signal: controller.signal });
    if (!resp.ok) return null;
    const len = Number(resp.headers.get('content-length') || 0);
    if (len > MAX_BYTES) return null;
    const mime = normalizeAiMime(resp.headers.get('content-type') || '', parsed.pathname);
    if (!mime.startsWith('image/') && mime !== 'application/pdf') return null;
    const ab = await resp.arrayBuffer();
    if (!ab || ab.byteLength === 0 || ab.byteLength > MAX_BYTES) return null;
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

app.post('/api/exam-ai-grade', express.json({ limit: '512kb' }), async (req: Request, res: Response) => {
  const uid = await verifyFirebaseIdToken(req);
  if (!uid) {
    return res.status(401).json({ error: 'AI খাতা যাচাই করতে আগে লগইন করো।' });
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return res.status(503).json({
      error: 'AI খাতা যাচাই সেবাটি এখনো সার্ভার কী ছাড়া আছে। সার্ভার এনভায়রনমেন্টে GEMINI_API_KEY যোগ করলে এটি চালু হবে।',
    });
  }

  const body = (req.body || {}) as {
    examTitle?: string;
    subject?: string;
    examMode?: 'mcq' | 'written';
    totalMarks?: number;
    description?: string;
    questions?: Array<{ question?: string; options?: string[]; correctIndex?: number }>;
    questionPaperUrl?: string;
    answerText?: string;
    answerFiles?: Array<{ url?: string; name?: string; kind?: string }>;
    studentName?: string;
  };

  const totalMarks = Math.max(1, Math.min(100, Math.round(Number(body.totalMarks) || 20)));
  const examTitle = String(body.examTitle || 'পরীক্ষা').slice(0, 140);
  const subject = String(body.subject || '').slice(0, 60);
  const description = String(body.description || '').slice(0, 1000);
  const studentName = String(body.studentName || 'শিক্ষার্থী').slice(0, 80);
  const answerText = String(body.answerText || '').slice(0, 4000);
  const questions = Array.isArray(body.questions) ? body.questions.slice(0, 40) : [];
  const answerFiles = Array.isArray(body.answerFiles) ? body.answerFiles.slice(0, 6) : [];

  const blocks: AiInputBlock[] = [
    {
      type: 'text',
      text:
        `পরীক্ষার নাম: ${examTitle}\n` +
        `বিষয়: ${subject}\n` +
        `ধরন: ${body.examMode === 'written' ? 'লিখিত / ছবি প্রশ্নপত্র' : 'MCQ'}\n` +
        `পূর্ণমান: ${totalMarks}\n` +
        `শিক্ষার্থী: ${studentName}\n` +
        (description ? `নির্দেশনা / প্রশ্ন টেক্সট:\n${description}\n` : ''),
    },
  ];
  let loadedFilesCount = 0;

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
    const paperBlock = await loadMediaBlockExpress(body.questionPaperUrl);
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
    const block = await loadMediaBlockExpress(f.url);
    if (block) {
      blocks.push({ type: 'text', text: `শিক্ষার্থীর খাতার পৃষ্ঠা/ফাইল ${i + 1} (${f.name || 'file'}):` });
      blocks.push(block);
      loadedFilesCount += 1;
    }
  }

  if (!answerText.trim() && loadedFilesCount === 0 && questions.length === 0) {
    return res.status(400).json({ error: 'যাচাই করার মতো কোনো উত্তরপত্র বা ছবি পাওয়া যায়নি।' });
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
            totalMarks: { type: 'integer' },
            suggestedScore: { type: 'integer' },
            correctCount: { type: 'integer' },
            wrongCount: { type: 'integer' },
            partialCount: { type: 'integer' },
            summary: { type: 'string' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  questionLabel: { type: 'string' },
                  status: { type: 'string', enum: ['correct', 'wrong', 'partial', 'unanswered'] },
                  studentAnswer: { type: 'string' },
                  expectedAnswer: { type: 'string' },
                  feedback: { type: 'string' },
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
      return res.status(502).json({ error: 'AI থেকে উত্তর পাওয়া যায়নি। একটু পরে আবার চেষ্টা করো।' });
    }
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const rawItems = Array.isArray(parsed.items) ? parsed.items.slice(0, 20) : [];
    const items = rawItems.map((it, idx) => {
      const row = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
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
    const report = {
      totalMarks,
      suggestedScore: Math.max(0, Math.min(totalMarks, Math.round(Number(parsed.suggestedScore) || 0))),
      correctCount: Math.max(0, Math.round(Number(parsed.correctCount) || items.filter((i) => i.status === 'correct').length)),
      wrongCount: Math.max(
        0,
        Math.round(
          Number(parsed.wrongCount) || items.filter((i) => i.status === 'wrong' || i.status === 'unanswered').length
        )
      ),
      partialCount: Math.max(0, Math.round(Number(parsed.partialCount) || items.filter((i) => i.status === 'partial').length)),
      summary: String(parsed.summary || 'AI খাতা যাচাই সম্পন্ন হয়েছে।').slice(0, 500),
      items,
    };
    return res.json({ report });
  } catch (err) {
    console.error('AI exam grading error:', err);
    return res.status(502).json({
      error: 'AI দিয়ে খাতা যাচাই করতে সমস্যা হয়েছে। ছবি স্পষ্ট আছে কিনা দেখে আবার চেষ্টা করো।',
    });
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
