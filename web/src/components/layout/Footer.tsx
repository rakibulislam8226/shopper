import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';

const YEAR = new Date().getFullYear();

/** Site footer. Kept in the layout so every page ends the same way. */
export function Footer() {
  const { t } = useTranslation('nav');
  return (
    <footer className="border-t border-edge px-6 py-8">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-xs text-text-muted sm:flex-row">
        <p>{t('public.footer', { year: YEAR })}</p>

        <nav className="flex items-center gap-5">
          <NavLink to="/" className="transition-colors hover:text-text-secondary">
            {t('public.home')}
          </NavLink>
          <NavLink to="/login" className="transition-colors hover:text-text-secondary">
            {t('public.signIn')}
          </NavLink>
        </nav>
      </div>
    </footer>
  );
}
