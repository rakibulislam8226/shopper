import { useTheme } from '@app/ThemeProvider';
import { MoonIcon, SunIcon } from '@components/ui/icons';
import { useTranslation } from 'react-i18next';

/**
 * Light/dark switch. Cycles the *resolved* theme rather than exposing all
 * three (`light` / `dark` / `system`) as separate stops — one click always
 * does the obvious thing, and picking either explicit value opts the user
 * out of following the OS from then on.
 */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const { t } = useTranslation('nav');
  const { resolved, setMode } = useTheme();
  const isDark = resolved === 'dark';
  const label = isDark ? t('public.switchToLightMode') : t('public.switchToDarkMode');

  return (
    <button
      type="button"
      onClick={() => setMode(isDark ? 'light' : 'dark')}
      aria-label={label}
      title={label}
      className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent text-text-muted transition-all duration-150 hover:border-edge hover:bg-panel hover:text-text-primary ${className}`}
    >
      {isDark ? <SunIcon className="h-4.5 w-4.5" /> : <MoonIcon className="h-4.5 w-4.5" />}
    </button>
  );
}
