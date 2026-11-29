import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  DEFAULT_TYPE_COLORS,
  DELTA_E_THRESHOLD,
  deltaE76,
  isDistinct,
  isValidHex,
  MIN_TEXT_CONTRAST,
  nextPaletteColor,
  PALETTE_COLORS,
  pickTextColor,
} from '../colors.js';

describe('colors', () => {
  it('validates #RRGGBB hex strings', () => {
    expect(isValidHex('#000000')).toBe(true);
    expect(isValidHex('#1d4ed8')).toBe(true);
    expect(isValidHex('#ABCDEF')).toBe(true);

    expect(isValidHex('1D4ED8')).toBe(false);
    expect(isValidHex('#123')).toBe(false);
    expect(isValidHex('#12345G')).toBe(false);
    expect(isValidHex('#1234567')).toBe(false);
  });

  it('computes contrastRatio accurately on known pairs', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#1D4ED8', '#FFFFFF')).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(contrastRatio('#EAB308', '#000000')).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it('pickTextColor selects black on light backgrounds and white on dark backgrounds', () => {
    expect(pickTextColor('#FFFFFF')).toBe('#000000');
    expect(pickTextColor(DEFAULT_TYPE_COLORS.vip)).toBe('#000000');
    expect(pickTextColor('#84CC16')).toBe('#000000');

    expect(pickTextColor('#000000')).toBe('#FFFFFF');
    expect(pickTextColor(DEFAULT_TYPE_COLORS.regular)).toBe('#FFFFFF');
    expect(pickTextColor('#1E293B')).toBe('#FFFFFF');
  });

  it('computes CIE76 deltaE76 on known pairs', () => {
    expect(deltaE76('#1D4ED8', '#1d4ed8')).toBe(0);
    expect(deltaE76('#000000', '#FFFFFF')).toBeCloseTo(100, 1);
    expect(deltaE76('#1D4ED8', '#1E40AF')).toBeLessThan(DELTA_E_THRESHOLD);
    expect(deltaE76(DEFAULT_TYPE_COLORS.regular, DEFAULT_TYPE_COLORS.vip)).toBeGreaterThanOrEqual(
      DELTA_E_THRESHOLD
    );
  });

  it('ensures every curated palette color reaches >= 4.5:1 contrast and pairwise deltaE >= 30', () => {
    expect(PALETTE_COLORS.length).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < PALETTE_COLORS.length; i += 1) {
      const color = PALETTE_COLORS[i]!;
      const textColor = pickTextColor(color);
      expect(contrastRatio(color, textColor)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);

      for (let j = i + 1; j < PALETTE_COLORS.length; j += 1) {
        const other = PALETTE_COLORS[j]!;
        expect(deltaE76(color, other)).toBeGreaterThanOrEqual(DELTA_E_THRESHOLD);
      }
    }
  });

  it('isDistinct detects duplicates and perceptually close colors', () => {
    expect(isDistinct('#1d4ed8', ['#1D4ED8'])).toBe(false);
    expect(isDistinct('#1E40AF', ['#1D4ED8'])).toBe(false);
    expect(isDistinct('#EAB308', ['#1D4ED8'])).toBe(true);
    expect(isDistinct('not-hex', ['#1D4ED8'])).toBe(false);
  });

  it('nextPaletteColor never returns a non-distinct color for up to 8 types', () => {
    const chosen: string[] = [DEFAULT_TYPE_COLORS.regular, DEFAULT_TYPE_COLORS.vip];
    while (chosen.length < 8) {
      const next = nextPaletteColor(chosen);
      expect(isDistinct(next, chosen)).toBe(true);
      expect(contrastRatio(next, pickTextColor(next))).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      chosen.push(next);
    }
    expect(chosen).toHaveLength(8);
  });
});
