import { useAdminStats } from '@api/admin';
import { PageHeader } from '@components/dashboard/PageHeader';
import { ScrollIcon, ShieldIcon, StoreIcon, UsersIcon } from '@components/ui/icons';
import { PageSkeleton } from '@components/ui/Skeleton';
import { formatNumber } from '@lib/format';
import { useAuthStore } from '@stores/auth';
import { type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: number | string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}) {
  return (
    <article className="rounded-2xl border border-edge-strong bg-card p-5">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-sm text-text-muted">{label}</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-elevated text-text-muted">
          <Icon strokeWidth={1.6} className="h-4 w-4" />
        </span>
      </div>
      <p className="text-2xl font-semibold text-text-primary">{value}</p>
    </article>
  );
}

/** Landing screen for a signed-in superuser — platform-wide counts, nothing shop-scoped. */
export function AdminOverviewPage() {
  const { t } = useTranslation('admin');
  const name = useAuthStore((state) => state.name);
  const { data, isLoading, isError } = useAdminStats();

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t('overview.welcome', { name: name ?? t('overview.welcomeFallback') })}
        description={t('overview.description')}
      />

      {isError ? (
        <p className="text-sm text-rose-400">{t('overview.loadError')}</p>
      ) : isLoading && !data ? (
        <PageSkeleton />
      ) : (
        <>
          <section className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={t('overview.pendingReview')}
              value={data?.shops_by_status.pending ?? 0}
              icon={ScrollIcon}
            />
            <StatCard
              label={t('overview.activeShops')}
              value={data?.shops_by_status.active ?? 0}
              icon={StoreIcon}
            />
            <StatCard
              label={t('overview.totalUsers')}
              value={data?.total_users ?? 0}
              icon={UsersIcon}
            />
            <StatCard
              label={t('overview.superusers')}
              value={data?.total_superusers ?? 0}
              icon={ShieldIcon}
            />
          </section>

          <section className="rounded-2xl border border-edge-strong bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold text-text-secondary">
              {t('overview.shopsByStatus')}
            </h2>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              {Object.entries(data?.shops_by_status ?? {}).map(([status, count]) => (
                <div key={status}>
                  <dt className="text-xs text-text-muted">{t(`status.${status}`)}</dt>
                  <dd className="text-lg font-semibold text-text-primary">{formatNumber(count)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      )}
    </div>
  );
}
