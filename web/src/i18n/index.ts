import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export type Language = 'en' | 'bn';
export const LANGUAGES: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'bn', label: 'বাংলা' },
];

const STORAGE_KEY = 'shopper.language';

/**
 * Translations live in `src/locales/<lang>/<namespace>.json`, one namespace
 * per area (common, nav, products, …). English is the source and fallback:
 * a key missing in Bangla shows the English text rather than a raw key.
 */
const files = import.meta.glob<{ default: Record<string, unknown> }>('../locales/*/*.json', {
  eager: true,
});

const resources: Record<string, Record<string, Record<string, unknown>>> = {};
for (const [path, module] of Object.entries(files)) {
  const match = /locales\/(\w+)\/(\w+)\.json$/.exec(path);
  if (!match) continue;
  const [, language = '', namespace = ''] = match;
  (resources[language] ??= {})[namespace] = module.default;
}

export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'bn';
}

/** Stored choice, else the browser's language, else English. */
function initialLanguage(): Language {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (isLanguage(stored)) return stored;
  return navigator.language.toLowerCase().startsWith('bn') ? 'bn' : 'en';
}

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage(),
  fallbackLng: 'en',
  defaultNS: 'common',
  ns: Object.keys(resources.en ?? {}),
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});

function applyToDocument(language: Language): void {
  document.documentElement.lang = language;
}
applyToDocument(i18n.language as Language);

/** Switch the interface language locally (no server call). */
export function setLanguageLocally(language: Language): void {
  localStorage.setItem(STORAGE_KEY, language);
  applyToDocument(language);
  void i18n.changeLanguage(language);
}

export function currentLanguage(): Language {
  return isLanguage(i18n.language) ? i18n.language : 'en';
}

export default i18n;
