import { cn } from '@lib/cn';
import { useTranslation } from 'react-i18next';

/** A shimmering placeholder block, sized by the caller. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-shimmer rounded-md bg-[linear-gradient(90deg,var(--color-panel)_25%,var(--color-edge-strong)_50%,var(--color-panel)_75%)] bg-size-[200%_100%]',
        className,
      )}
    />
  );
}

/**
 * Stand-in for a list or table on its first load: the page keeps its shape
 * instead of jumping from a line of text to a full table.
 */
export function TableSkeleton({ rows = 6, columns = 4 }: { rows?: number; columns?: number }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('common:loading')}
      className="overflow-hidden rounded-2xl border border-edge-strong bg-card"
    >
      <div className="flex gap-6 border-b border-edge-strong px-4 py-3.5">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className="flex items-center gap-6 border-b border-edge px-4 py-4 last:border-0"
        >
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton
              key={column}
              className={cn(
                'h-3.5 flex-1',
                column === 0 && 'max-w-56',
                row % 2 === 1 && 'opacity-70',
              )}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Stand-in for a page of stat cards over a content panel. */
export function PageSkeleton() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-label={t('common:loading')} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="rounded-2xl border border-edge-strong bg-card p-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-4 h-7 w-28" />
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-edge-strong bg-card p-5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-6 h-48 w-full" />
      </div>
    </div>
  );
}
