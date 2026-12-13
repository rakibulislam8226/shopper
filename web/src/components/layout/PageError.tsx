import { Button } from '@components/ui/Button';
import { WarningIcon } from '@components/ui/icons';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useRouteError } from 'react-router-dom';

/**
 * Error screen for one page: rendered inside the layout's outlet, so a crash
 * in one page keeps the sidebar and header usable. `RouteError` stays the
 * last resort for anything outside a layout.
 */
export function PageError() {
  const { t } = useTranslation();
  const error = useRouteError();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      role="alert"
      className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-edge-strong bg-card px-6 py-12 text-center"
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/10 text-amber-500">
        <WarningIcon className="h-5 w-5" />
      </span>
      <h2 className="text-base font-semibold text-text-primary">{t('errors.pageTitle')}</h2>
      <p className="text-sm text-text-muted">{t('errors.pageBody')}</p>
      {/* A new navigation to the same URL clears the router's error state. */}
      <Button
        variant="secondary"
        size="md"
        onClick={() => navigate(pathname + search, { replace: true })}
      >
        {t('tryAgain')}
      </Button>
    </div>
  );
}
