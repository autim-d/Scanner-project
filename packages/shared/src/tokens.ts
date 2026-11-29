const CROCKFORD_BASE32_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MANUAL_CODE_SUFFIX_LENGTH = 4;
const TOKEN_BYTE_LENGTH = 16;
const SCANNER_KEY_BYTE_LENGTH = 32;

const textEncoder = new TextEncoder();

/**
 * Encode bytes to unpadded base64url (RFC 4648 Section 5) using Web APIs only.
 */
function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Generate a 128-bit random invitation token encoded as 22-char base64url.
 * Uses Web Crypto API only (compatible with Cloudflare Workers and browsers).
 */
export function generateToken(): string {
  const bytes = new Uint8Array(TOKEN_BYTE_LENGTH);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/**
 * Generate a 256-bit random scanner API key encoded as 43-char base64url.
 */
export function generateScannerKey(): string {
  const bytes = new Uint8Array(SCANNER_KEY_BYTE_LENGTH);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/**
 * Compute lowercase hexadecimal SHA-256 digest of a UTF-8 string using Web Crypto.
 */
export async function sha256Hex(input: string): Promise<string> {
  const data = textEncoder.encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Generate a fallback manual verification code in "NNNN-XXXX" format,
 * where NNNN is the zero-padded invitation number and XXXX is 4 Crockford base32 chars.
 */
export function generateManualCode(number: number): string {
  if (!Number.isInteger(number) || number < 1) {
    throw new RangeError('Invitation number must be a positive integer');
  }

  const prefix = String(number).padStart(4, '0');
  const randomBytes = new Uint8Array(MANUAL_CODE_SUFFIX_LENGTH);
  crypto.getRandomValues(randomBytes);

  let suffix = '';
  for (let i = 0; i < MANUAL_CODE_SUFFIX_LENGTH; i += 1) {
    // 256 is an exact multiple of 32, so masking with 31 has zero modulo bias.
    const index = randomBytes[i]! & 31;
    suffix += CROCKFORD_BASE32_ALPHABET[index]!;
  }

  return `${prefix}-${suffix}`;
}

/**
 * Compute lowercase SHA-256 hex digest of a normalized manual code.
 */
export async function manualHash(manualCode: string): Promise<string> {
  return sha256Hex(manualCode.trim().toUpperCase());
}

/**
 * Constant-time string comparison over UTF-8 bytes without early exit on mismatch.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  const maxLength = Math.max(bytesA.length, bytesB.length);

  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLength; i += 1) {
    const byteA = i < bytesA.length ? bytesA[i]! : 0;
    const byteB = i < bytesB.length ? bytesB[i]! : 0;
    diff |= byteA ^ byteB;
  }

  return diff === 0;
}
