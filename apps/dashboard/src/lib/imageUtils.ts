import { MAX_DESIGN_ASSET_BYTES } from '@invite/shared';

const MAX_LONG_EDGE = 1600;

export async function downscaleImageForUpload(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_LONG_EDGE / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D context for image downscaling');
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    // If original PNG/WebP is already <= 1.5 MB and didn't need downscaling, keep its format
    if (
      scale === 1 &&
      (file.type === 'image/png' || file.type === 'image/webp') &&
      file.size <= MAX_DESIGN_ASSET_BYTES
    ) {
      return file;
    }

    const toBlob = (quality: number) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode JPEG'))),
          'image/jpeg',
          quality
        );
      });

    for (let quality = 0.92; quality >= 0.4; quality -= 0.08) {
      const blob = await toBlob(Number(quality.toFixed(2)));
      if (blob.size <= MAX_DESIGN_ASSET_BYTES) {
        return blob;
      }
    }

    const fallback = await toBlob(0.35);
    if (fallback.size > MAX_DESIGN_ASSET_BYTES) {
      throw new Error('Image exceeds 1.5 MB even after compression');
    }
    return fallback;
  } finally {
    bitmap.close();
  }
}

const ARABIC_TRANSLIT: Record<string, string> = {
  أ: 'a',
  إ: 'i',
  آ: 'a',
  ا: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'w',
  ي: 'y',
  ى: 'a',
  ئ: 'y',
  ؤ: 'w',
  ء: '',
};

/**
 * Transliterates Arabic and non-ASCII type names into safe ASCII folder/file slugs.
 */
export function slugifyTypeName(name: string, fallback = 'type'): string {
  let out = '';
  for (const ch of name.trim()) {
    if (ch in ARABIC_TRANSLIT) {
      out += ARABIC_TRANSLIT[ch];
    } else if (/[\u064B-\u065F\u0670]/.test(ch)) {
      // Strip Arabic diacritics
      continue;
    } else {
      out += ch;
    }
  }
  const slug = out
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return slug || fallback;
}
