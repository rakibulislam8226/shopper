import { useInventoryBatch } from '@api/inventory';
import { EmptySection } from '@components/dashboard/EmptySection';
import { BatchQrCard } from '@components/inventory/BatchQrCard';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { PageSkeleton } from '@components/ui/Skeleton';
import { StatusPill } from '@components/ui/StatusPill';
import { formatCurrency, formatDate, formatNumber } from '@lib/format';
import { useAuthStore } from '@stores/auth';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';

import { AdjustBatchForm, MovementsPanel, SupplierReturnForm } from './InventoryPage';

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-edge-strong bg-card p-5">
      <p className="text-xs font-medium text-text-muted">{label}</p>
      <p className="mt-2 text-xl font-semibold tracking-tight text-text-primary tabular-nums">
        {value}
      </p>
      {hint && <div className="mt-1.5 text-xs text-text-muted">{hint}</div>}
    </div>
  );
}

function CostRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={
        strong
          ? 'flex justify-between border-t border-edge pt-3 font-semibold text-text-primary'
          : 'flex justify-between text-text-secondary'
      }
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** One batch: what was bought, what is left, what it cost, and its history. */
export function InventoryBatchPage() {
  const { t } = useTranslation('inventory');
  const { batchUid } = useParams();
  const shopUid = useAuthStore((state) => state.activeShopUid);
  const { data, isLoading, isError } = useInventoryBatch(shopUid, batchUid);
  const [dialog, setDialog] = useState<'adjust' | 'return' | null>(null);

  const back = (
    <Link
      to="/dashboard/inventory"
      className="mb-4 inline-flex items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text-primary"
    >
      <span aria-hidden="true">←</span> {t('title')}
    </Link>
  );

  if (!shopUid || isError || (!isLoading && !data)) {
    return (
      <div className="mx-auto max-w-7xl">
        {back}
        <EmptySection
          title={t('batch.notFoundTitle')}
          description={t('batch.notFoundDescription')}
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-7xl">
        {back}
        <PageSkeleton />
      </div>
    );
  }

  const { batch, viewer_role: role } = data;
  const canManage = role === 'owner' || role === 'manager';
  const unit = batch.product.unit;
  const depleted = batch.remaining_quantity === 0;
  const used = batch.quantity - batch.remaining_quantity;
  const usedPercent = batch.quantity > 0 ? Math.min(100, (used / batch.quantity) * 100) : 0;
  const perUnit =
    batch.total_cost !== null && batch.quantity > 0
      ? (Number(batch.total_cost) / batch.quantity).toFixed(2)
      : null;
  const goods =
    batch.total_cost !== null
      ? (
          Number(batch.total_cost) -
          Number(batch.carry_cost ?? 0) -
          Number(batch.other_cost ?? 0)
        ).toFixed(2)
      : null;

  return (
    <div className="mx-auto max-w-7xl">
      {back}

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="truncate text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
              {batch.product.name}
            </h1>
            <StatusPill
              label={depleted ? t('batch.soldOut') : t('batch.inStock')}
              tone={depleted ? 'negative' : 'positive'}
            />
          </div>
          <p className="mt-1 text-sm text-text-muted">
            {t('batch.boughtOn', { date: formatDate(batch.purchased_at) })}
            {batch.supplier_name && (
              <> {t('batch.fromSupplier', { supplier: batch.supplier_name })}</>
            )}
            {batch.product.sku && <> · {t('batch.sku', { sku: batch.product.sku })}</>}
          </p>
        </div>

        {canManage && (
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" onClick={() => setDialog('adjust')}>
              {t('batch.adjust')}
            </Button>
            {!depleted && (
              <Button size="lg" onClick={() => setDialog('return')}>
                {t('returnToSupplier')}
              </Button>
            )}
          </div>
        )}
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('batch.received')} value={`${formatNumber(batch.quantity)} ${unit}`} />
        <Stat
          label={t('batch.remaining')}
          value={`${formatNumber(batch.remaining_quantity)} ${unit}`}
          hint={
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel">
                <div
                  className="h-full rounded-full bg-brand transition-[width] duration-500"
                  style={{ width: `${100 - usedPercent}%` }}
                />
              </div>
              <span>{t('batch.usedOut', { count: used })}</span>
            </div>
          }
        />
        {perUnit !== null && (
          <Stat
            label={t('batch.costPerUnit')}
            value={formatCurrency(perUnit)}
            hint={t('batch.includingAllCosts')}
          />
        )}
        <Stat
          label={t('batch.salePrice')}
          value={batch.sale_price ? formatCurrency(batch.sale_price) : '—'}
          hint={
            batch.min_price
              ? t('batch.perUnitMinimum', { unit, min: formatCurrency(batch.min_price) })
              : t('batch.perUnitNoMinimum', { unit })
          }
        />
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
        {batch.total_cost !== null && goods !== null && (
          <section className="rounded-2xl border border-edge-strong bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold text-text-primary">
              {t('batch.costBreakdown')}
            </h2>
            <dl className="flex flex-col gap-2.5 text-sm">
              <CostRow
                label={
                  batch.unit_cost
                    ? t('batch.goodsDetail', {
                        quantity: batch.quantity,
                        cost: formatCurrency(batch.unit_cost),
                      })
                    : t('batch.goods')
                }
                value={formatCurrency(goods)}
              />
              <CostRow
                label={t('batch.carryCost')}
                value={formatCurrency(batch.carry_cost ?? '0')}
              />
              <CostRow
                label={t('batch.otherCosts')}
                value={formatCurrency(batch.other_cost ?? '0')}
              />
              <CostRow label={t('common:total')} value={formatCurrency(batch.total_cost)} strong />
            </dl>
          </section>
        )}
        <section className="rounded-2xl border border-edge-strong bg-card p-5">
          <h2 className="mb-4 text-sm font-semibold text-text-primary">{t('batch.qrCode')}</h2>
          <BatchQrCard batch={batch} />
        </section>
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-base font-semibold text-text-primary">{t('batch.history')}</h2>
        <MovementsPanel shopUid={shopUid} batchUid={batch.uid} />
      </section>

      <Modal
        open={dialog === 'adjust'}
        onClose={() => setDialog(null)}
        title={t('adjustTitle')}
        size="md"
      >
        <AdjustBatchForm shopUid={shopUid} batch={batch} onDone={() => setDialog(null)} />
      </Modal>
      <Modal
        open={dialog === 'return'}
        onClose={() => setDialog(null)}
        title={t('returnToSupplier')}
        size="md"
      >
        <SupplierReturnForm shopUid={shopUid} batch={batch} onDone={() => setDialog(null)} />
      </Modal>
    </div>
  );
}
