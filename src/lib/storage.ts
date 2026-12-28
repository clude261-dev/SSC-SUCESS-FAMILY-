import { auth } from './firebase';

export type UploadFolder = 'pdfs' | 'photos' | 'videos' | 'audio' | 'files';

export interface UploadedAsset {
  url: string;
  name: string;
  size: number;
  mimeType: string;
  source: 'netlify' | 'cloudinary' | 'firebase' | 'server';
}

const CLOUDINARY_CLOUD_NAME = String(import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_UPLOAD_PRESET = String(import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

export function isCloudinaryConfigured(): boolean {
  return Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET);
}

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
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
  'text/plain': '.txt',
  'text/csv': '.csv',
  'text/markdown': '.md',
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

const BLOCKED_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.svg', '.xml', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.php', '.py', '.sh', '.exe', '.msi', '.bat', '.cmd', '.vbs', '.ps1', '.jar', '.apk', '.dll',
]);

function buildSafeStorageFileName(file: File): string {
  const rawName = (file.name || 'file').trim();
  const lastDot = rawName.lastIndexOf('.');
  let ext = lastDot > 0 ? rawName.slice(lastDot).toLowerCase().replace(/[^.a-z0-9]/g, '') : '';
  const baseRaw = lastDot > 0 ? rawName.slice(0, lastDot) : rawName;
  const safeBase = baseRaw.replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || 'study_file';
  if (!ext || ext === '.') {
    ext = MIME_TO_EXT[(file.type || '').toLowerCase()] || '';
  }
  return `${safeBase}${ext}`;
}

function getMaxBytesForFolder(folder: UploadFolder): { max: number; labelBn: string } {
  const usingCloudinary = isCloudinaryConfigured();
  switch (folder) {
    case 'photos':
      return { max: usingCloudinary ? 10 * 1024 * 1024 : 15 * 1024 * 1024, labelBn: usingCloudinary ? '১০ MB' : '১৫ MB' };
    case 'videos':
      return { max: usingCloudinary ? 35 * 1024 * 1024 : 100 * 1024 * 1024, labelBn: usingCloudinary ? '৩৫ MB' : '১০০ MB' };
    case 'audio':
      return { max: usingCloudinary ? 15 * 1024 * 1024 : 100 * 1024 * 1024, labelBn: usingCloudinary ? '১৫ MB' : '১০০ MB' };
    case 'pdfs':
      return { max: usingCloudinary ? 10 * 1024 * 1024 : 100 * 1024 * 1024, labelBn: usingCloudinary ? '১০ MB' : '১০০ MB' };
    default:
      return { max: usingCloudinary ? 10 * 1024 * 1024 : 100 * 1024 * 1024, labelBn: usingCloudinary ? '১০ MB' : '১০০ MB' };
  }
}

export function detectFileKind(file: File): 'image' | 'video' | 'audio' | 'file' {
  const mime = (file.type || '').toLowerCase();
  const name = file.name.toLowerCase();
  if (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp|avif|heic|heif)$/.test(name)) {
    return 'image';
  }
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|3gp|mkv|avi|ogv)$/.test(name)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac|opus|weba)$/.test(name)) {
    return 'audio';
  }
  return 'file';
}

function decodeStoragePath(raw: string): string {
  const withoutQuery = raw.split('?')[0];
  try {
    return decodeURIComponent(withoutQuery);
  } catch {
    return withoutQuery;
  }
}

function uploadViaCloudinary(
  file: File,
  folder: UploadFolder,
  contentType: string,
  onProgress?: (pct: number) => void
): Promise<UploadedAsset> {
  const resourceType =
    folder === 'photos'
      ? 'image'
      : folder === 'videos' || folder === 'audio'
      ? 'video'
      : 'raw';
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/${resourceType}/upload`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  formData.append('folder', `ssc_study_assets/${folder}`);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}') as {
          secure_url?: string;
          original_filename?: string;
          bytes?: number;
          error?: { message?: string };
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
          if (onProgress) onProgress(100);
          resolve({
            url: data.secure_url,
            name: (file.name || data.original_filename || 'file').slice(0, 120),
            size: Number(data.bytes || file.size),
            mimeType: contentType,
            source: 'cloudinary',
          });
          return;
        }
        const rawErr = (data?.error?.message || '').toLowerCase();
        if (rawErr.includes('preset')) {
          reject(
            new Error(
              'Cloudinary Upload Preset সঠিক নয় বা Unsigned করা হয়নি। Settings → Upload → Preset-টি Unsigned করো।'
            )
          );
          return;
        }
        if (rawErr.includes('file size')) {
          reject(new Error('ফাইলটি Cloudinary ফ্রি লিমিটের চেয়ে বড়। ছোট ফাইল দাও অথবা Google Drive লিংক ব্যবহার করো।'));
          return;
        }
        reject(new Error(data?.error?.message || 'Cloudinary-তে ফাইল আপলোড করা যায়নি।'));
      } catch {
        reject(new Error('ফাইল আপলোড করতে সমস্যা হয়েছে। আবার চেষ্টা করো।'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('ইন্টারনেট সংযোগে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করো।'));
    };

    xhr.send(formData);
  });
}

const SINGLE_UPLOAD_THRESHOLD = 3 * 1024 * 1024; // 3 MB single request
const CHUNK_BYTES = 2.5 * 1024 * 1024; // 2.5 MB per chunk (well inside Netlify's 4.5 MB limit)

function normalizeAbsoluteAssetUrl(rawUrl: string): string {
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  if (rawUrl.startsWith('/') && typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${rawUrl}`;
  }
  return rawUrl;
}

function sendBinaryXhr(
  endpoint: string,
  body: Blob | File,
  headers: Record<string, string>,
  onProgress?: (loaded: number, total: number) => void
): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(ev.loaded, ev.total);
      }
    };
    xhr.onload = () => {
      resolve({ status: xhr.status, responseText: xhr.responseText || '' });
    };
    xhr.onerror = () => {
      reject(new Error('ইন্টারনেট সংযোগে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করো।'));
    };
    xhr.send(body);
  });
}

async function uploadViaBuiltinStorage(
  file: File,
  safeName: string,
  contentType: string,
  onProgress?: (pct: number) => void
): Promise<UploadedAsset> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।');
  }
  const idToken = await user.getIdToken();
  const displayName = (file.name || safeName).slice(0, 120);

  // Fast single-shot upload for files <= 3 MB
  if (file.size <= SINGLE_UPLOAD_THRESHOLD) {
    const res = await sendBinaryXhr(
      '/api/files/upload',
      file,
      {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': contentType,
        'X-File-Name': encodeURIComponent(displayName),
      },
      (loaded, total) => {
        if (onProgress && total > 0) {
          onProgress(Math.min(99, Math.round((loaded / total) * 100)));
        }
      }
    );
    let data: { url?: string; name?: string; size?: number; mimeType?: string; error?: string } = {};
    try {
      data = JSON.parse(res.responseText) as typeof data;
    } catch {
      throw new Error('ফাইল আপলোড সার্ভারটি প্রস্তুত নয়। Netlify-তে সর্বশেষ কোড Deploy হয়েছে কিনা দেখে নাও।');
    }
    if (res.status < 200 || res.status >= 300 || !data.url) {
      throw new Error(data.error || 'ফাইল আপলোড করতে সমস্যা হয়েছে। আবার চেষ্টা করো।');
    }
    if (onProgress) onProgress(100);
    return {
      url: normalizeAbsoluteAssetUrl(data.url),
      name: data.name || displayName,
      size: Number(data.size || file.size),
      mimeType: data.mimeType || contentType,
      source: 'netlify',
    };
  }

  // Automatic chunked upload for larger files (3 MB – 100 MB)
  const totalChunks = Math.ceil(file.size / CHUNK_BYTES);
  const initResp = await fetch('/api/files/init', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: displayName,
      size: file.size,
      mimeType: contentType,
      totalChunks,
    }),
  });
  let initData: { id?: string; error?: string } = {};
  try {
    initData = (await initResp.json()) as typeof initData;
  } catch {
    throw new Error('ফাইল আপলোড সার্ভারটি প্রস্তুত নয়। Netlify-তে সর্বশেষ কোড Deploy হয়েছে কিনা দেখে নাও।');
  }
  if (!initResp.ok || !initData.id) {
    throw new Error(initData.error || 'ফাইল আপলোড শুরু করা যায়নি।');
  }

  const uploadId = initData.id;
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_BYTES;
    const end = Math.min(file.size, start + CHUNK_BYTES);
    const slice = file.slice(start, end);
    let lastChunkError = '';
    let chunkOk = false;

    for (let attempt = 0; attempt < 3 && !chunkOk; attempt++) {
      try {
        const chunkRes = await sendBinaryXhr(
          `/api/files/chunk?id=${encodeURIComponent(uploadId)}&index=${i}`,
          slice,
          {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/octet-stream',
          },
          (loaded) => {
            if (onProgress) {
              onProgress(Math.min(96, Math.round(((start + loaded) / file.size) * 100)));
            }
          }
        );
        let chunkData: { ok?: boolean; error?: string } = {};
        try {
          chunkData = JSON.parse(chunkRes.responseText) as typeof chunkData;
        } catch {
          lastChunkError = 'ফাইলের একটি অংশ আপলোড হতে সমস্যা হয়েছে। আবার চেষ্টা করো।';
          continue;
        }
        if (chunkRes.status >= 200 && chunkRes.status < 300 && chunkData.ok) {
          chunkOk = true;
          break;
        }
        lastChunkError = chunkData.error || 'ফাইলের একটি অংশ আপলোড করা যায়নি।';
        if (chunkRes.status === 400 || chunkRes.status === 401 || chunkRes.status === 403 || chunkRes.status === 413) {
          break;
        }
      } catch (err) {
        lastChunkError = err instanceof Error ? err.message : 'ইন্টারনেট সংযোগে সমস্যা হয়েছে।';
      }
      if (!chunkOk && attempt < 2) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }

    if (!chunkOk) {
      throw new Error(lastChunkError || 'ফাইলের একটি অংশ আপলোড করা যায়নি।');
    }
  }

  const finResp = await fetch('/api/files/finalize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: uploadId }),
  });
  let finData: { url?: string; name?: string; size?: number; mimeType?: string; error?: string } = {};
  try {
    finData = (await finResp.json()) as typeof finData;
  } catch {
    throw new Error('ফাইল সম্পূর্ণ করতে সমস্যা হয়েছে। আবার চেষ্টা করো।');
  }
  if (!finResp.ok || !finData.url) {
    throw new Error(finData.error || 'ফাইল সম্পূর্ণ করতে সমস্যা হয়েছে।');
  }
  if (onProgress) onProgress(100);
  return {
    url: normalizeAbsoluteAssetUrl(finData.url),
    name: finData.name || displayName,
    size: Number(finData.size || file.size),
    mimeType: finData.mimeType || contentType,
    source: 'netlify',
  };
}

export async function uploadStudyAsset(
  file: File,
  folder: UploadFolder,
  onProgress?: (pct: number) => void
): Promise<UploadedAsset> {
  if (!auth.currentUser) {
    throw new Error('ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।');
  }
  const { max, labelBn } = getMaxBytesForFolder(folder);
  if (file.size > max) {
    throw new Error(`ফাইলের সাইজ সর্বোচ্চ ${labelBn} হতে পারবে।`);
  }
  if (file.size === 0) {
    throw new Error('খালি ফাইল আপলোড করা যাবে না।');
  }

  const lowerName = (file.name || '').toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const rawExt = dotIdx > 0 ? lowerName.slice(dotIdx) : '';
  if (rawExt && BLOCKED_EXTENSIONS.has(rawExt)) {
    throw new Error('নিরাপত্তার কারণে এই ধরনের স্ক্রিপ্ট বা অ্যাপ ফাইল আপলোড করা যাবে না।');
  }

  const safeName = buildSafeStorageFileName(file);
  const contentType =
    file.type ||
    (safeName.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');

  // 1) Optional Cloudinary direct upload if explicitly configured via env vars
  if (isCloudinaryConfigured()) {
    return uploadViaCloudinary(file, folder, contentType, onProgress);
  }

  // 2) Zero-setup built-in storage (Netlify Blobs in production, Express disk locally)
  return uploadViaBuiltinStorage(file, safeName, contentType, onProgress);
}

export function isLocalServerUploadUrl(raw?: string): boolean {
  if (!raw) return false;
  return raw.trim().startsWith('/api/uploads/');
}

export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (/[\u0000-\u001F\s]/.test(trimmed)) return false;
  // Allow legacy server upload paths so existing records still render a helpful replacement notice
  if (/^\/api\/uploads\/[a-zA-Z0-9_\-]+\.[a-zA-Z0-9]+$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isDirectVideoUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  const decoded = decodeStoragePath(trimmed);
  return (
    /\.(mp4|webm|mov|m4v|3gp|mkv|avi|ogv)$/i.test(decoded) ||
    (trimmed.includes('firebasestorage.googleapis.com') && /\/videos\//i.test(decoded))
  );
}

export function isAudioUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  const decoded = decodeStoragePath(trimmed);
  return (
    /\.(mp3|m4a|wav|ogg|aac|flac|opus|weba)$/i.test(decoded) ||
    (trimmed.includes('firebasestorage.googleapis.com') && /\/audio\//i.test(decoded))
  );
}

export function isImageUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  const decoded = decodeStoragePath(trimmed);
  return (
    /\.(jpg|jpeg|png|webp|gif|bmp|avif|heic|heif)$/i.test(decoded) ||
    (trimmed.includes('firebasestorage.googleapis.com') && /\/photos\//i.test(decoded))
  );
}

export function isPdfUrl(raw?: string, fileName?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const decoded = decodeStoragePath(raw.trim());
  if (/\.pdf$/i.test(decoded)) return true;
  if (fileName && /\.pdf$/i.test(fileName.trim())) return true;
  return false;
}

export function getGoogleDriveFileId(raw?: string): string | null {
  if (!raw || !isSafeHttpUrl(raw)) return null;
  const trimmed = raw.trim();
  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/open\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/uc\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/,
  ];
  for (const rx of patterns) {
    const match = trimmed.match(rx);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function isGoogleDriveUrl(raw?: string): boolean {
  return Boolean(getGoogleDriveFileId(raw));
}

export function getFileExtLabel(url?: string, fileName?: string): string {
  const source = decodeStoragePath(fileName || url || '');
  const parts = source.split('.');
  if (parts.length < 2) return 'FILE';
  const ext = parts[parts.length - 1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return ext || 'FILE';
}

export function toDrivePreviewUrl(raw?: string): string | null {
  if (!raw || !isSafeHttpUrl(raw)) return null;
  const fileId = getGoogleDriveFileId(raw);
  if (fileId) {
    return `https://drive.google.com/file/d/${fileId}/preview`;
  }
  const decoded = decodeStoragePath(raw.trim());
  if (/\.pdf$/i.test(decoded)) {
    return raw.trim();
  }
  return null;
}

export function toDriveViewUrl(raw?: string): string | null {
  const fileId = getGoogleDriveFileId(raw);
  if (!fileId) return null;
  return `https://drive.google.com/file/d/${fileId}/view`;
}

export function toDriveDownloadUrl(raw?: string): string | null {
  const fileId = getGoogleDriveFileId(raw);
  if (!fileId) return null;
  return `https://drive.google.com/uc?export=download&id=${fileId}`;
}

const BUILTIN_FILE_UUID_RX = /\/api\/files\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:[/?#]|$)/i;

export function extractBuiltinFileId(raw?: string): string | null {
  if (!raw) return null;
  const m = raw.trim().match(BUILTIN_FILE_UUID_RX);
  return m?.[1] || null;
}

export function isBuiltinFileUrl(raw?: string): boolean {
  return Boolean(extractBuiltinFileId(raw));
}

export function getDownloadAttr(raw?: string, fileName?: string): string | true | undefined {
  if (!raw) return undefined;
  // Drive & built-in /api/files/ links handle download headers (or >18 MB chunked downloader page) server-side
  if (isGoogleDriveUrl(raw) || isBuiltinFileUrl(raw)) return undefined;
  return fileName || true;
}

export async function fetchBuiltinFileBytes(
  rawUrl: string,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<Uint8Array | null> {
  const id = extractBuiltinFileId(rawUrl);
  if (!id) return null;

  let baseOrigin = '';
  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
    if (typeof window !== 'undefined' && parsed.origin !== window.location.origin) {
      baseOrigin = parsed.origin;
    }
  } catch {
    baseOrigin = '';
  }

  const infoResp = await fetch(`${baseOrigin}/api/files/${id}/info`, { signal });
  if (!infoResp.ok) return null;
  const info = (await infoResp.json()) as {
    size?: number;
    totalChunks?: number;
    streamable?: boolean;
  };
  const totalSize = Number(info.size || 0);
  const totalChunks = Number(info.totalChunks || 0);

  if (info.streamable !== false || totalChunks <= 0) {
    const resp = await fetch(rawUrl, { signal });
    if (!resp.ok) return null;
    const buf = await resp.arrayBuffer();
    if (onProgress) onProgress(100);
    return new Uint8Array(buf);
  }

  // Parallel chunk fetch (3 at a time) for files > 18 MB (bypasses Netlify's 20 MB response limit)
  const parts: Uint8Array[] = new Array(totalChunks);
  let loadedBytes = 0;
  let nextIdx = 0;
  const workers = Math.min(3, totalChunks);

  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (nextIdx < totalChunks) {
        const i = nextIdx++;
        let chunkBuf: ArrayBuffer | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const cResp = await fetch(`${baseOrigin}/api/files/${id}/part/${i}`, { signal });
            if (!cResp.ok) throw new Error(`HTTP ${cResp.status}`);
            chunkBuf = await cResp.arrayBuffer();
            break;
          } catch (err) {
            if (signal?.aborted) throw err;
            if (attempt === 2) throw err;
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          }
        }
        if (!chunkBuf) throw new Error(`Missing chunk ${i}`);
        parts[i] = new Uint8Array(chunkBuf);
        loadedBytes += chunkBuf.byteLength;
        if (onProgress && totalSize > 0) {
          onProgress(Math.min(99, Math.round((loadedBytes / totalSize) * 100)));
        }
      }
    })
  );

  const exactSize = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const combined = new Uint8Array(exactSize);
  let offset = 0;
  for (const p of parts) {
    combined.set(p, offset);
    offset += p.byteLength;
  }
  if (onProgress) onProgress(100);
  return combined;
}

export function toDownloadUrl(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const driveDl = toDriveDownloadUrl(trimmed);
  if (driveDl) return driveDl;
  if (trimmed.includes('/api/files/')) {
    return `${trimmed}${trimmed.includes('?') ? '&' : '?'}download=1`;
  }
  return trimmed;
}

export function isRemotePdfUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) && /\.pdf$/i.test(decodeStoragePath(trimmed));
}

export function toPdfViewerUrl(raw?: string): string | null {
  if (!raw || !isSafeHttpUrl(raw)) return null;
  const fileId = getGoogleDriveFileId(raw);
  if (fileId) {
    return `https://drive.google.com/file/d/${fileId}/preview`;
  }
  const trimmed = raw.trim();
  const decoded = decodeStoragePath(trimmed);
  // Built-in /api/files/ PDFs use native streaming (<=18 MB) or our chunked assembler viewer (>18 MB)
  if (isBuiltinFileUrl(trimmed) && /\.pdf$/i.test(decoded)) {
    return trimmed;
  }
  // Use Google Docs PDF Viewer for public HTTPS PDFs (including Firebase Storage URLs) as reliable fallback
  if (/^https?:\/\//i.test(trimmed) && /\.pdf$/i.test(decoded)) {
    return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(trimmed)}`;
  }
  if (/^\/api\/uploads\/[a-zA-Z0-9_\-]+\.pdf$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function toYouTubeEmbedUrl(raw?: string): string | null {
  if (!raw || !isSafeHttpUrl(raw)) return null;
  const trimmed = raw.trim();
  const patterns = [
    /youtube\.com\/watch\?v=([a-zA-Z0-9_-]{6,})/,
    /youtu\.be\/([a-zA-Z0-9_-]{6,})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{6,})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{6,})/,
  ];
  for (const rx of patterns) {
    const match = trimmed.match(rx);
    if (match?.[1]) {
      return `https://www.youtube.com/embed/${match[1]}`;
    }
  }
  return null;
}

export function formatFileSizeBn(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
