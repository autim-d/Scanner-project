export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export function isAllowedImageMime(mime: string): mime is AllowedImageMime {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

/**
 * Verify that the leading magic bytes match the declared MIME type:
 * - image/jpeg: FF D8 FF
 * - image/png: 89 50 4E 47 0D 0A 1A 0A
 * - image/webp: "RIFF" .... "WEBP"
 */
export function verifyImageMagicBytes(mime: AllowedImageMime, bytes: Uint8Array): boolean {
  if (mime === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (mime === 'image/png') {
    const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length < pngSig.length) {
      return false;
    }
    return pngSig.every((b, idx) => bytes[idx] === b);
  }

  // image/webp: RIFF (0..3) + size (4..7) + WEBP (8..11)
  if (bytes.length < 12) {
    return false;
  }
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}
