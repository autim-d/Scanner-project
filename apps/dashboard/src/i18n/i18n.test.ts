import { describe, expect, it } from 'vitest';
import ar from './ar.json';
import en from './en.json';
import { getDirection } from './translations.js';

describe('dashboard i18n', () => {
  it('ar.json and en.json contain the exact same translation keys', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  it('defaults Arabic to rtl and English to ltr', () => {
    expect(getDirection('ar')).toBe('rtl');
    expect(getDirection('en')).toBe('ltr');
  });
});
