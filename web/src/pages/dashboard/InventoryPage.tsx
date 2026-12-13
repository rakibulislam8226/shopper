import {
  type BatchStatusFilter,
  type InventoryBatch,
  type InventoryMovementType,
  useAdjustBatch,
  useInventoryBatches,
  useInventoryMovements,
  useStockIn,
  useStockOut,
} from '@api/inventory';
import { useProductPicker } from '@api/products';
import { usePurchaseReturns, useReturnToSupplier } from '@api/purchases';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { BatchQrCard } from '@components/inventory/BatchQrCard';
import { Button, ButtonLink } from '@components/ui/Button';
import { Combobox } from '@components/ui/Combobox';
import { FieldError } from '@components/ui/FieldError';
import { FieldLabel } from '@components/ui/FieldLabel';
import { INPUT_CLASSES, NumberField, TextField } from '@components/ui/FormFields';
import { ChevronRightIcon } from '@components/ui/icons';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { Select, type SelectOption } from '@components/ui/Select';
import { TableSkeleton } from '@components/ui/Skeleton';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { toFieldErrors } from '@lib/apiErrors';
import { cn } from '@lib/cn';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  todayIsoDate,
} from '@lib/format';
import { useClampPage } from '@lib/useClampPage';
import { useAuthStore } from '@stores/auth';
import type { TFunction } from 'i18next';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';

const PAGE_SIZE = 10;
const ALL = 'all';
/** Combobox value for a product typed in the stock-in form but not yet created. */
const NEW_PRODUCT = '__new__';

type InventoryT = TFunction<'inventory'>;

function batchStatusOptions(t: InventoryT): SelectOption<BatchStatusFilter>[] {
  return [
    { value: 'open', label: t('status.open') },
    { value: 'depleted', label: t('status.depleted') },
    { value: 'all', label: t('status.all') },
  ];
}

/** Labels are translated at render time with `t(`movement.${type}`)`. */
const MOVEMENT_TONES: Record<InventoryMovementType, StatusTone> = {
  purchase: 'positive',
  sale: 'neutral',
  sale_return: 'positive',
  purchase_return: 'negative',
  adjustment: 'neutral',
};

function movementTypeOptions(t: InventoryT): SelectOption<InventoryMovementType | typeof ALL>[] {
  return [
    { value: ALL, label: t('movement.all') },
    ...(Object.keys(MOVEMENT_TONES) as InventoryMovementType[]).map((type) => ({
      value: type,
      label: t(`movement.${type}`),
    })),
  ];
}

type Tab = 'batches' | 'movements' | 'returns';

export function InventoryPage() {
  const { t } = useTranslation('inventory');
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={t('title')} description={t('description')} />
      {activeShopUid ? (
        <InventorySection shopUid={activeShopUid} />
      ) : (
        <EmptySection title={t('noShop.title')} description={t('noShop.description')} />
      )}
    </div>
  );
}

function useProductOptions(shopUid: string, status: 'active' | 'all', selectedUid: string) {
  const picker = useProductPicker(
    shopUid,
    status,
    selectedUid && selectedUid !== ALL ? selectedUid : null,
  );
  const options = picker.products.map((product) => ({
    value: product.uid,
    label: product.name,
    description: product.sku ?? undefined,
    meta: `${formatNumber(product.stock_quantity)} ${product.unit}`,
  }));
  return {
    options,
    products: picker.products,
    onQueryChange: picker.onQueryChange,
    loading: picker.isFetching,
  };
}

function InventorySection({ shopUid }: { shopUid: string }) {
  const { t } = useTranslation('inventory');
  const [tab, setTab] = useState<Tab>('batches');
  const [productFilter, setProductFilter] = useState<string>(ALL);
  const [showStockIn, setShowStockIn] = useState(false);
  const [showStockOut, setShowStockOut] = useState(false);
  const [batchStatus, setBatchStatus] = useState<BatchStatusFilter>('open');
  const [movementType, setMovementType] = useState<InventoryMovementType | typeof ALL>(ALL);

  const {
    options: productOptions,
    onQueryChange,
    loading: productsLoading,
  } = useProductOptions(shopUid, 'all', productFilter);
  // The batches query is cheap and always carries viewer_role, so it decides
  // whether the write controls render even while the movements tab is open.
  const roleProbe = useInventoryBatches(shopUid, { limit: 1 });
  const role = roleProbe.data?.viewer_role;
  const canManage = role === 'owner' || role === 'manager';

  const productUid = productFilter === ALL ? undefined : productFilter;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-10 items-stretch rounded-lg border border-edge-strong bg-inset p-1">
          {(canManage
            ? (['batches', 'movements', 'returns'] as const)
            : (['batches', 'movements'] as const)
          ).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={cn(
                'cursor-pointer rounded-md px-3.5 text-sm font-medium transition-colors',
                tab === value
                  ? 'bg-elevated text-text-primary shadow-sm'
                  : 'text-text-muted hover:text-text-secondary',
              )}
            >
              {t(`tabs.${value}`)}
            </button>
          ))}
        </div>

        {tab === 'batches' && (
          <div className="w-40">
            <Select
              size="sm"
              value={batchStatus}
              onChange={setBatchStatus}
              options={batchStatusOptions(t)}
            />
          </div>
        )}
        {tab === 'movements' && (
          <div className="w-44">
            <Select
              size="sm"
              value={movementType}
              onChange={setMovementType}
              options={movementTypeOptions(t)}
            />
          </div>
        )}

        <div className="min-w-56 flex-1">
          <Combobox
            value={productFilter}
            size="sm"
            onChange={setProductFilter}
            onQueryChange={onQueryChange}
            loading={productsLoading}
            options={[{ value: ALL, label: t('allProducts') }, ...productOptions]}
            placeholder={t('filterByProduct')}
          />
        </div>

        {canManage && (
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" onClick={() => setShowStockOut(true)}>
              {t('stockOut')}
            </Button>
            <Button variant="primary" size="lg" onClick={() => setShowStockIn(true)}>
              {t('stockIn')}
            </Button>
          </div>
        )}
      </div>

      {tab === 'batches' ? (
        <BatchesPanel
          key={`batches-${productFilter}-${batchStatus}`}
          shopUid={shopUid}
          productUid={productUid}
          status={batchStatus}
          canManage={canManage}
        />
      ) : tab === 'movements' ? (
        <MovementsPanel
          key={`movements-${productFilter}-${movementType}`}
          shopUid={shopUid}
          productUid={productUid}
          type={movementType}
        />
      ) : (
        <SupplierReturnsPanel
          key={`returns-${productFilter}`}
          shopUid={shopUid}
          productUid={productUid}
        />
      )}

      <Modal
        open={showStockIn}
        onClose={() => setShowStockIn(false)}
        title={t('stockIn')}
        size="lg"
      >
        <StockInForm
          shopUid={shopUid}
          initialProductUid={productUid}
          onDone={() => setShowStockIn(false)}
        />
      </Modal>

      <Modal
        open={showStockOut}
        onClose={() => setShowStockOut(false)}
        title={t('stockOut')}
        size="md"
      >
        <StockOutForm
          shopUid={shopUid}
          initialProductUid={productUid}
          onDone={() => setShowStockOut(false)}
        />
      </Modal>
    </div>
  );
}

function BatchesPanel({
  shopUid,
  productUid,
  status,
  canManage,
}: {
  shopUid: string;
  productUid?: string;
  status: BatchStatusFilter;
  canManage: boolean;
}) {
  const { t } = useTranslation('inventory');
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const { data, isLoading, isError } = useInventoryBatches(shopUid, {
    productUid,
    status,
    page,
    limit: PAGE_SIZE,
  });
  useClampPage(data?.meta, setPage);
  const showCost = canManage;

  return (
    <div className="flex flex-col gap-4">
      {isError ? (
        <p className="text-sm text-rose-400">{t('batches.loadError')}</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.batches.length === 0 ? (
        <EmptySection title={t('batches.emptyTitle')} description={t('batches.emptyDescription')} />
      ) : (
        <>
          <p className="text-xs text-text-muted">{t('batches.explainer')}</p>
          <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
            <table className="w-full min-w-200 text-left text-sm">
              <thead>
                <tr className="border-b border-edge-strong text-xs text-text-muted">
                  <th className="px-4 py-3 font-medium">{t('columns.product')}</th>
                  <th className="px-4 py-3 font-medium">{t('columns.received')}</th>
                  <th className="px-4 py-3 font-medium">{t('columns.remaining')}</th>
                  {showCost && <th className="px-4 py-3 font-medium">{t('columns.unitCost')}</th>}
                  {showCost && <th className="px-4 py-3 font-medium">{t('columns.totalCost')}</th>}
                  <th className="px-4 py-3 font-medium">{t('columns.minPrice')}</th>
                  <th className="px-4 py-3 font-medium">{t('columns.bought')}</th>
                  <th className="px-4 py-3 font-medium">
                    <span className="sr-only">{t('common:actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.batches.map((batch) => {
                  const depleted = Number(batch.remaining_quantity) === 0;
                  return (
                    <tr
                      key={batch.uid}
                      onClick={() => void navigate(batchPath(batch.uid))}
                      className="cursor-pointer border-b border-edge-strong last:border-0"
                    >
                      <td className="px-4 py-3">
                        <Link
                          to={batchPath(batch.uid)}
                          onClick={(event) => event.stopPropagation()}
                          className="font-medium text-text-secondary hover:text-text-primary"
                        >
                          {batch.product.name}
                        </Link>
                        {batch.product.sku && (
                          <p className="text-xs text-text-muted">{batch.product.sku}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                        {formatNumber(batch.quantity)} {batch.product.unit}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {depleted ? (
                          <StatusPill label={t('status.depleted')} tone="negative" />
                        ) : (
                          <span className="font-medium text-text-primary">
                            {formatNumber(batch.remaining_quantity)} {batch.product.unit}
                          </span>
                        )}
                      </td>
                      {showCost && (
                        <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                          {batch.unit_cost ? formatCurrency(batch.unit_cost) : '—'}
                        </td>
                      )}
                      {showCost && (
                        <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                          {batch.total_cost ? formatCurrency(batch.total_cost) : '—'}
                        </td>
                      )}
                      <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                        {batch.min_price ? formatCurrency(batch.min_price) : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                        <p>{formatDate(batch.purchased_at)}</p>
                        {batch.supplier_name && (
                          <p className="text-xs text-text-muted">{batch.supplier_name}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <ChevronRightIcon className="ml-auto h-4 w-4 text-text-faint" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

export function MovementsPanel({
  shopUid,
  productUid,
  batchUid,
  type: controlledType,
}: {
  shopUid: string;
  productUid?: string;
  /** Scope to one batch: the product column is then redundant and hidden. */
  batchUid?: string;
  /** Set when the page's toolbar owns the type filter; otherwise it renders its own. */
  type?: InventoryMovementType | typeof ALL;
}) {
  const { t } = useTranslation('inventory');
  const [ownType, setOwnType] = useState<InventoryMovementType | typeof ALL>(ALL);
  const type = controlledType ?? ownType;
  const [page, setPage] = useState(1);
  const showProduct = !batchUid;
  const { data, isLoading, isError } = useInventoryMovements(shopUid, {
    productUid,
    batchUid,
    type: type === ALL ? undefined : type,
    page,
    limit: PAGE_SIZE,
  });

  return (
    <div className="flex flex-col gap-4">
      {controlledType === undefined && (
        <div className="w-44">
          <Select
            size="sm"
            value={type}
            onChange={(value) => {
              setOwnType(value);
              setPage(1);
            }}
            options={movementTypeOptions(t)}
          />
        </div>
      )}

      {isError ? (
        <p className="text-sm text-rose-400">{t('movements.loadError')}</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.movements.length === 0 ? (
        <EmptySection
          title={t('movements.emptyTitle')}
          description={t('movements.emptyDescription')}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
            <table className="w-full min-w-200 text-left text-sm">
              <thead>
                <tr className="border-b border-edge-strong text-xs text-text-muted">
                  <th className="px-4 py-3 font-medium">{t('columns.when')}</th>
                  {showProduct && <th className="px-4 py-3 font-medium">{t('columns.product')}</th>}
                  <th className="px-4 py-3 font-medium">{t('columns.type')}</th>
                  <th className="px-4 py-3 font-medium">{t('columns.change')}</th>
                  <th className="px-4 py-3 font-medium">{t('columns.batchBalance')}</th>
                  <th className="px-4 py-3 font-medium">{t('common:note')}</th>
                  <th className="px-4 py-3 font-medium">{t('columns.by')}</th>
                </tr>
              </thead>
              <tbody>
                {data.movements.map((movement) => {
                  const negative = movement.quantity_change < 0;
                  return (
                    <tr key={movement.uid} className="border-b border-edge-strong last:border-0">
                      <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                        {formatDateTime(movement.created_at)}
                      </td>
                      {showProduct && (
                        <td className="px-4 py-3 font-medium text-text-secondary">
                          {movement.product.name}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <StatusPill
                          label={t(`movement.${movement.type}`)}
                          tone={MOVEMENT_TONES[movement.type]}
                        />
                      </td>
                      <td
                        className={cn(
                          'px-4 py-3 font-medium whitespace-nowrap',
                          negative ? 'text-rose-400' : 'text-emerald-400',
                        )}
                      >
                        {negative
                          ? formatNumber(movement.quantity_change)
                          : `+${formatNumber(movement.quantity_change)}`}{' '}
                        {movement.product.unit}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                        {movement.balance_after} {movement.product.unit}
                      </td>
                      <td
                        className="max-w-64 truncate px-4 py-3 text-text-muted"
                        title={movement.note ?? ''}
                      >
                        {movement.note ?? '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                        {movement.created_by_name}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

type PriceMode = 'unit' | 'total';

interface BatchCost {
  quantity: number;
  mode: PriceMode;
  /** The goods price for the whole quantity. */
  goods: string;
  /** Goods price per unit (rounded for display when entered as a total). */
  unitCost: string;
  /** Carry + other costs for the whole batch. */
  extras: string;
  total: string;
  /** Batch total ÷ quantity, rounded up to the cent. */
  perUnit: string;
}

/**
 * The batch's cost, worked out the way the backend books it: goods (per unit
 * × quantity, or the total as entered) + carry + other. Per unit rounds up to
 * the cent so selling at that price never loses money. Whole cents throughout
 * to avoid float drift. Null until quantity and price are filled in.
 */
function batchPath(batchUid: string): string {
  return `/dashboard/inventory/batches/${batchUid}`;
}

function batchCostOf(
  quantity: string,
  price: string,
  mode: PriceMode,
  carryCost: string,
  otherCost: string,
): BatchCost | null {
  const qty = Number(quantity);
  if (!(qty > 0) || price === '') return null;
  const cents = (value: string) => Math.round(Number(value || 0) * 100);
  const toMoney = (value: number) => (value / 100).toFixed(2);
  const goods = mode === 'unit' ? qty * cents(price) : cents(price);
  const extras = cents(carryCost) + cents(otherCost);
  const total = goods + extras;
  return {
    quantity: qty,
    mode,
    goods: toMoney(goods),
    unitCost: toMoney(Math.round(goods / qty)),
    extras: toMoney(extras),
    total: toMoney(total),
    perUnit: toMoney(Math.ceil(total / qty)),
  };
}

function StockInForm({
  shopUid,
  initialProductUid,
  onDone,
}: {
  shopUid: string;
  initialProductUid?: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('inventory');
  const stockIn = useStockIn();
  const fieldErrors = toFieldErrors(stockIn.error);

  const [productUid, setProductUid] = useState(initialProductUid ?? '');
  // A product typed but not yet in the catalogue: created with the stock-in.
  const [newProductName, setNewProductName] = useState<string | null>(null);
  const isNewProduct = productUid === NEW_PRODUCT && newProductName !== null;
  const { options, onQueryChange, loading } = useProductOptions(
    shopUid,
    'active',
    isNewProduct ? '' : productUid,
  );
  const productOptions = isNewProduct
    ? [{ value: NEW_PRODUCT, label: newProductName, meta: t('stockInForm.newProduct') }, ...options]
    : options;
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [priceMode, setPriceMode] = useState<PriceMode>('unit');
  const [carryCost, setCarryCost] = useState('');
  const [otherCost, setOtherCost] = useState('');
  // null = follow the computed cost per unit; a string = the user's own price.
  const [minPriceEdited, setMinPriceEdited] = useState<string | null>(null);
  const [purchasedAt, setPurchasedAt] = useState(todayIsoDate());

  const cost = batchCostOf(quantity, price, priceMode, carryCost, otherCost);
  const costPerUnit = cost?.perUnit ?? null;
  const minPrice = minPriceEdited ?? costPerUnit ?? '';
  const belowCost =
    minPriceEdited !== null && costPerUnit !== null && Number(minPrice) < Number(costPerUnit);
  const [salePrice, setSalePrice] = useState('');
  const belowMin = salePrice !== '' && minPrice !== '' && Number(salePrice) < Number(minPrice);
  const [note, setNote] = useState('');
  const [supplierName, setSupplierName] = useState('');
  // Set once the stock-in succeeds: the form gives way to the batch's QR code.
  const [created, setCreated] = useState<InventoryBatch | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    stockIn.mutate(
      {
        shopUid,
        ...(isNewProduct ? { product_name: newProductName } : { product_uid: productUid }),
        quantity,
        ...(priceMode === 'unit' ? { unit_cost: price } : { purchase_total: price }),
        carry_cost: carryCost || undefined,
        other_cost: otherCost || undefined,
        min_price: minPrice || undefined,
        sale_price: salePrice || undefined,
        purchased_at: purchasedAt || undefined,
        supplier_name: supplierName.trim() || undefined,
        note: note || undefined,
      },
      {
        onSuccess: (response) => {
          if (!response.status) return;
          if (response.data) setCreated(response.data);
          else onDone();
        },
      },
    );
  };

  if (created) {
    return (
      <div className="flex flex-col gap-5">
        <div className="rounded-lg border border-edge-strong bg-inset px-4 py-3 text-sm">
          <p className="font-medium text-text-primary">
            {t('stockInForm.added', {
              quantity: created.quantity,
              unit: created.product.unit,
              name: created.product.name,
            })}
          </p>
          <p className="text-text-muted">{t('stockInForm.qrReady')}</p>
        </div>
        <BatchQrCard batch={created} />
        <div className="flex justify-end gap-2">
          <ButtonLink variant="secondary" size="lg" to={batchPath(created.uid)}>
            {t('stockInForm.openBatch')}
          </ButtonLink>
          <Button size="lg" onClick={onDone}>
            {t('stockInForm.done')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <Combobox
        label={t('columns.product')}
        required
        hint={t('stockInForm.productHint')}
        value={productUid}
        onChange={(value) => {
          setProductUid(value);
          if (value !== NEW_PRODUCT) setNewProductName(null);
        }}
        onCreate={(name) => {
          setNewProductName(name);
          setProductUid(NEW_PRODUCT);
        }}
        onQueryChange={onQueryChange}
        loading={loading}
        options={productOptions}
        placeholder={t('stockInForm.productPlaceholder')}
        error={fieldErrors.product_uid ?? fieldErrors.product_name}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <NumberField
          label={t('quantity')}
          required
          hint={t('stockInForm.quantityHint')}
          value={quantity}
          onChange={setQuantity}
          error={fieldErrors.quantity}
          integer
        />
        <NumberField
          label={priceMode === 'unit' ? t('columns.unitCost') : t('stockInForm.totalPrice')}
          required
          hint={
            priceMode === 'unit' ? t('stockInForm.unitCostHint') : t('stockInForm.totalPriceHint')
          }
          value={price}
          onChange={setPrice}
          error={fieldErrors.unit_cost ?? fieldErrors.purchase_total}
          aside={
            <span
              role="radiogroup"
              aria-label={t('stockInForm.priceEnteredAs')}
              className="flex rounded-md border border-edge-strong p-0.5 text-xs"
            >
              {(['unit', 'total'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={priceMode === mode}
                  onClick={(event) => {
                    event.preventDefault();
                    setPriceMode(mode);
                  }}
                  className={cn(
                    'rounded px-2 py-0.5',
                    priceMode === mode
                      ? 'bg-panel text-text-primary'
                      : 'text-text-muted hover:text-text-secondary',
                  )}
                >
                  {mode === 'unit' ? t('stockInForm.perUnit') : t('common:total')}
                </button>
              ))}
            </span>
          }
        />
        <NumberField
          label={t('batch.carryCost')}
          hint={t('stockInForm.carryCostHint')}
          value={carryCost}
          onChange={setCarryCost}
          error={fieldErrors.carry_cost}
        />
        <NumberField
          label={t('batch.otherCosts')}
          hint={t('stockInForm.otherCostsHint')}
          value={otherCost}
          onChange={setOtherCost}
          error={fieldErrors.other_cost}
        />
        {cost && (
          <dl className="grid gap-1.5 rounded-lg border border-edge-strong bg-inset px-4 py-3 text-sm sm:col-span-2">
            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">
                {t('stockInForm.batchTotal')}
                <span className="ml-1.5 text-xs">
                  (
                  {cost.mode === 'unit'
                    ? t('stockInForm.totalFormulaUnit', {
                        quantity: cost.quantity,
                        cost: formatCurrency(cost.unitCost),
                      })
                    : t('stockInForm.totalFormulaTotal', {
                        goods: formatCurrency(cost.goods),
                        quantity: cost.quantity,
                      })}
                  {Number(cost.extras) > 0 &&
                    ` ${t('stockInForm.extrasSuffix', { amount: formatCurrency(cost.extras) })}`}
                  )
                </span>
              </dt>
              <dd className="text-text-secondary tabular-nums">{formatCurrency(cost.total)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">
                {t('batch.costPerUnit')}
                <span className="ml-1.5 text-xs">
                  {t('stockInForm.perUnitFormula', { quantity: cost.quantity })}
                </span>
              </dt>
              <dd className="font-medium text-text-primary tabular-nums">
                {formatCurrency(cost.perUnit)}
              </dd>
            </div>
          </dl>
        )}
        <div className="flex flex-col gap-1.5">
          <NumberField
            label={t('stockInForm.minPrice')}
            hint={t('stockInForm.minPriceHint')}
            value={minPrice}
            onChange={(value) => setMinPriceEdited(value === '' ? null : value)}
            error={fieldErrors.min_price}
          />
          {costPerUnit !== null && (
            <p className={cn('text-xs', belowCost ? 'text-amber-500' : 'text-text-muted')}>
              {belowCost
                ? t('stockInForm.belowCost', { cost: formatCurrency(costPerUnit) })
                : minPriceEdited === null
                  ? t('stockInForm.setToCost')
                  : t('stockInForm.ownPrice')}
              {minPriceEdited !== null && (
                <button
                  type="button"
                  onClick={() => setMinPriceEdited(null)}
                  className="ml-2 cursor-pointer text-indigo-500 hover:underline"
                >
                  {t('stockInForm.useCost')}
                </button>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <NumberField
            label={t('stockInForm.salePrice')}
            hint={t('stockInForm.salePriceHint')}
            value={salePrice}
            onChange={setSalePrice}
            error={fieldErrors.sale_price}
          />
          {belowMin && (
            <p className="text-xs text-amber-500">
              {t('stockInForm.belowMin', { min: formatCurrency(minPrice) })}
            </p>
          )}
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <FieldLabel hint={t('stockInForm.purchaseDateHint')}>
            {t('stockInForm.purchaseDate')}
          </FieldLabel>
          <input
            type="date"
            value={purchasedAt}
            max={todayIsoDate()}
            onChange={(event) => setPurchasedAt(event.target.value)}
            className={INPUT_CLASSES}
          />
          <FieldError message={fieldErrors.purchased_at} />
        </label>
        <TextField
          label={t('supplier')}
          value={supplierName}
          onChange={setSupplierName}
          error={fieldErrors.supplier_name}
          placeholder={t('stockInForm.supplierPlaceholder')}
        />
      </div>

      <TextField
        label={t('common:note')}
        value={note}
        onChange={setNote}
        error={fieldErrors.note}
      />

      <Button
        type="submit"
        size="lg"
        isLoading={stockIn.isPending}
        loadingText={t('common:saving')}
        disabled={!productUid}
        className="mt-1 self-end"
      >
        {t('stockInForm.submit')}
      </Button>
    </form>
  );
}

function StockOutForm({
  shopUid,
  initialProductUid,
  onDone,
}: {
  shopUid: string;
  initialProductUid?: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('inventory');
  const stockOut = useStockOut();
  const fieldErrors = toFieldErrors(stockOut.error);

  const [productUid, setProductUid] = useState(initialProductUid ?? '');
  const { options, products, onQueryChange, loading } = useProductOptions(
    shopUid,
    'all',
    productUid,
  );
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');

  const selected = products.find((product) => product.uid === productUid);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    stockOut.mutate(
      { shopUid, product_uid: productUid, quantity, note },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <p className="text-sm text-text-muted">{t('stockOutForm.intro')}</p>
      <Combobox
        label={t('columns.product')}
        required
        value={productUid}
        onChange={setProductUid}
        onQueryChange={onQueryChange}
        loading={loading}
        options={options}
        placeholder={t('stockOutForm.productPlaceholder')}
        error={fieldErrors.product_uid}
      />
      {selected && (
        <p className="-mt-3 text-xs text-text-muted">
          {t('stockOutForm.inStock', { quantity: selected.stock_quantity, unit: selected.unit })}
        </p>
      )}
      <NumberField
        label={t('quantity')}
        required
        value={quantity}
        onChange={setQuantity}
        error={fieldErrors.quantity}
        integer
      />
      <TextField
        label={t('reason')}
        required
        value={note}
        onChange={setNote}
        error={fieldErrors.note}
        placeholder={t('stockOutForm.reasonPlaceholder')}
      />
      <Button
        type="submit"
        size="lg"
        variant="danger"
        isLoading={stockOut.isPending}
        loadingText={t('common:saving')}
        disabled={!productUid}
        className="mt-1 self-end"
      >
        {t('stockOutForm.submit')}
      </Button>
    </form>
  );
}

export function AdjustBatchForm({
  shopUid,
  batch,
  onDone,
}: {
  shopUid: string;
  batch: InventoryBatch;
  onDone: () => void;
}) {
  const { t } = useTranslation('inventory');
  const adjust = useAdjustBatch();
  const fieldErrors = toFieldErrors(adjust.error);
  const [direction, setDirection] = useState<'remove' | 'add'>('remove');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    adjust.mutate(
      {
        shopUid,
        batchUid: batch.uid,
        quantity_change: direction === 'remove' ? `-${quantity}` : quantity,
        note,
      },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="rounded-lg border border-edge-strong bg-inset px-4 py-3 text-sm">
        <p className="font-medium text-text-secondary">{batch.product.name}</p>
        <p className="text-text-muted">
          {t('adjustForm.summary', {
            date: formatDate(batch.purchased_at),
            remaining: batch.remaining_quantity,
            quantity: batch.quantity,
            unit: batch.product.unit,
          })}
        </p>
      </div>

      <Select
        label={t('adjustForm.correction')}
        value={direction}
        onChange={setDirection}
        options={[
          {
            value: 'remove',
            label: t('adjustForm.remove'),
            description: t('adjustForm.removeDescription'),
          },
          {
            value: 'add',
            label: t('adjustForm.add'),
            description: t('adjustForm.addDescription'),
          },
        ]}
      />
      <NumberField
        label={t('quantity')}
        required
        value={quantity}
        onChange={setQuantity}
        error={fieldErrors.quantity_change}
        integer
      />
      <TextField
        label={t('reason')}
        required
        value={note}
        onChange={setNote}
        error={fieldErrors.note}
        placeholder={t('adjustForm.reasonPlaceholder')}
      />
      <Button
        type="submit"
        size="lg"
        isLoading={adjust.isPending}
        loadingText={t('common:saving')}
        className="mt-1 self-end"
      >
        {t('adjustForm.submit')}
      </Button>
    </form>
  );
}

function SupplierReturnsPanel({ shopUid, productUid }: { shopUid: string; productUid?: string }) {
  const { t } = useTranslation('inventory');
  const [page, setPage] = useState(1);
  const { data, isLoading, isError } = usePurchaseReturns(shopUid, {
    productUid,
    page,
    limit: PAGE_SIZE,
  });

  if (isError) return <p className="text-sm text-rose-400">{t('returns.loadError')}</p>;
  if (isLoading && !data) return <TableSkeleton />;
  if (!data || data.returns.length === 0) {
    return (
      <EmptySection title={t('returns.emptyTitle')} description={t('returns.emptyDescription')} />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        {t('returns.count', { count: data.meta.total })} ·{' '}
        <span className="font-medium text-text-secondary">
          {t('returns.refunded', { amount: formatCurrency(data.total_refunded) })}
        </span>
      </p>
      <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
        <table className="w-full min-w-200 text-left text-sm">
          <thead>
            <tr className="border-b border-edge-strong text-xs text-text-muted">
              <th className="px-4 py-3 font-medium">{t('columns.when')}</th>
              <th className="px-4 py-3 font-medium">{t('columns.product')}</th>
              <th className="px-4 py-3 font-medium">{t('supplier')}</th>
              <th className="px-4 py-3 font-medium">{t('returns.qty')}</th>
              <th className="px-4 py-3 font-medium">{t('returns.refund')}</th>
              <th className="px-4 py-3 font-medium">{t('reason')}</th>
              <th className="px-4 py-3 font-medium">{t('columns.by')}</th>
            </tr>
          </thead>
          <tbody>
            {data.returns.map((item) => (
              <tr key={item.uid} className="border-b border-edge-strong last:border-0">
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {formatDateTime(item.returned_at)}
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium text-text-secondary">{item.product.name}</p>
                  <p className="text-xs text-text-muted">
                    {t('batchOf', { date: formatDate(item.batch_purchased_at) })}
                  </p>
                </td>
                <td className="px-4 py-3 text-text-secondary">{item.supplier_name ?? '—'}</td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {formatNumber(item.quantity)} {item.product.unit}
                </td>
                <td className="px-4 py-3 font-medium whitespace-nowrap text-text-primary">
                  {formatCurrency(item.refund_amount)}
                </td>
                <td
                  className="max-w-64 truncate px-4 py-3 text-text-muted"
                  title={item.reason ?? ''}
                >
                  {item.reason ?? '—'}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {item.processed_by_name}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination meta={data.meta} onPageChange={setPage} />
    </div>
  );
}

export function SupplierReturnForm({
  shopUid,
  batch,
  onDone,
}: {
  shopUid: string;
  batch: InventoryBatch;
  onDone: () => void;
}) {
  const { t } = useTranslation('inventory');
  const returnToSupplier = useReturnToSupplier();
  const fieldErrors = toFieldErrors(returnToSupplier.error);
  const [quantity, setQuantity] = useState('');
  const [refund, setRefund] = useState('');
  const [reason, setReason] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    returnToSupplier.mutate(
      {
        shopUid,
        batch_uid: batch.uid,
        quantity,
        refund_amount: refund || undefined,
        reason: reason.trim() || undefined,
      },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="rounded-lg border border-edge-strong bg-inset px-4 py-3 text-sm">
        <p className="font-medium text-text-secondary">{batch.product.name}</p>
        <p className="text-text-muted">
          {t('returnForm.summary', {
            date: formatDate(batch.purchased_at),
            remaining: batch.remaining_quantity,
            unit: batch.product.unit,
          })}
          {batch.supplier_name
            ? ` · ${t('batch.fromSupplier', { supplier: batch.supplier_name })}`
            : ''}
          {batch.unit_cost
            ? ` · ${t('returnForm.boughtAt', { cost: formatCurrency(batch.unit_cost) })}`
            : ''}
        </p>
      </div>
      <NumberField
        label={t('returnForm.quantity')}
        required
        value={quantity}
        onChange={setQuantity}
        error={fieldErrors.quantity}
        integer
        max={String(batch.remaining_quantity)}
      />
      <NumberField
        label={t('returnForm.refund')}
        hint={t('returnForm.refundHint')}
        value={refund}
        onChange={setRefund}
        error={fieldErrors.refund_amount}
      />
      <TextField
        label={t('reason')}
        value={reason}
        onChange={setReason}
        error={fieldErrors.reason}
      />
      <Button
        type="submit"
        size="lg"
        variant="danger"
        isLoading={returnToSupplier.isPending}
        loadingText={t('common:saving')}
        className="mt-1 self-end"
      >
        {t('returnForm.submit')}
      </Button>
    </form>
  );
}
