import { getDownloadURL, getStorage, ref, uploadBytesResumable } from 'firebase/storage';
import { initializeApp, getApps } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';

export type UploadFolder = 'pdfs' | 'photos' | 'videos' | 'audio' | 'files';

export interface UploadedAsset {
  url: string;
  name: string;
  size: number;
  mimeType: string;
  source: 'firebase' | 'server';
}

function getStorageInstance() {
  const app = getApps()[0] || initializeApp(firebaseConfig);
  return getStorage(app);
}

async function uploadViaServerApi(
  file: File,
  onProgress?: (pct: number) => void
): Promise<UploadedAsset> {
  const idToken = await auth.currentUser?.getIdToken().catch(() => '');
  if (!idToken) {
    throw new Error('ফাইল আপলোড করতে আগে গুগল দিয়ে লগইন করো।');
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads', true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      const contentType = (xhr.getResponseHeader('Content-Type') || '').toLowerCase();
      const isJson = contentType.includes('application/json');

      if (xhr.status >= 200 && xhr.status < 300 && isJson) {
        try {
          const data = JSON.parse(xhr.responseText);
          if (data?.url) {
            if (onProgress) onProgress(100);
            resolve({
              url: String(data.url),
              name: String(data.name || file.name).slice(0, 120),
              size: Number(data.size || file.size),
              mimeType: String(data.mimeType || file.type || 'application/octet-stream'),
              source: 'server',
            });
            return;
          }
        } catch {
          // fall through
        }
      }

      if (!isJson || xhr.status === 404 || xhr.status === 405) {
        reject(
          new Error(
            'এই হোস্টিংয়ে সরাসরি ফাইল আপলোড সার্ভার চালু নেই—অনুগ্রহ করে PDF-টি Google Drive-এ আপলোড করে লিংক দাও অথবা Firebase Storage চালু করো।'
          )
        );
        return;
      }

      try {
        const errData = JSON.parse(xhr.responseText);
        reject(new Error(errData?.error || 'ফাইল আপলোড করা যায়নি। আবার চেষ্টা করো।'));
      } catch {
        reject(new Error('ফাইল আপলোড করতে সমস্যা হয়েছে।'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('ইন্টারনেট সংযোগে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করো।'));
    };

    xhr.send(file);
  });
}

function getMaxBytesForFolder(folder: UploadFolder): { max: number; labelBn: string } {
  switch (folder) {
    case 'photos':
      return { max: 10 * 1024 * 1024, labelBn: '১০ MB' };
    case 'videos':
      return { max: 35 * 1024 * 1024, labelBn: '৩৫ MB' };
    case 'audio':
      return { max: 20 * 1024 * 1024, labelBn: '২০ MB' };
    case 'pdfs':
      return { max: 25 * 1024 * 1024, labelBn: '২৫ MB' };
    default:
      return { max: 35 * 1024 * 1024, labelBn: '৩৫ MB' };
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

  // First try Firebase Storage with a short timeout guard; seamlessly fall back to authenticated /api/uploads
  const safeName = file.name.replace(/[^a-zA-Z0-9._\-]/g, '_').slice(0, 80);
  const path = `study_assets/${folder}/${Date.now()}_${safeName}`;
  try {
    const storage = getStorageInstance();
    const storageRef = ref(storage, path);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || undefined,
    });

    const url = await new Promise<string>((resolve, reject) => {
      const stallTimer = window.setTimeout(() => {
        try {
          task.cancel();
        } catch {
          // ignore
        }
        reject(new Error('firebase_storage_timeout'));
      }, 15000);

      task.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.bytesTransferred > 0) {
            window.clearTimeout(stallTimer);
          }
          if (onProgress && snapshot.totalBytes > 0) {
            onProgress(Math.min(99, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)));
          }
        },
        (err) => {
          window.clearTimeout(stallTimer);
          reject(err);
        },
        async () => {
          window.clearTimeout(stallTimer);
          try {
            const downloadUrl = await getDownloadURL(task.snapshot.ref);
            resolve(downloadUrl);
          } catch (e) {
            reject(e);
          }
        }
      );
    });

    if (onProgress) onProgress(100);
    return {
      url,
      name: file.name.slice(0, 120),
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      source: 'firebase',
    };
  } catch {
    return uploadViaServerApi(file, onProgress);
  }
}

export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (/[\u0000-\u001F\s]/.test(trimmed)) return false;
  // Allow our verified server upload path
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
  return (
    /\.(mp4|webm|mov|m4v|3gp|mkv|avi|ogv)(\?.*)?$/i.test(trimmed) ||
    (trimmed.includes('firebasestorage.googleapis.com') && /\/videos\//i.test(trimmed))
  );
}

export function isAudioUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  return (
    /\.(mp3|m4a|wav|ogg|aac|flac|opus|weba)(\?.*)?$/i.test(trimmed) ||
    (trimmed.includes('firebasestorage.googleapis.com') && /\/audio\//i.test(trimmed))
  );
}

export function isImageUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  return (
    /\.(jpg|jpeg|png|webp|gif|bmp|avif|heic|heif)(\?.*)?$/i.test(trimmed) ||
    (trimmed.includes('firebasestorage.googleapis.com') && /\/photos\//i.test(trimmed))
  );
}

export function isPdfUrl(raw?: string, fileName?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  if (/\.pdf(\?.*)?$/i.test(raw.trim())) return true;
  if (fileName && /\.pdf$/i.test(fileName.trim())) return true;
  return false;
}

export function isGoogleDriveUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  return (
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.test(trimmed) ||
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/.test(trimmed)
  );
}

export function getFileExtLabel(url?: string, fileName?: string): string {
  const source = (fileName || url || '').split('?')[0];
  const parts = source.split('.');
  if (parts.length < 2) return 'FILE';
  const ext = parts[parts.length - 1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return ext || 'FILE';
}

export function toDrivePreviewUrl(raw?: string): string | null {
  if (!raw || !isSafeHttpUrl(raw)) return null;
  const trimmed = raw.trim();
  const driveMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch?.[1]) {
    return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
  }
  const openMatch = trimmed.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (openMatch?.[1]) {
    return `https://drive.google.com/file/d/${openMatch[1]}/preview`;
  }
  if (/\.pdf(\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function isRemotePdfUrl(raw?: string): boolean {
  if (!raw || !isSafeHttpUrl(raw)) return false;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) && /\.pdf(\?.*)?$/i.test(trimmed);
}

export function toPdfViewerUrl(raw?: string): string | null {
  if (!raw || !isSafeHttpUrl(raw)) return null;
  const trimmed = raw.trim();
  const driveMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch?.[1]) {
    return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
  }
  const openMatch = trimmed.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (openMatch?.[1]) {
    return `https://drive.google.com/file/d/${openMatch[1]}/preview`;
  }
  // Use Google Docs PDF Viewer for public HTTPS PDFs so Android/iOS mobile browsers render pages inline reliably
  if (/^https?:\/\//i.test(trimmed) && /\.pdf(\?.*)?$/i.test(trimmed)) {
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
