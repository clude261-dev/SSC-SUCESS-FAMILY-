import { FIELD_LIMITS } from '../types';
import { isSafeHttpUrl, uploadStudyAsset } from './storage';

const RASTER_DATA_URL_RX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isSafePhotoUrl(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (isSafeHttpUrl(trimmed)) return true;
  if (trimmed.length <= FIELD_LIMITS.COVER_DATA_URL_MAX && RASTER_DATA_URL_RX.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Resize and compress a user-selected image on canvas to a crisp small JPEG data URL.
 * Works identically on Netlify static hosting without requiring Firebase Storage or /api/uploads.
 */
export function compressImageToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
  maxBytes: number,
  cropSquare = false
): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth || img.width;
        let sh = img.naturalHeight || img.height;

        if (!sw || !sh) {
          reject(new Error('ছবিটি পড়া যায়নি। অন্য একটি ছবি নির্বাচন করো।'));
          return;
        }

        if (cropSquare) {
          const side = Math.min(sw, sh);
          sx = Math.floor((sw - side) / 2);
          sy = Math.floor((sh - side) / 2);
          sw = side;
          sh = side;
        }

        let targetW = sw;
        let targetH = sh;
        const ratio = Math.min(maxWidth / targetW, maxHeight / targetH, 1);
        targetW = Math.max(1, Math.round(targetW * ratio));
        targetH = Math.max(1, Math.round(targetH * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ছবি প্রসেস করা যায়নি।'));
          return;
        }

        // Fill clean white background for transparent PNGs converted to JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

        // Step down quality until data URL fits strictly inside maxBytes
        const qualities = [0.82, 0.72, 0.62, 0.5, 0.38];
        for (const q of qualities) {
          const dataUrl = canvas.toDataURL('image/jpeg', q);
          if (dataUrl.length <= maxBytes) {
            resolve(dataUrl);
            return;
          }
        }

        // Final smaller resize pass if photo is unusually detailed
        const smallCanvas = document.createElement('canvas');
        smallCanvas.width = Math.max(64, Math.round(targetW * 0.7));
        smallCanvas.height = Math.max(64, Math.round(targetH * 0.7));
        const sCtx = smallCanvas.getContext('2d');
        if (!sCtx) {
          reject(new Error('ছবিটি অনেক বড়—অনুগ্রহ করে ছোট একটি ছবি দাও।'));
          return;
        }
        sCtx.fillStyle = '#ffffff';
        sCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
        sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
        const fallback = smallCanvas.toDataURL('image/jpeg', 0.55);
        if (fallback.length <= maxBytes) {
          resolve(fallback);
        } else {
          reject(new Error('ছবিটি অনেক বড়—অনুগ্রহ করে ছোট একটি ছবি নির্বাচন করো।'));
        }
      } catch {
        reject(new Error('ছবি প্রসেস করতে সমস্যা হয়েছে।'));
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('সঠিক ছবি ফাইল (JPG/PNG/WebP) নির্বাচন করো।'));
    };

    img.src = objectUrl;
  });
}

/**
 * Uploads a profile avatar or cover photo cleanly across ALL hosting environments.
 * Uses Firebase Storage when available, and seamlessly falls back to a tiny compressed JPEG data URL
 * so profile photo changes ALWAYS work on Netlify without a custom upload server.
 */
export async function uploadProfileImage(
  file: File,
  kind: 'avatar' | 'cover'
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('অনুগ্রহ করে একটি ছবি (JPG, PNG বা WebP) নির্বাচন করো।');
  }

  // First try Firebase Storage / server API when uploading non-GIF images with standard sizes
  try {
    const asset = await uploadStudyAsset(file, 'photos');
    if (
      (asset.source === 'netlify' || asset.source === 'cloudinary' || asset.source === 'firebase') &&
      asset.url.length <= (kind === 'avatar' ? FIELD_LIMITS.PHOTO_DATA_URL_MAX : FIELD_LIMITS.COVER_DATA_URL_MAX)
    ) {
      return asset.url;
    }
  } catch {
    // Fall back to Netlify-safe compressed data URL below
  }

  if (kind === 'avatar') {
    return compressImageToDataUrl(file, 220, 220, FIELD_LIMITS.PHOTO_DATA_URL_MAX, true);
  }
  return compressImageToDataUrl(file, 800, 280, FIELD_LIMITS.COVER_DATA_URL_MAX, false);
}
