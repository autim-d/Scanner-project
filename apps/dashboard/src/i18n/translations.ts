import ar from './ar.json';
import en from './en.json';

export type Locale = 'ar' | 'en';
export type TranslationKey = keyof typeof ar;

export const TRANSLATIONS: Record<Locale, Record<TranslationKey, string>> = {
  ar,
  en,
};

export function getDirection(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
