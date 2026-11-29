import {
  contrastRatio,
  DELTA_E_THRESHOLD,
  deltaE76,
  isValidHex,
  MAX_TYPES_PER_EVENT,
  MIN_TEXT_CONTRAST,
  normalizeHex,
  pickTextColor,
  type InvitationTypeKind,
} from '@invite/shared';
import type { TranslationKey } from '../i18n/translations.js';

export interface TypeDraft {
  localId: string;
  kind: InvitationTypeKind;
  name: string;
  color: string;
  seatingHint: string;
  count: number;
}

export interface ValidationIssue {
  key: TranslationKey;
  vars?: Record<string, string | number>;
}

export interface TypeValidationResult {
  valid: boolean;
  globalIssues: ValidationIssue[];
  rowIssues: Record<string, Partial<Record<'kind' | 'name' | 'color' | 'count', ValidationIssue>>>;
}

export function validateTypeDrafts(
  drafts: readonly TypeDraft[],
  options: { requirePositiveTotal?: boolean } = {}
): TypeValidationResult {
  const { requirePositiveTotal = true } = options;
  const globalIssues: ValidationIssue[] = [];
  const rowIssues: TypeValidationResult['rowIssues'] = {};

  const addRowIssue = (
    localId: string,
    field: 'kind' | 'name' | 'color' | 'count',
    issue: ValidationIssue
  ) => {
    rowIssues[localId] ??= {};
    if (!rowIssues[localId][field]) {
      rowIssues[localId][field] = issue;
    }
  };

  if (drafts.length === 0) {
    globalIssues.push({ key: 'errNoTypes' });
  }
  if (drafts.length > MAX_TYPES_PER_EVENT) {
    globalIssues.push({ key: 'errMaxTypes' });
  }

  let regularCount = 0;
  let vipCount = 0;
  let totalCount = 0;
  const seenNames = new Map<string, string>();
  const seenColors: Array<{ localId: string; hex: string }> = [];

  for (const draft of drafts) {
    if (draft.kind === 'regular') {
      regularCount += 1;
      if (regularCount > 1) {
        addRowIssue(draft.localId, 'kind', { key: 'errMultipleRegular' });
      }
    } else if (draft.kind === 'vip') {
      vipCount += 1;
      if (vipCount > 1) {
        addRowIssue(draft.localId, 'kind', { key: 'errMultipleVip' });
      }
    }

    const trimmedName = draft.name.trim();
    if (trimmedName.length === 0) {
      addRowIssue(draft.localId, 'name', { key: 'errNameEmpty' });
    } else if (trimmedName.length > 30) {
      addRowIssue(draft.localId, 'name', { key: 'errNameLength' });
    } else {
      const lower = trimmedName.toLowerCase();
      if (seenNames.has(lower)) {
        addRowIssue(draft.localId, 'name', {
          key: 'errDuplicateName',
          vars: { name: trimmedName },
        });
      } else {
        seenNames.set(lower, draft.localId);
      }
    }

    if (!Number.isInteger(draft.count) || draft.count < 0) {
      addRowIssue(draft.localId, 'count', { key: 'errNegativeCount' });
    } else {
      totalCount += draft.count;
    }

    if (!isValidHex(draft.color)) {
      addRowIssue(draft.localId, 'color', { key: 'errInvalidHex' });
    } else {
      const hex = normalizeHex(draft.color);
      const contrast = contrastRatio(hex, pickTextColor(hex));
      if (contrast < MIN_TEXT_CONTRAST) {
        addRowIssue(draft.localId, 'color', {
          key: 'errColorLowContrast',
          vars: { color: hex },
        });
      } else {
        for (const prev of seenColors) {
          if (prev.hex === hex) {
            addRowIssue(draft.localId, 'color', {
              key: 'errDuplicateColor',
              vars: { color: hex },
            });
            break;
          }
          if (deltaE76(hex, prev.hex) < DELTA_E_THRESHOLD) {
            addRowIssue(draft.localId, 'color', {
              key: 'errColorNotDistinct',
              vars: { color: hex, other: prev.hex },
            });
            break;
          }
        }
      }
      seenColors.push({ localId: draft.localId, hex });
    }
  }

  if (requirePositiveTotal && drafts.length > 0 && totalCount <= 0) {
    globalIssues.push({ key: 'errZeroTotalCount' });
  }

  const hasRowErrors = Object.values(rowIssues).some((fields) => Object.keys(fields).length > 0);
  return {
    valid: globalIssues.length === 0 && !hasRowErrors,
    globalIssues,
    rowIssues,
  };
}

/**
 * Detect primary text direction from the first strong directional character
 * (Arabic/Hebrew -> 'rtl', Latin -> 'ltr').
 */
export function detectTextDirection(text: string, fallback: 'rtl' | 'ltr' = 'rtl'): 'rtl' | 'ltr' {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x0590 && code <= 0x08ff) || // Hebrew, Arabic, Syriac, Thaana
      (code >= 0xfb50 && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff)
    ) {
      return 'rtl';
    }
    if ((code >= 0x0041 && code <= 0x005a) || (code >= 0x0061 && code <= 0x007a)) {
      return 'ltr';
    }
  }
  return fallback;
}
