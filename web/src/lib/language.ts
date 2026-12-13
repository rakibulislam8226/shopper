import { axios } from '@plugins/axios';
import { useAuthStore } from '@stores/auth';
import { useTranslation } from 'react-i18next';

import { currentLanguage, type Language, setLanguageLocally } from '@/i18n';

/**
 * Change the language: the interface switches at once, and for a signed-in
 * user the choice is saved on their account so it follows them to any device.
 */
export function changeLanguage(language: Language): void {
  setLanguageLocally(language);
  if (useAuthStore.getState().accessToken) {
    void axios.patch('/users/me/language', { language }).catch(() => undefined);
  }
}

/** After sign-in: use the account's saved language, if it has one. */
export function applyAccountLanguage(language: string | undefined): void {
  if (language === 'en' || language === 'bn') {
    if (language !== currentLanguage()) setLanguageLocally(language);
  }
}

/** Current language, re-rendering the caller when it changes. */
export function useLanguage(): Language {
  const { i18n } = useTranslation();
  return i18n.language === 'bn' ? 'bn' : 'en';
}
