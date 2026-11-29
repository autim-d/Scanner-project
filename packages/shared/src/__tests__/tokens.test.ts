import { describe, expect, it } from 'vitest';
import {
  constantTimeEqual,
  generateManualCode,
  generateScannerKey,
  generateToken,
  manualHash,
  sha256Hex,
} from '../tokens.js';

describe('tokens', () => {
  it('generateToken returns 22-char base64url strings', () => {
    const token = generateToken();
    expect(token).toHaveLength(22);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('generateToken produces 10,000 unique tokens with zero collisions', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      const token = generateToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
      seen.add(token);
    }
    expect(seen.size).toBe(10_000);
  });

  it('sha256Hex is deterministic and matches standard SHA-256 test vector', async () => {
    const hash1 = await sha256Hex('abc');
    const hash2 = await sha256Hex('abc');
    expect(hash1).toBe(hash2);
    expect(hash1).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('generateManualCode formats NNNN-XXXX using Crockford base32', () => {
    for (let i = 1; i <= 50; i += 1) {
      const code = generateManualCode(i);
      expect(code).toMatch(/^[0-9]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
      expect(code.startsWith(String(i).padStart(4, '0') + '-')).toBe(true);
      expect(code).not.toMatch(/[ILOU]/);
    }

    expect(generateManualCode(12345)).toMatch(/^12345-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(() => generateManualCode(0)).toThrow(RangeError);
    expect(() => generateManualCode(-3)).toThrow(RangeError);
    expect(() => generateManualCode(1.5)).toThrow(RangeError);
  });

  it('manualHash produces deterministic sha256 of normalized manual code', async () => {
    const code = '0042-9K7M';
    const expected = await sha256Hex(code);
    expect(await manualHash(code)).toBe(expected);
    expect(await manualHash(' 0042-9k7m ')).toBe(expected);
  });

  it('constantTimeEqual compares strings accurately across equal and unequal lengths', () => {
    expect(constantTimeEqual('', '')).toBe(true);
    expect(constantTimeEqual('abc123', 'abc123')).toBe(true);
    expect(constantTimeEqual('دعوة', 'دعوة')).toBe(true);

    expect(constantTimeEqual('abc123', 'abc124')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(constantTimeEqual('abcd', 'abc')).toBe(false);
    expect(constantTimeEqual('', 'a')).toBe(false);
  });

  it('generateScannerKey returns 43-char base64url (32 random bytes)', () => {
    const key = generateScannerKey();
    expect(key).toHaveLength(43);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
