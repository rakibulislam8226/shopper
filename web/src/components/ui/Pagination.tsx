import { type PaginationMeta } from '@api/types';
import { Button } from '@components/ui/Button';
import { useClampPage } from '@lib/useClampPage';
import { useTranslation } from 'react-i18next';

export interface PaginationProps {
  meta: PaginationMeta;
  onPageChange: (page: number) => void;
}

/**
 * Reusable pager for any paginated list — driven entirely by the standard
 * `PaginationMeta` shape every list endpoint's envelope carries in `meta`
 * (see `app/core/response.py`), so a new paginated screen only needs to
 * pass its query's `meta` through, no bespoke page-math of its own.
 *
 * Renders nothing when there's only one page (or none) — a pager with
 * nothing to page through is noise, not a control.
 */
export function Pagination({ meta, onPageChange }: PaginationProps) {
  const { t } = useTranslation();
  useClampPage(meta, onPageChange);
  if (meta.total_pages <= 1) return null;

  const firstItem = meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const lastItem = Math.min(meta.page * meta.limit, meta.total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-text-muted">
      <span>
        {t('common:pagination.showing', { from: firstItem, to: lastItem, total: meta.total })}
      </span>

      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={!meta.has_prev}
          onClick={() => onPageChange(meta.page - 1)}
        >
          {t('common:previous')}
        </Button>
        <span className="px-1 text-text-secondary">
          {t('common:pagination.page', { page: meta.page, pages: meta.total_pages })}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={!meta.has_next}
          onClick={() => onPageChange(meta.page + 1)}
        >
          {t('common:next')}
        </Button>
      </div>
    </div>
  );
}
