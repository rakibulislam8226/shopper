import { type PaginationMeta } from '@api/types';
import { useEffect } from 'react';

/**
 * Step back to the last page when the current one no longer exists, e.g.
 * after deleting the only row on the last page. Lists that swap in an empty
 * state (and so unmount the pager) call this themselves.
 */
export function useClampPage(meta: PaginationMeta | undefined, setPage: (page: number) => void) {
  const page = meta?.page ?? 1;
  const totalPages = meta?.total_pages ?? 0;
  useEffect(() => {
    if (page > 1 && page > totalPages) setPage(Math.max(totalPages, 1));
  }, [page, totalPages, setPage]);
}
