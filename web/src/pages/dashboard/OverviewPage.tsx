import { type Overview, useOverview } from '@api/reports';
import { useSales } from '@api/sales';
import { DailySalesChart } from '@components/dashboard/DailySalesChart';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { ButtonLink } from '@components/ui/Button';
import { BoxIcon, CoinsIcon, type IconProps, RevenueIcon, TrendUpIcon } from '@components/ui/icons';
import { Select, type SelectOption } from '@components/ui/Select';
import { PageSkeleton } from '@components/ui/Skeleton';
import { formatCurrency, formatDateTime, formatNumber } from '@lib/format';
import { useAuthStore } from '@stores/auth';
import { type TFunction } from 'i18next';
import { type ComponentType, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

const LOW_STOCK_THRESHOLD = 5;

const periodOptions = (t: TFunction): SelectOption<'1' | '7' | '30'>[] => [
  { value: '1', label: t('common:today') },
  { value: '7', label: t('common:last7Days') },
  { value: '30', label: t('common:last30Days') },
];

/**
 * Landing screen: the active shop's numbers for a chosen period. Every
 * figure comes from `GET /shops/{uid}/reports/overview`; a salesman sees
 * their own sales only and no cost figures.
 */
export function OverviewPage() {
  const { t } = useTranslation('overview');
  const name = useAuthStore((state) => state.name);
  const activeShopUid = useAuthStore((state) => state.activeShopUid);
  const [period, setPeriod] = useState<'1' | '7' | '30'>('1');

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={name ? t('welcome', { name }) : t('welcomeNoName')}
        description={t('description')}
        actions={
          activeShopUid ? (
            <div className="w-40">
              <Select size="sm" value={period} onChange={setPeriod} options={periodOptions(t)} />
            </div>
          ) : undefined
        }
      />
      {activeShopUid ? (
        <OverviewSection shopUid={activeShopUid} days={Number(period)} />
      ) : (
        <EmptySection title={t('noShop.title')} description={t('noShop.description')} />
      )}
    </div>
  );
}

function OverviewSection({ shopUid, days }: { shopUid: string; days: number }) {
  const { t } = useTranslation('overview');
  const { data, isLoading, isError } = useOverview(shopUid, days, LOW_STOCK_THRESHOLD);

  if (isError) return <p className="text-sm text-rose-400">{t('loadError')}</p>;
  if (isLoading && !data) return <PageSkeleton />;
  if (!data) return null;

  const isSalesman = data.viewer_role === 'salesman';
  const periodLabel = days === 1 ? t('period.today') : t('period.lastDays', { count: days });

  return (
    <div className="flex flex-col gap-6">
      {isSalesman && <p className="-mt-3 text-xs text-text-muted">{t('salesmanNote')}</p>}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label={t('metrics.netSales')}
          value={formatCurrency(data.totals.net_amount)}
          hint={t('metrics.netSalesHint', {
            gross: formatCurrency(data.totals.gross_amount),
            refunds: formatCurrency(data.totals.refunded_amount),
          })}
          icon={RevenueIcon}
        />
        <MetricCard
          label={t('metrics.sales')}
          value={formatNumber(data.totals.sales_count)}
          hint={t('metrics.salesHint', { count: data.totals.items_sold, period: periodLabel })}
          icon={TrendUpIcon}
        />
        {data.totals.gross_profit !== null ? (
          <MetricCard
            label={t('metrics.grossProfit')}
            value={formatCurrency(data.totals.gross_profit)}
            hint={t('metrics.grossProfitHint', {
              cost: formatCurrency(data.totals.cost_of_goods ?? '0'),
            })}
            icon={CoinsIcon}
          />
        ) : (
          <MetricCard
            label={t('metrics.averageSale')}
            value={
              data.totals.sales_count > 0
                ? formatCurrency(String(Number(data.totals.net_amount) / data.totals.sales_count))
                : '—'
            }
            hint={t('metrics.averageSaleHint')}
            icon={CoinsIcon}
          />
        )}
        <MetricCard
          label={t('metrics.lowStock')}
          value={formatNumber(data.low_stock_count)}
          hint={t('metrics.lowStockHint', { count: Number(data.low_stock_threshold) })}
          icon={BoxIcon}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title={days === 1 ? t('recentSales') : t('dailyNetSales')}
          action={
            <ButtonLink to="/dashboard/sales" variant="ghost" size="sm">
              {t('viewSales')}
            </ButtonLink>
          }
        >
          {days === 1 ? (
            <RecentSales shopUid={shopUid} />
          ) : data.totals.sales_count === 0 ? (
            <EmptyNote>{t('noSalesPeriod', { period: periodLabel })}</EmptyNote>
          ) : (
            <DailySalesChart points={data.daily} />
          )}
        </Panel>

        <Panel
          title={t('lowStockTitle')}
          action={
            <ButtonLink to="/dashboard/inventory" variant="ghost" size="sm">
              {t('inventory')}
            </ButtonLink>
          }
        >
          <LowStockList overview={data} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('topProducts', { period: periodLabel })}>
          <TopProductsList overview={data} />
        </Panel>

        <Panel title={t('snapshot.title')}>
          <dl className="space-y-3 text-sm">
            {data.totals.expenses !== null && (
              <SnapshotRow
                label={t('snapshot.expenses', { period: periodLabel })}
                value={formatCurrency(data.totals.expenses)}
              />
            )}
            {data.totals.net_profit !== null && (
              <SnapshotRow
                label={t('snapshot.netProfit')}
                value={formatCurrency(data.totals.net_profit)}
              />
            )}
            {data.inventory_value !== null && (
              <SnapshotRow
                label={t('snapshot.stockValue')}
                value={formatCurrency(data.inventory_value)}
              />
            )}
            <SnapshotRow
              label={t('snapshot.activeStaff')}
              value={formatNumber(data.active_staff)}
            />
            <SnapshotRow label={t('snapshot.timeZone')} value={data.timezone} />
          </dl>
        </Panel>
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: ComponentType<IconProps>;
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
      <p className="mt-1 truncate text-xs text-text-muted" title={hint}>
        {hint}
      </p>
    </article>
  );
}

function Panel({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`rounded-2xl border border-edge-strong bg-card p-5 ${className ?? ''}`}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text-secondary">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-text-muted">{children}</p>;
}

function SnapshotRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-text-muted">{label}</dt>
      <dd className="truncate font-medium text-text-secondary">{value}</dd>
    </div>
  );
}

function RecentSales({ shopUid }: { shopUid: string }) {
  const { t } = useTranslation('overview');
  const { data } = useSales(shopUid, { limit: 5 });
  const sales = data?.sales ?? [];
  if (sales.length === 0) return <EmptyNote>{t('noSalesYet')}</EmptyNote>;

  return (
    <ul className="divide-y divide-edge">
      {sales.map((sale) => (
        <li key={sale.uid} className="flex items-center justify-between gap-4 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="truncate font-medium text-text-secondary">
              {sale.product.name}{' '}
              <span className="font-normal text-text-muted">
                × {formatNumber(sale.quantity)} {sale.product.unit}
              </span>
            </p>
            <p className="truncate text-xs text-text-muted">
              {formatDateTime(sale.sold_at)} · {sale.sold_by_name}
              {sale.sold_for ? ` · ${sale.sold_for}` : ''}
            </p>
          </div>
          <span className="shrink-0 font-medium text-text-primary">
            {formatCurrency(sale.total_amount)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function LowStockList({ overview }: { overview: Overview }) {
  const { t } = useTranslation('overview');
  if (overview.low_stock.length === 0) {
    return (
      <EmptyNote>{t('allStocked', { count: Number(overview.low_stock_threshold) })}</EmptyNote>
    );
  }

  return (
    <ul className="divide-y divide-edge">
      {overview.low_stock.map((product) => {
        const out = Number(product.stock_quantity) === 0;
        return (
          <li key={product.uid} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="truncate text-text-secondary">{product.name}</span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                out ? 'bg-rose-500/15 text-rose-400' : 'bg-amber-500/15 text-amber-500'
              }`}
            >
              {out
                ? t('outOfStock')
                : t('unitsLeft', { quantity: product.stock_quantity, unit: product.unit })}
            </span>
          </li>
        );
      })}
      {overview.low_stock_count > overview.low_stock.length && (
        <li className="pt-2.5 text-xs text-text-muted">
          {t('more', { count: overview.low_stock_count - overview.low_stock.length })}
        </li>
      )}
    </ul>
  );
}

function TopProductsList({ overview }: { overview: Overview }) {
  const { t } = useTranslation('overview');
  if (overview.top_products.length === 0) return <EmptyNote>{t('noProductsSold')}</EmptyNote>;

  const best = Math.max(...overview.top_products.map((product) => Number(product.net_amount)));

  return (
    <ul className="space-y-3">
      {overview.top_products.map((product) => (
        <li key={product.uid} className="text-sm">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <span className="truncate text-text-secondary">
              {product.name}{' '}
              <span className="text-xs text-text-muted">
                {formatNumber(product.quantity)} {product.unit}
              </span>
            </span>
            <span className="shrink-0 font-medium text-text-primary">
              {formatCurrency(product.net_amount)}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-elevated">
            <div
              className="h-full rounded-full bg-chart-1"
              style={{ width: `${best > 0 ? (Number(product.net_amount) / best) * 100 : 0}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
