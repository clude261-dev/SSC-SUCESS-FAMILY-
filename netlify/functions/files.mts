import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';
import firebaseConfig from '../../firebase-applet-config.json';

const STORE_NAME = 'ssc-study-files';
const MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB via chunked upload & chunked browser assembly
const MAX_STREAM_BYTES = 18 * 1024 * 1024; // 18 MB safe ceiling under Netlify's 20 MB streaming response limit
const MAX_SINGLE_BYTES = 3.5 * 1024 * 1024; // 3.5 MB safe single-request limit
const MAX_CHUNK_BYTES = 3.5 * 1024 * 1024; // 3.5 MB safe chunk limit
const MAX_CHUNKS = 45; // 45 x 2.5 MB = 112.5 MB headroom
const DEFAULT_CHUNK_BYTES = 2.5 * 1024 * 1024;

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
  chunkSize?: number;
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
  chunkSize?: number;
  ownerUid: string;
  createdAt: number;
}

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildLargeFileAssemblerHtml(meta: FileMeta, forceDownload: boolean): string {
  const safeTitle = escapeHtmlText(meta.originalName || meta.safeName);
  const sizeMb = (meta.size / (1024 * 1024)).toFixed(1);
  const config = {
    id: meta.id,
    name: meta.originalName || meta.safeName,
    safeName: meta.safeName,
    ext: meta.ext,
    mimeType: meta.mimeType || MIME_BY_EXT[meta.ext] || 'application/octet-stream',
    size: meta.size,
    totalChunks: meta.totalChunks,
    forceDownload,
    inlineSafe: INLINE_SAFE_EXTENSIONS.has(meta.ext),
  };

  return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle} — SSC Success Point Family</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px}
  .card{width:100%;max-width:520px;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.35)}
  .badge{display:inline-block;background:#0f766e;color:#fff;font-size:11px;font-weight:700;padding:4px 10px;border-radius:8px;text-transform:uppercase;letter-spacing:.04em}
  h1{font-size:18px;line-height:1.4;margin:12px 0 6px;word-break:break-word}
  .meta{font-size:13px;color:#94a3b8;margin:0 0 18px}
  .bar-bg{width:100%;height:12px;background:#0f172a;border-radius:999px;overflow:hidden;border:1px solid #334155}
  .bar{height:100%;width:0%;background:linear-gradient(90deg,#14b8a6,#0d9488);transition:width .2s ease}
  .status{margin:12px 0 0;font-size:13px;color:#cbd5e1;display:flex;justify-content:space-between;gap:12px}
  .actions{margin-top:18px;display:flex;flex-wrap:wrap;gap:10px}
  button,a.btn{appearance:none;border:0;border-radius:10px;padding:10px 16px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px}
  .primary{background:#0f766e;color:#fff}
  .primary:hover{background:#0d9488}
  .secondary{background:#334155;color:#f1f5f9}
  .secondary:hover{background:#475569}
  .err{color:#fca5a5}
  .viewer{display:none;width:100%;height:calc(100vh - 76px);border:0;border-radius:10px;background:#fff;margin-top:12px}
  .media-box{display:none;margin-top:14px;width:100%;max-height:72vh;border-radius:10px;background:#000}
  body.preview-mode{justify-content:flex-start;padding:10px}
  body.preview-mode .card{max-width:1100px;padding:14px 16px}
  .top-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
</style>
</head>
<body>
<div class="card">
  <div class="top-row">
    <div>
      <span class="badge">${escapeHtmlText(meta.ext.replace('.', '').toUpperCase() || 'FILE')} · ${sizeMb} MB</span>
      <h1 id="fname">${safeTitle}</h1>
      <p class="meta" id="fmeta">বড় ফাইল হওয়ায় অংশে অংশে প্রস্তুত করা হচ্ছে...</p>
    </div>
    <div class="actions" id="topActions" style="margin-top:0;display:none">
      <a class="btn primary" id="dlBtnTop" download="${escapeHtmlText(meta.originalName || meta.safeName)}">ডাউনলোড করো</a>
    </div>
  </div>
  <div id="progressWrap">
    <div class="bar-bg"><div class="bar" id="bar"></div></div>
    <div class="status"><span id="statusText">ফাইল লোড শুরু হচ্ছে...</span><span id="pct">0%</span></div>
  </div>
  <div class="actions" id="mainActions" style="display:none">
    <a class="btn primary" id="dlBtn" download="${escapeHtmlText(meta.originalName || meta.safeName)}">ফোন/পিসিতে ডাউনলোড করো</a>
    <button class="secondary" id="openBtn" type="button" style="display:none">নতুন ট্যাবে খোলো</button>
    <button class="secondary" id="retryBtn" type="button" style="display:none">আবার চেষ্টা করো</button>
  </div>
  <iframe id="pdfFrame" class="viewer" title="${safeTitle}"></iframe>
  <img id="imgView" class="media-box" style="object-fit:contain" alt="${safeTitle}" />
  <video id="vidView" class="media-box" controls playsinline></video>
  <audio id="audView" controls style="display:none;width:100%;margin-top:14px"></audio>
</div>
<script>
(function(){
  const cfg = ${safeJsonForScript(config)};
  const bar = document.getElementById('bar');
  const pctEl = document.getElementById('pct');
  const statusEl = document.getElementById('statusText');
  const fmeta = document.getElementById('fmeta');
  const mainActions = document.getElementById('mainActions');
  const topActions = document.getElementById('topActions');
  const dlBtn = document.getElementById('dlBtn');
  const dlBtnTop = document.getElementById('dlBtnTop');
  const openBtn = document.getElementById('openBtn');
  const retryBtn = document.getElementById('retryBtn');
  const progressWrap = document.getElementById('progressWrap');
  let blobUrl = '';

  function setProgress(doneBytes, text){
    const ratio = cfg.size > 0 ? Math.min(100, Math.round((doneBytes / cfg.size) * 100)) : 0;
    bar.style.width = ratio + '%';
    pctEl.textContent = ratio + '%';
    if (text) statusEl.textContent = text;
  }

  async function fetchChunk(i){
    const url = '/api/files/' + encodeURIComponent(cfg.id) + '/part/' + i;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.arrayBuffer();
      } catch (e) {
        if (attempt === 2) throw e;
        await new Promise(r => setTimeout(r, 450 * (attempt + 1)));
      }
    }
  }

  async function run(){
    retryBtn.style.display = 'none';
    statusEl.classList.remove('err');
    mainActions.style.display = 'none';
    setProgress(0, 'অংশগুলো ডাউনলোড হচ্ছে...');
    try {
      const total = cfg.totalChunks;
      const parts = new Array(total);
      let loadedBytes = 0;
      let nextIdx = 0;
      const workers = Math.min(3, total);
      await Promise.all(Array.from({length: workers}, async () => {
        while (nextIdx < total) {
          const i = nextIdx++;
          const buf = await fetchChunk(i);
          parts[i] = buf;
          loadedBytes += buf.byteLength;
          setProgress(loadedBytes, 'লোড হচ্ছে (' + (Math.min(cfg.totalChunks, parts.filter(Boolean).length)) + '/' + total + ')...');
        }
      }));
      setProgress(cfg.size, 'ফাইল একসাথে জোড়া লাগানো হচ্ছে...');
      const blob = new Blob(parts, { type: cfg.mimeType });
      blobUrl = URL.createObjectURL(blob);
      dlBtn.href = blobUrl;
      dlBtn.download = cfg.name;
      dlBtnTop.href = blobUrl;
      dlBtnTop.download = cfg.name;

      setProgress(cfg.size, 'সম্পন্ন হয়েছে ✓');
      mainActions.style.display = 'flex';
      fmeta.textContent = 'ফাইল সম্পূর্ণ প্রস্তুত!';

      if (cfg.forceDownload) {
        dlBtn.click();
        statusEl.textContent = 'ডাউনলোড শুরু হয়েছে ✓ (শুরু না হলে নিচের বাটনে ট্যাপ করো)';
        return;
      }

      if (cfg.inlineSafe) {
        progressWrap.style.display = 'none';
        if (cfg.ext === '.pdf') {
          document.body.classList.add('preview-mode');
          mainActions.style.display = 'none';
          topActions.style.display = 'flex';
          const frame = document.getElementById('pdfFrame');
          frame.src = blobUrl;
          frame.style.display = 'block';
        } else if (cfg.mimeType.startsWith('image/')) {
          document.body.classList.add('preview-mode');
          mainActions.style.display = 'none';
          topActions.style.display = 'flex';
          const img = document.getElementById('imgView');
          img.src = blobUrl;
          img.style.display = 'block';
        } else if (cfg.mimeType.startsWith('video/')) {
          document.body.classList.add('preview-mode');
          mainActions.style.display = 'none';
          topActions.style.display = 'flex';
          const vid = document.getElementById('vidView');
          vid.src = blobUrl;
          vid.style.display = 'block';
        } else if (cfg.mimeType.startsWith('audio/')) {
          const aud = document.getElementById('audView');
          aud.src = blobUrl;
          aud.style.display = 'block';
        } else {
          openBtn.style.display = 'inline-flex';
          openBtn.onclick = () => { location.href = blobUrl; };
        }
      }
    } catch (e) {
      statusEl.textContent = 'ফাইল লোড করতে সমস্যা হয়েছে। ইন্টারনেট চেক করে আবার চেষ্টা করো।';
      statusEl.classList.add('err');
      mainActions.style.display = 'flex';
      retryBtn.style.display = 'inline-flex';
      retryBtn.onclick = run;
    }
  }
  run();
})();
</script>
</body>
</html>`;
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
      return jsonResponse({ error: 'ফাইলের সাইজ সর্বোচ্চ ১০০ MB হতে পারবে।' }, 413);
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
      chunkSize: DEFAULT_CHUNK_BYTES,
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

    // Verify all chunks exist in parallel batches (fast even for 40+ chunks, without buffering file in RAM)
    let totalActual = 0;
    const batchSize = 8;
    for (let start = 0; start < session.totalChunks; start += batchSize) {
      const end = Math.min(session.totalChunks, start + batchSize);
      const checks = await Promise.all(
        Array.from({ length: end - start }, (_, offset) => {
          const i = start + offset;
          return store.getMetadata(`${id}.part.${i}`).then((partMeta) => ({ i, partMeta }));
        })
      );
      for (const { i, partMeta } of checks) {
        if (!partMeta) {
          return jsonResponse({ error: `ফাইলের অংশ ${i + 1} পাওয়া যায়নি। আবার আপলোড করো।` }, 400);
        }
        const partLen = Number((partMeta.metadata as { size?: number } | undefined)?.size || 0);
        totalActual += partLen;
        if (totalActual > MAX_TOTAL_BYTES) {
          return jsonResponse({ error: 'ফাইলের সাইজ সর্বোচ্চ ১০০ MB হতে পারবে।' }, 413);
        }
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
      chunkSize: session.chunkSize || DEFAULT_CHUNK_BYTES,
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

  // --- 5) File metadata JSON: GET /api/files/:id/info ---
  if (method === 'GET') {
    const parts = subPath.split('/');
    const id = parts[0] || '';
    if (parts[1] === 'info' && UUID_RX.test(id)) {
      const meta = (await store.get(`${id}.meta`, { type: 'json' })) as FileMeta | null;
      if (!meta || !MIME_BY_EXT[meta.ext] || BLOCKED_EXTENSIONS.has(meta.ext)) {
        return jsonResponse({ error: 'ফাইল পাওয়া যায়নি।' }, 404);
      }
      return new Response(
        JSON.stringify({
          id: meta.id,
          originalName: meta.originalName,
          safeName: meta.safeName,
          ext: meta.ext,
          mimeType: meta.mimeType || MIME_BY_EXT[meta.ext] || 'application/octet-stream',
          size: meta.size,
          totalChunks: meta.totalChunks || 0,
          chunkSize: meta.chunkSize || DEFAULT_CHUNK_BYTES,
          streamable: meta.size <= MAX_STREAM_BYTES,
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }

    // --- 6) Single chunk download: GET /api/files/:id/part/:index ---
    if (parts[1] === 'part' && parts[2] !== undefined && UUID_RX.test(id)) {
      const index = Number(parts[2]);
      if (!Number.isInteger(index) || index < 0 || index >= MAX_CHUNKS) {
        return new Response('Invalid chunk index', { status: 400 });
      }
      const meta = (await store.get(`${id}.meta`, { type: 'json' })) as FileMeta | null;
      if (!meta || !MIME_BY_EXT[meta.ext] || BLOCKED_EXTENSIONS.has(meta.ext)) {
        return new Response('File not found', { status: 404 });
      }
      if (!meta.totalChunks || index >= meta.totalChunks) {
        return new Response('Chunk not found', { status: 404 });
      }
      const chunkStream = await store.get(`${id}.part.${index}`, { type: 'stream' });
      if (!chunkStream) {
        return new Response('Chunk not found', { status: 404 });
      }
      return new Response(chunkStream, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
  }

  // --- 7) Stream / download file: GET or HEAD /api/files/:id/:safeName ---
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

    // Files larger than Netlify's 20 MB streaming ceiling use our built-in chunked browser assembler
    if (meta.size > MAX_STREAM_BYTES && meta.totalChunks > 0) {
      if (method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }
      const html = buildLargeFileAssemblerHtml(meta, forceDownload);
      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy':
            "default-src 'self' blob:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; frame-src blob:; object-src blob:; connect-src 'self'",
        },
      });
    }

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

    // Multi-chunk file (<= 18 MB): stream chunks sequentially to keep memory tiny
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
