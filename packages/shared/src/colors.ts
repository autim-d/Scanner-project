/**
 * Minimum perceptual CIE76 delta-E distance required between any two type colors
 * within the same event. Tuned so all curated palette pairs exceed >= 32.7 delta-E.
 */
export const DELTA_E_THRESHOLD = 30;

/**
 * Minimum WCAG 2.1 contrast ratio required for label text on a type color badge.
 */
export const MIN_TEXT_CONTRAST = 4.5;

export const DEFAULT_TYPE_COLORS = {
  regular: '#1D4ED8',
  vip: '#EAB308',
} as const;

/**
 * Curated palette of 10 perceptually distinct #RRGGBB colors.
 * Every pair has CIE76 delta-E >= 32.76 and achieves >= 4.83:1 contrast with black or white.
 */
export const PALETTE_COLORS = [
  '#059669', // Emerald
  '#DC2626', // Crimson
  '#9333EA', // Purple
  '#06B6D4', // Cyan
  '#F97316', // Orange
  '#EC4899', // Pink
  '#1E293B', // Deep Slate
  '#84CC16', // Lime
  DEFAULT_TYPE_COLORS.regular, // Royal Blue
  DEFAULT_TYPE_COLORS.vip, // Gold
] as const;

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * Validate whether a string is a 6-digit hex color in #RRGGBB format.
 */
export function isValidHex(hex: string): boolean {
  return HEX_COLOR_REGEX.test(hex);
}

/**
 * Normalize a valid #RRGGBB hex string to uppercase.
 */
export function normalizeHex(hex: string): string {
  if (!isValidHex(hex)) {
    throw new Error(`Invalid #RRGGBB hex color: ${hex}`);
  }
  return hex.toUpperCase();
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHex(hex);
  const value = Number.parseInt(normalized.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function srgbChannelToLinear(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

/**
 * Compute WCAG 2.1 contrast ratio between two #RRGGBB colors (range 1..21).
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Choose black (#000000) or white (#FFFFFF) foreground text for maximum contrast on bg.
 */
export function pickTextColor(bg: string): '#000000' | '#FFFFFF' {
  const contrastWithWhite = contrastRatio(bg, '#FFFFFF');
  const contrastWithBlack = contrastRatio(bg, '#000000');
  return contrastWithWhite >= contrastWithBlack ? '#FFFFFF' : '#000000';
}

function rgbToLab(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  const rl = srgbChannelToLinear(r);
  const gl = srgbChannelToLinear(g);
  const bl = srgbChannelToLinear(b);

  // sRGB D65 -> CIE XYZ (normalized to D65 reference white)
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / 1.08883;

  const labF = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * Compute CIE76 delta-E perceptual color distance between two #RRGGBB colors.
 */
export function deltaE76(hexA: string, hexB: string): number {
  const [l1, a1, b1] = rgbToLab(hexA);
  const [l2, a2, b2] = rgbToLab(hexB);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/**
 * Check whether a candidate hex color is valid, not duplicated, and perceptually distinct
 * (CIE76 delta-E >= threshold) from all existing colors.
 */
export function isDistinct(
  color: string,
  existingColors: readonly string[],
  threshold = DELTA_E_THRESHOLD
): boolean {
  if (!isValidHex(color)) {
    return false;
  }
  const candidate = normalizeHex(color);

  for (const existing of existingColors) {
    if (!isValidHex(existing)) {
      continue;
    }
    const normalizedExisting = normalizeHex(existing);
    if (candidate === normalizedExisting) {
      return false;
    }
    if (deltaE76(candidate, normalizedExisting) < threshold) {
      return false;
    }
  }

  return true;
}

/**
 * Return the next color from the curated palette that is perceptually distinct from
 * all existingColors. Falls back to a deterministic RGB grid search if custom colors
 * block all curated palette entries.
 */
export function nextPaletteColor(
  existingColors: readonly string[],
  threshold = DELTA_E_THRESHOLD
): string {
  for (const candidate of PALETTE_COLORS) {
    if (isDistinct(candidate, existingColors, threshold)) {
      return candidate;
    }
  }

  // Deterministic fallback search across a 6x6x6 sRGB cube if user colors clash with curated palette.
  const steps = [0x11, 0x44, 0x77, 0xaa, 0xcc, 0xee];
  for (const r of steps) {
    for (const g of steps) {
      for (const b of steps) {
        const hex =
          '#' +
          [r, g, b]
            .map((v) => v.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase();
        if (
          isDistinct(hex, existingColors, threshold) &&
          contrastRatio(hex, pickTextColor(hex)) >= MIN_TEXT_CONTRAST
        ) {
          return hex;
        }
      }
    }
  }

  throw new Error('Unable to find a distinct palette color');
}
