import { cn } from '@lib/cn';
import { changeLanguage, useLanguage } from '@lib/language';
import { useTranslation } from 'react-i18next';

import { LANGUAGES } from '@/i18n';

/** Compact English / বাংলা segmented control for the public screens. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { t } = useTranslation('auth');
  const language = useLanguage();

  return (
    <div
      role="group"
      aria-label={t('language.label')}
      className={cn(
        'inline-flex rounded-full border border-edge-strong bg-panel p-0.5 text-xs backdrop-blur',
        className,
      )}
    >
      {LANGUAGES.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          onClick={() => changeLanguage(value)}
          aria-pressed={language === value}
          className={cn(
            'rounded-full px-2.5 py-1 font-medium transition-colors',
            language === value
              ? 'bg-brand-soft text-indigo-400'
              : 'text-text-muted hover:text-text-secondary',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
