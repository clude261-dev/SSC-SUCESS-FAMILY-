import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';
import firebaseConfig from '../../firebase-applet-config.json';

const STORE_NAME = 'ssc-study-files';
const MAX_TOTAL_BYTES = 20 * 1024 * 1024; // 20 MB (matches Netlify streaming response limit)
const MAX_SINGLE_BYTES = 3.5 * 1024 * 1024; // 3.5 MB safe single-request limit
const MAX_CHUNK_BYTES = 3.5 * 1024 * 1024; // 3.5 MB safe chunk limit
const MAX_CHUNKS = 12;

const UUID_RX = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const BLOCKED_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.svg', '.xml', '.xsl', '.xslt',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json',
  '.php', '.phtml', '.py', '.rb', '.pl', '.sh', '.bash',
  '.exe', '.msi', '.bat', '.cmd', '.com', '.scr', '.vbs', '.ps1', '.jar', '.apk', '.dll',
]);

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/3gpp': '.3gp',
  'video/x-matroska': '.mkv',
  'video/x-msvideo': '.avi',
  'video/ogg': '.ogv',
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
  '.pdf', '.txt', '.md', '.csv',
]);

interface FileMeta {
  id: string;
  originalName: string;
  safeName: string;
  ext: string;
  mimeType: string;
  size: number;
  totalChunks: number; // 0 means single blob at `${id}.data`
  ownerUid: string;
  createdAt: number;
}

interface InitSession {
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function extractSubPath(pathname: string): string {
  return pathname
    .replace(/^\/api\/files\/?/, '')
    .replace(/^\/\.netlify\/functions\/files\/?/, '')
    .replace(/^\/+/, '');
}

function sanitizeFileInfo(rawName: string, rawMime: string): {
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
  const lastDot = originalName.lastIndexOf('.');
  const rawExt = lastDot > 0 ? originalName.slice(lastDot).toLowerCase() : '';

  if (rawExt && BLOCKED_EXTENSIONS.has(rawExt)) {
    return { error: 'নিরাপত্তার কারণে এই ধরনের স্ক্রিপ্ট বা অ্যাপ ফাইল আপলোড করা যাবে না।' };
  }

  const normalizedMime = (rawMime || '').split(';')[0].trim().toLowerCase();
  let ext = '';
  if (rawExt && MIME_BY_EXT[rawExt]) {
    ext = rawExt;
  } else if (EXT_BY_MIME[normalizedMime]) {
    ext = EXT_BY_MIME[normalizedMime];
  }

  if (!ext || !MIME_BY_EXT[ext] || BLOCKED_EXTENSIONS.has(ext)) {
    return {
      error:
        'এই ফাইল ফরম্যাটটি সাপোর্টেড নয়। ছবি, ভিডিও, অডিও, PDF, DOC, PPT, XLS, TXT, MD, CSV, EPUB বা ZIP ফাইল আপলোড করো।',
    };
  }

  const baseRaw = lastDot > 0 ? originalName.slice(0, lastDot) : originalName;
  const safeBase =
    baseRaw
      .replace(/[^a-zA-Z0-9_\-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 48) || 'study_file';

  return {
    originalName,
    safeName: `${safeBase}${ext}`,
    ext,
    mimeType: MIME_BY_EXT[ext],
  };
}

function buildContentDisposition(disposition: 'inline' | 'attachment', safeName: string, originalName: string): string {
  const asciiFallback = safeName.replace(/["\\\r\n]/g, '_');
  const utf8Encoded = encodeURIComponent(originalName).replace(/['()*]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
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

  // Quick structural & audience check before calling Identity Toolkit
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

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const subPath = extractSubPath(url.pathname);
  const method = req.method.toUpperCase();

  // CORS preflight for browser fetch / XHR
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-File-Name',
      },
    });
  }

  let store;
  try {
    store = getStore({ name: STORE_NAME, consistency: 'strong' });
  } catch (err) {
    console.error('Netlify Blobs initialization error:', err);
    return jsonResponse(
      { error: 'ফাইল স্টোরেজ এখন প্রস্তুত হচ্ছে। একটু পরে আবার চেষ্টা করো।' },
      503
    );
  }

  // --- 1) Single-shot binary upload (<= 3.5 MB) ---
  if (method === 'POST' && subPath === 'upload') {
    const uid = await verifyFirebaseIdToken(req);
    if (!uid) {
      return jsonResponse({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' }, 401);
    }

    const rawName = req.headers.get('x-file-name') || 'file';
    const rawMime = req.headers.get('content-type') || '';
    const info = sanitizeFileInfo(rawName, rawMime);
    if ('error' in info) {
      return jsonResponse({ error: info.error }, 400);
    }

    const buffer = await req.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) {
      return jsonResponse({ error: 'খালি ফাইল আপলোড করা যাবে না।' }, 400);
    }
    if (buffer.byteLength > MAX_SINGLE_BYTES) {
      return jsonResponse({ error: 'বড় ফাইলটি চাংক আপলোডে পাঠাও।' }, 413);
    }

    const id = crypto.randomUUID();
    const meta: FileMeta = {
      id,
      originalName: info.originalName,
      safeName: info.safeName,
      ext: info.ext,
      mimeType: info.mimeType,
      size: buffer.byteLength,
      totalChunks: 0,
      ownerUid: uid,
      createdAt: Date.now(),
    };

    await store.set(`${id}.data`, buffer);
    await store.setJSON(`${id}.meta`, meta);

    return jsonResponse({
      id,
      url: `${url.origin}/api/files/${id}/${encodeURIComponent(info.safeName)}`,
      name: info.originalName,
      size: meta.size,
      mimeType: meta.mimeType,
    });
  }

  // --- 2) Chunked upload: Init ---
  if (method === 'POST' && subPath === 'init') {
    const uid = await verifyFirebaseIdToken(req);
    if (!uid) {
      return jsonResponse({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' }, 401);
    }

    let payload: { name?: string; size?: number; mimeType?: string; totalChunks?: number };
    try {
      payload = (await req.json()) as typeof payload;
    } catch {
      return jsonResponse({ error: 'অবৈধ অনুরোধ।' }, 400);
    }

    const size = Number(payload.size || 0);
    const totalChunks = Number(payload.totalChunks || 0);
    if (!Number.isFinite(size) || size <= 0 || size > MAX_TOTAL_BYTES) {
      return jsonResponse({ error: 'ফাইলের সাইজ সর্বোচ্চ ২০ MB হতে পারবে।' }, 413);
    }
    if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > MAX_CHUNKS) {
      return jsonResponse({ error: 'অবৈধ ফাইল অংশ সংখ্যা।' }, 400);
    }

    const info = sanitizeFileInfo(String(payload.name || 'file'), String(payload.mimeType || ''));
    if ('error' in info) {
      return jsonResponse({ error: info.error }, 400);
    }

    const id = crypto.randomUUID();
    const session: InitSession = {
      id,
      originalName: info.originalName,
      safeName: info.safeName,
      ext: info.ext,
      mimeType: info.mimeType,
      size,
      totalChunks,
      ownerUid: uid,
      createdAt: Date.now(),
    };
    await store.setJSON(`${id}.init`, session);

    return jsonResponse({ id, safeName: info.safeName });
  }

  // --- 3) Chunked upload: Send chunk ---
  if (method === 'POST' && subPath === 'chunk') {
    const uid = await verifyFirebaseIdToken(req);
    if (!uid) {
      return jsonResponse({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' }, 401);
    }

    const id = (url.searchParams.get('id') || '').trim();
    const index = Number(url.searchParams.get('index'));
    if (!UUID_RX.test(id) || !Number.isInteger(index) || index < 0 || index >= MAX_CHUNKS) {
      return jsonResponse({ error: 'অবৈধ আপলোড আইডি বা অংশ নম্বর।' }, 400);
    }

    const session = (await store.get(`${id}.init`, { type: 'json' })) as InitSession | null;
    if (!session) {
      return jsonResponse({ error: 'আপলোড সেশন পাওয়া যায়নি। আবার চেষ্টা করো।' }, 404);
    }
    if (session.ownerUid !== uid) {
      return jsonResponse({ error: 'এই আপলোডে অনুমতি নেই।' }, 403);
    }
    if (index >= session.totalChunks) {
      return jsonResponse({ error: 'অবৈধ অংশ নম্বর।' }, 400);
    }

    const chunkBuf = await req.arrayBuffer();
    if (!chunkBuf || chunkBuf.byteLength === 0 || chunkBuf.byteLength > MAX_CHUNK_BYTES) {
      return jsonResponse({ error: 'ফাইলের অংশটি অবৈধ বা খুব বড়।' }, 413);
    }

    await store.set(`${id}.part.${index}`, chunkBuf, {
      metadata: { size: chunkBuf.byteLength },
    });
    return jsonResponse({ ok: true, index, receivedBytes: chunkBuf.byteLength });
  }

  // --- 4) Chunked upload: Finalize ---
  if (method === 'POST' && subPath === 'finalize') {
    const uid = await verifyFirebaseIdToken(req);
    if (!uid) {
      return jsonResponse({ error: 'ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।' }, 401);
    }

    let payload: { id?: string };
    try {
      payload = (await req.json()) as { id?: string };
    } catch {
      return jsonResponse({ error: 'অবৈধ অনুরোধ।' }, 400);
    }

    const id = String(payload.id || '').trim();
    if (!UUID_RX.test(id)) {
      return jsonResponse({ error: 'অবৈধ আপলোড আইডি।' }, 400);
    }

    const session = (await store.get(`${id}.init`, { type: 'json' })) as InitSession | null;
    if (!session) {
      return jsonResponse({ error: 'আপলোড সেশন পাওয়া যায়নি। আবার চেষ্টা করো।' }, 404);
    }
    if (session.ownerUid !== uid) {
      return jsonResponse({ error: 'এই আপলোডে অনুমতি নেই।' }, 403);
    }

    // Verify all chunks exist (via metadata checks without buffering entire file in RAM)
    let totalActual = 0;
    for (let i = 0; i < session.totalChunks; i++) {
      const partMeta = await store.getMetadata(`${id}.part.${i}`);
      if (!partMeta) {
        return jsonResponse({ error: `ফাইলের অংশ ${i + 1} পাওয়া যায়নি। আবার আপলোড করো।` }, 400);
      }
      const partLen = Number((partMeta.metadata as { size?: number } | undefined)?.size || 0);
      totalActual += partLen;
      if (totalActual > MAX_TOTAL_BYTES) {
        return jsonResponse({ error: 'ফাইলের সাইজ সর্বোচ্চ ২০ MB হতে পারবে।' }, 413);
      }
    }

    const meta: FileMeta = {
      id: session.id,
      originalName: session.originalName,
      safeName: session.safeName,
      ext: session.ext,
      mimeType: session.mimeType,
      size: totalActual > 0 ? totalActual : session.size,
      totalChunks: session.totalChunks,
      ownerUid: session.ownerUid,
      createdAt: session.createdAt,
    };

    await store.setJSON(`${id}.meta`, meta);
    try {
      await store.delete(`${id}.init`);
    } catch {
      // non-fatal cleanup
    }

    return jsonResponse({
      id: meta.id,
      url: `${url.origin}/api/files/${meta.id}/${encodeURIComponent(meta.safeName)}`,
      name: meta.originalName,
      size: meta.size,
      mimeType: meta.mimeType,
    });
  }

  // --- 5) Stream / download file: GET or HEAD /api/files/:id/:safeName ---
  if (method === 'GET' || method === 'HEAD') {
    const id = subPath.split('/')[0] || '';
    if (!UUID_RX.test(id)) {
      return new Response('File not found', { status: 404 });
    }

    const meta = (await store.get(`${id}.meta`, { type: 'json' })) as FileMeta | null;
    if (!meta || !MIME_BY_EXT[meta.ext] || BLOCKED_EXTENSIONS.has(meta.ext)) {
      return new Response('File not found', { status: 404 });
    }

    const forceDownload = url.searchParams.get('download') === '1';
    const isInlineAllowed = !forceDownload && INLINE_SAFE_EXTENSIONS.has(meta.ext);
    const headers = new Headers({
      'Content-Type': meta.mimeType || MIME_BY_EXT[meta.ext] || 'application/octet-stream',
      'Content-Disposition': buildContentDisposition(
        isInlineAllowed ? 'inline' : 'attachment',
        meta.safeName,
        meta.originalName
      ),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    });
    if (meta.size > 0) {
      headers.set('Content-Length', String(meta.size));
    }

    if (method === 'HEAD') {
      return new Response(null, { status: 200, headers });
    }

    // Single-blob file
    if (!meta.totalChunks || meta.totalChunks <= 0) {
      const stream = await store.get(`${id}.data`, { type: 'stream' });
      if (!stream) {
        return new Response('File not found', { status: 404 });
      }
      return new Response(stream, { status: 200, headers });
    }

    // Multi-chunk file: stream chunks sequentially to keep memory tiny
    const totalChunks = meta.totalChunks;
    const combinedStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for (let i = 0; i < totalChunks; i++) {
            const chunkBuf = await store.get(`${id}.part.${i}`, { type: 'arrayBuffer' });
            if (!chunkBuf) {
              controller.error(new Error(`Missing chunk ${i}`));
              return;
            }
            controller.enqueue(new Uint8Array(chunkBuf));
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return new Response(combinedStream, { status: 200, headers });
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
};

export const config: Config = {
  path: ['/api/files', '/api/files/*'],
};
