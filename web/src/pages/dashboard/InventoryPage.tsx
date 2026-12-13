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
import { formatCurrency, formatDate, formatDateTime, todayIsoDate } from '@lib/format';
import { useClampPage } from '@lib/useClampPage';
import { useAuthStore } from '@stores/auth';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

const PAGE_SIZE = 10;
const ALL = 'all';
/** Combobox value for a product typed in the stock-in form but not yet created. */
const NEW_PRODUCT = '__new__';

const BATCH_STATUS_OPTIONS: SelectOption<BatchStatusFilter>[] = [
  { value: 'open', label: 'In stock' },
  { value: 'depleted', label: 'Depleted' },
  { value: 'all', label: 'All batches' },
];

const MOVEMENT_LABELS: Record<InventoryMovementType, { label: string; tone: StatusTone }> = {
  purchase: { label: 'Stock in', tone: 'positive' },
  sale: { label: 'Sale', tone: 'neutral' },
  sale_return: { label: 'Sale return', tone: 'positive' },
  purchase_return: { label: 'Purchase return', tone: 'negative' },
  adjustment: { label: 'Adjustment', tone: 'neutral' },
};

const MOVEMENT_TYPE_OPTIONS: SelectOption<InventoryMovementType | typeof ALL>[] = [
  { value: ALL, label: 'All types' },
  ...(Object.keys(MOVEMENT_LABELS) as InventoryMovementType[]).map((type) => ({
    value: type,
    label: MOVEMENT_LABELS[type].label,
  })),
];

type Tab = 'batches' | 'movements' | 'returns';

const TAB_LABELS: Record<Tab, string> = {
  batches: 'Batches',
  movements: 'Movements',
  returns: 'Supplier returns',
};

export function InventoryPage() {
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Inventory"
        description="Stock on hand by batch, and every movement in and out."
      />
      {activeShopUid ? (
        <InventorySection shopUid={activeShopUid} />
      ) : (
        <EmptySection
          title="No active shop"
          description="Select a shop from the switcher to manage its inventory."
        />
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
    meta: `${product.stock_quantity} ${product.unit}`,
  }));
  return {
    options,
    products: picker.products,
    onQueryChange: picker.onQueryChange,
    loading: picker.isFetching,
  };
}

function InventorySection({ shopUid }: { shopUid: string }) {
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
              {TAB_LABELS[value]}
            </button>
          ))}
        </div>

        {tab === 'batches' && (
          <div className="w-40">
            <Select
              size="sm"
              value={batchStatus}
              onChange={setBatchStatus}
              options={BATCH_STATUS_OPTIONS}
            />
          </div>
        )}
        {tab === 'movements' && (
          <div className="w-44">
            <Select
              size="sm"
              value={movementType}
              onChange={setMovementType}
              options={MOVEMENT_TYPE_OPTIONS}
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
            options={[{ value: ALL, label: 'All products' }, ...productOptions]}
            placeholder="Filter by product…"
          />
        </div>

        {canManage && (
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" onClick={() => setShowStockOut(true)}>
              Stock out
            </Button>
            <Button variant="primary" size="lg" onClick={() => setShowStockIn(true)}>
              Stock in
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

      <Modal open={showStockIn} onClose={() => setShowStockIn(false)} title="Stock in" size="lg">
        <StockInForm
          shopUid={shopUid}
          initialProductUid={productUid}
          onDone={() => setShowStockIn(false)}
        />
      </Modal>

      <Modal open={showStockOut} onClose={() => setShowStockOut(false)} title="Stock out" size="md">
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
        <p className="text-sm text-rose-400">Unable to load batches.</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.batches.length === 0 ? (
        <EmptySection
          title="No batches found"
          description="Stock in a product to create its first batch."
        />
      ) : (
        <>
          <p className="text-xs text-text-muted">
            Each stock-in is a separate batch with its own cost, so a product bought twice shows
            twice. Sales use the oldest batch first. A product&apos;s total stock is on the Products
            page.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
            <table className="w-full min-w-200 text-left text-sm">
              <thead>
                <tr className="border-b border-edge-strong text-xs text-text-muted">
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 font-medium">Received</th>
                  <th className="px-4 py-3 font-medium">Remaining</th>
                  {showCost && <th className="px-4 py-3 font-medium">Unit cost</th>}
                  {showCost && <th className="px-4 py-3 font-medium">Total cost</th>}
                  <th className="px-4 py-3 font-medium">Min. price</th>
                  <th className="px-4 py-3 font-medium">Bought</th>
                  <th className="px-4 py-3 font-medium">
                    <span className="sr-only">Actions</span>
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
                        {batch.quantity} {batch.product.unit}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {depleted ? (
                          <StatusPill label="Depleted" tone="negative" />
                        ) : (
                          <span className="font-medium text-text-primary">
                            {batch.remaining_quantity} {batch.product.unit}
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
            options={MOVEMENT_TYPE_OPTIONS}
          />
        </div>
      )}

      {isError ? (
        <p className="text-sm text-rose-400">Unable to load movements.</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.movements.length === 0 ? (
        <EmptySection title="No movements yet" description="Stock changes will appear here." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
            <table className="w-full min-w-200 text-left text-sm">
              <thead>
                <tr className="border-b border-edge-strong text-xs text-text-muted">
                  <th className="px-4 py-3 font-medium">When</th>
                  {showProduct && <th className="px-4 py-3 font-medium">Product</th>}
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Change</th>
                  <th className="px-4 py-3 font-medium">Batch balance</th>
                  <th className="px-4 py-3 font-medium">Note</th>
                  <th className="px-4 py-3 font-medium">By</th>
                </tr>
              </thead>
              <tbody>
                {data.movements.map((movement) => {
                  const negative = movement.quantity_change < 0;
                  const meta = MOVEMENT_LABELS[movement.type];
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
                        <StatusPill label={meta.label} tone={meta.tone} />
                      </td>
                      <td
                        className={cn(
                          'px-4 py-3 font-medium whitespace-nowrap',
                          negative ? 'text-rose-400' : 'text-emerald-400',
                        )}
                      >
                        {negative ? movement.quantity_change : `+${movement.quantity_change}`}{' '}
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
    ? [{ value: NEW_PRODUCT, label: newProductName, meta: 'New product' }, ...options]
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
            {created.quantity} {created.product.unit} of {created.product.name} added
          </p>
          <p className="text-text-muted">This batch&apos;s QR code is ready to print.</p>
        </div>
        <BatchQrCard batch={created} />
        <div className="flex justify-end gap-2">
          <ButtonLink variant="secondary" size="lg" to={batchPath(created.uid)}>
            Open batch
          </ButtonLink>
          <Button size="lg" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <Combobox
        label="Product"
        required
        hint="Pick a product, or type a new name to create it with this stock. Details like unit and SKU can be edited later on the Products page."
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
        placeholder="Search or type a new product…"
        error={fieldErrors.product_uid ?? fieldErrors.product_name}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <NumberField
          label="Quantity"
          required
          hint="How many units arrived in this batch."
          value={quantity}
          onChange={setQuantity}
          error={fieldErrors.quantity}
          integer
        />
        <NumberField
          label={priceMode === 'unit' ? 'Unit cost' : 'Total price'}
          required
          hint={
            priceMode === 'unit'
              ? 'What the shop paid for one unit.'
              : 'What the shop paid for the whole quantity. It is split evenly per unit.'
          }
          value={price}
          onChange={setPrice}
          error={fieldErrors.unit_cost ?? fieldErrors.purchase_total}
          aside={
            <span
              role="radiogroup"
              aria-label="Price entered as"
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
                  {mode === 'unit' ? 'Per unit' : 'Total'}
                </button>
              ))}
            </span>
          }
        />
        <NumberField
          label="Carry cost"
          hint="Freight and handling for the whole batch, on top of the unit cost."
          value={carryCost}
          onChange={setCarryCost}
          error={fieldErrors.carry_cost}
        />
        <NumberField
          label="Other costs"
          hint="Optional. Shop rent, labour, packaging or any other cost for this whole batch. Counted in cost of goods, not refunded on a supplier return."
          value={otherCost}
          onChange={setOtherCost}
          error={fieldErrors.other_cost}
        />
        {cost && (
          <dl className="grid gap-1.5 rounded-lg border border-edge-strong bg-inset px-4 py-3 text-sm sm:col-span-2">
            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">
                Batch total
                <span className="ml-1.5 text-xs">
                  (
                  {cost.mode === 'unit'
                    ? `${cost.quantity} × ${formatCurrency(cost.unitCost)}`
                    : `${formatCurrency(cost.goods)} for ${cost.quantity}`}
                  {Number(cost.extras) > 0 && ` + ${formatCurrency(cost.extras)} carry & other`})
                </span>
              </dt>
              <dd className="text-text-secondary tabular-nums">{formatCurrency(cost.total)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">
                Cost per unit
                <span className="ml-1.5 text-xs">(batch total ÷ {cost.quantity})</span>
              </dt>
              <dd className="font-medium text-text-primary tabular-nums">
                {formatCurrency(cost.perUnit)}
              </dd>
            </div>
          </dl>
        )}
        <div className="flex flex-col gap-1.5">
          <NumberField
            label="Minimum price (per unit)"
            hint="Lowest sale price for stock from this batch. Filled in with the cost per unit; raise it to add your margin."
            value={minPrice}
            onChange={(value) => setMinPriceEdited(value === '' ? null : value)}
            error={fieldErrors.min_price}
          />
          {costPerUnit !== null && (
            <p className={cn('text-xs', belowCost ? 'text-amber-500' : 'text-text-muted')}>
              {belowCost
                ? `Below the cost per unit (${formatCurrency(costPerUnit)}).`
                : minPriceEdited === null
                  ? 'Set to the cost per unit. Raise it to add your margin.'
                  : 'Your own price.'}
              {minPriceEdited !== null && (
                <button
                  type="button"
                  onClick={() => setMinPriceEdited(null)}
                  className="ml-2 cursor-pointer text-indigo-500 hover:underline"
                >
                  Use cost
                </button>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <NumberField
            label="Sale price (per unit)"
            hint="Optional. What you usually sell this batch for. Scanning the batch's QR code at checkout adds it to the sale at this price."
            value={salePrice}
            onChange={setSalePrice}
            error={fieldErrors.sale_price}
          />
          {belowMin && (
            <p className="text-xs text-amber-500">
              Below the minimum price ({formatCurrency(minPrice)}).
            </p>
          )}
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <FieldLabel hint="When the stock was bought. Older batches are sold first.">
            Purchase date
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
          label="Supplier"
          value={supplierName}
          onChange={setSupplierName}
          error={fieldErrors.supplier_name}
          placeholder="Optional — who you bought from"
        />
      </div>

      <TextField label="Note" value={note} onChange={setNote} error={fieldErrors.note} />

      <Button
        type="submit"
        size="lg"
        isLoading={stockIn.isPending}
        loadingText="Saving…"
        disabled={!productUid}
        className="mt-1 self-end"
      >
        Add stock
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
      <p className="text-sm text-text-muted">
        Removes stock for damage, loss or expiry. The oldest batches are used up first.
      </p>
      <Combobox
        label="Product"
        required
        value={productUid}
        onChange={setProductUid}
        onQueryChange={onQueryChange}
        loading={loading}
        options={options}
        placeholder="Search for a product…"
        error={fieldErrors.product_uid}
      />
      {selected && (
        <p className="-mt-3 text-xs text-text-muted">
          In stock: {selected.stock_quantity} {selected.unit}
        </p>
      )}
      <NumberField
        label="Quantity"
        required
        value={quantity}
        onChange={setQuantity}
        error={fieldErrors.quantity}
        integer
      />
      <TextField
        label="Reason"
        required
        value={note}
        onChange={setNote}
        error={fieldErrors.note}
        placeholder="Damaged, expired, lost…"
      />
      <Button
        type="submit"
        size="lg"
        variant="danger"
        isLoading={stockOut.isPending}
        loadingText="Saving…"
        disabled={!productUid}
        className="mt-1 self-end"
      >
        Remove stock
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
          Batch of {formatDate(batch.purchased_at)} · {batch.remaining_quantity} of {batch.quantity}{' '}
          {batch.product.unit} remaining
        </p>
      </div>

      <Select
        label="Correction"
        value={direction}
        onChange={setDirection}
        options={[
          { value: 'remove', label: 'Remove stock', description: 'Counted less than recorded' },
          {
            value: 'add',
            label: 'Add back stock',
            description: 'Undo an earlier removal — up to what the batch was received with',
          },
        ]}
      />
      <NumberField
        label="Quantity"
        required
        value={quantity}
        onChange={setQuantity}
        error={fieldErrors.quantity_change}
        integer
      />
      <TextField
        label="Reason"
        required
        value={note}
        onChange={setNote}
        error={fieldErrors.note}
        placeholder="Stock count correction…"
      />
      <Button
        type="submit"
        size="lg"
        isLoading={adjust.isPending}
        loadingText="Saving…"
        className="mt-1 self-end"
      >
        Save adjustment
      </Button>
    </form>
  );
}

function SupplierReturnsPanel({ shopUid, productUid }: { shopUid: string; productUid?: string }) {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError } = usePurchaseReturns(shopUid, {
    productUid,
    page,
    limit: PAGE_SIZE,
  });

  if (isError) return <p className="text-sm text-rose-400">Unable to load supplier returns.</p>;
  if (isLoading && !data) return <TableSkeleton />;
  if (!data || data.returns.length === 0) {
    return (
      <EmptySection
        title="No supplier returns"
        description="Open a batch and use Return to supplier to send stock back."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        {data.meta.total} {data.meta.total === 1 ? 'return' : 'returns'} ·{' '}
        <span className="font-medium text-text-secondary">
          {formatCurrency(data.total_refunded)}
        </span>{' '}
        refunded by suppliers
      </p>
      <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
        <table className="w-full min-w-200 text-left text-sm">
          <thead>
            <tr className="border-b border-edge-strong text-xs text-text-muted">
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Supplier</th>
              <th className="px-4 py-3 font-medium">Qty</th>
              <th className="px-4 py-3 font-medium">Refund</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">By</th>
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
                    Batch of {formatDate(item.batch_purchased_at)}
                  </p>
                </td>
                <td className="px-4 py-3 text-text-secondary">{item.supplier_name ?? '—'}</td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {item.quantity} {item.product.unit}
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
          Batch of {formatDate(batch.purchased_at)}
          {batch.supplier_name ? ` from ${batch.supplier_name}` : ''} · {batch.remaining_quantity}{' '}
          {batch.product.unit} on hand
          {batch.unit_cost ? ` · bought at ${formatCurrency(batch.unit_cost)}` : ''}
        </p>
      </div>
      <NumberField
        label="Quantity to return"
        required
        value={quantity}
        onChange={setQuantity}
        error={fieldErrors.quantity}
        integer
        max={String(batch.remaining_quantity)}
      />
      <NumberField
        label="Refund from supplier"
        hint="Leave blank to record the full cost of these units, freight share included. It can't be more than that."
        value={refund}
        onChange={setRefund}
        error={fieldErrors.refund_amount}
      />
      <TextField label="Reason" value={reason} onChange={setReason} error={fieldErrors.reason} />
      <Button
        type="submit"
        size="lg"
        variant="danger"
        isLoading={returnToSupplier.isPending}
        loadingText="Saving…"
        className="mt-1 self-end"
      >
        Return stock
      </Button>
    </form>
  );
}
