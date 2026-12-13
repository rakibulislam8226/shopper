import { ButtonLink } from '@components/ui/Button';
import { useTranslation } from 'react-i18next';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

/**
 * Last-resort screen for a render error or a failed route load, so a crash
 * shows a way out instead of React Router's developer error page.
 */
export function RouteError() {
  const { t } = useTranslation('nav');
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface px-6 text-center">
      <h1 className="text-lg font-semibold text-text-primary">
        {notFound ? t('public.notFoundTitle') : t('public.errorTitle')}
      </h1>
      <p className="max-w-sm text-sm text-text-muted">
        {notFound ? t('public.notFoundBody') : t('public.errorBody')}
      </p>
      <div className="flex gap-3">
        <ButtonLink to="/" variant="secondary" size="md">
          {t('public.goHome')}
        </ButtonLink>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="cursor-pointer rounded-lg px-4 text-sm font-medium text-indigo-400 hover:underline"
        >
          {t('public.reload')}
        </button>
      </div>
    </div>
  );
}
