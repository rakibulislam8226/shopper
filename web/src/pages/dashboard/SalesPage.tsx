import { fetchInventoryBatch, type InventoryBatch, useInventoryBatches } from '@api/inventory';
import { type Product, useProductPicker } from '@api/products';
import { type CheckoutItem, type Sale, useCheckout, useReturnSale, useSales } from '@api/sales';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { QrCameraScanner } from '@components/sales/QrCameraScanner';
import { Button } from '@components/ui/Button';
import { Combobox } from '@components/ui/Combobox';
import { FieldLabel } from '@components/ui/FieldLabel';
import { INPUT_CLASSES, NumberField, TextField } from '@components/ui/FormFields';
import { CloseIcon } from '@components/ui/icons';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { Select, type SelectOption } from '@components/ui/Select';
import { TableSkeleton } from '@components/ui/Skeleton';
import { StatusPill } from '@components/ui/StatusPill';
import { toFieldErrors } from '@lib/apiErrors';
import { parseBatchQr } from '@lib/batchQr';
import { cn } from '@lib/cn';
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@lib/format';
import { useAuthStore } from '@stores/auth';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const PAGE_SIZE = 10;
const ALL = 'all';

type Period = 'today' | '7d' | '30d' | 'all';

/** Start of the period in local time, as an ISO timestamp the API compares against. */
function periodStart(period: Period): string | undefined {
  if (period === 'all') return undefined;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (period === '7d') start.setDate(start.getDate() - 6);
  if (period === '30d') start.setDate(start.getDate() - 29);
  return start.toISOString();
}

/** Display-only arithmetic for the cart preview; the server computes the real totals. */
function lineTotal(quantity: string, unitPrice: string): string {
  return (Number(quantity) * Number(unitPrice)).toFixed(2);
}

export function SalesPage() {
  const { t } = useTranslation('sales');
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={t('title')} description={t('description')} />
      {activeShopUid ? (
        <SalesSection shopUid={activeShopUid} />
      ) : (
        <EmptySection title={t('noShop.title')} description={t('noShop.description')} />
      )}
    </div>
  );
}

function SalesSection({ shopUid }: { shopUid: string }) {
  const { t } = useTranslation('sales');
  const [period, setPeriod] = useState<Period>('today');
  const [productFilter, setProductFilter] = useState<string>(ALL);
  const [page, setPage] = useState(1);
  const [showCheckout, setShowCheckout] = useState(false);
  const [returning, setReturning] = useState<Sale | null>(null);

  const start = useMemo(() => periodStart(period), [period]);
  const productPicker = useProductPicker(
    shopUid,
    'all',
    productFilter === ALL ? null : productFilter,
  );
  const { data, isLoading, isError } = useSales(shopUid, {
    productUid: productFilter === ALL ? undefined : productFilter,
    start,
    page,
    limit: PAGE_SIZE,
  });

  const canManage = data?.viewer_role === 'owner' || data?.viewer_role === 'manager';
  const periodOptions: SelectOption<Period>[] = [
    { value: 'today', label: t('common:today') },
    { value: '7d', label: t('common:last7Days') },
    { value: '30d', label: t('common:last30Days') },
    { value: 'all', label: t('common:allTime') },
  ];
  const productOptions = [
    { value: ALL, label: t('allProducts') },
    ...productPicker.products.map((product) => ({
      value: product.uid,
      label: product.name,
    })),
  ];

  return (
    <div className="flex flex-col gap-4">
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryTile label={t('summary.sales')} value={formatNumber(data.summary.count)} />
          <SummaryTile
            label={t('summary.gross')}
            value={formatCurrency(data.summary.gross_amount)}
          />
          <SummaryTile
            label={t('summary.refunds')}
            value={formatCurrency(data.summary.refunded_amount)}
          />
          <SummaryTile
            label={t('summary.net')}
            value={formatCurrency(data.summary.net_amount)}
            emphasis
          />
        </div>
      )}
      {data?.viewer_role === 'salesman' && (
        <p className="text-xs text-text-muted">{t('ownOnly')}</p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-40 shrink-0">
          <Select
            size="md"
            value={period}
            onChange={(value) => {
              setPeriod(value);
              setPage(1);
            }}
            options={periodOptions}
          />
        </div>
        <div className="min-w-56 flex-1">
          <Combobox
            value={productFilter}
            onChange={(value) => {
              setProductFilter(value);
              setPage(1);
            }}
            size="sm"
            options={productOptions}
            onQueryChange={productPicker.onQueryChange}
            loading={productPicker.isFetching}
            placeholder={t('filterPlaceholder')}
          />
        </div>
        <Button variant="primary" size="lg" onClick={() => setShowCheckout(true)}>
          {t('newSale')}
        </Button>
      </div>

      {isError ? (
        <p className="text-sm text-rose-400">{t('loadError')}</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.sales.length === 0 ? (
        <EmptySection title={t('empty.title')} description={t('empty.description')} />
      ) : (
        <>
          <SalesTable sales={data.sales} canManage={canManage} onReturn={setReturning} />
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}

      <Modal
        open={showCheckout}
        onClose={() => setShowCheckout(false)}
        title={t('newSale')}
        size="xl"
      >
        <CheckoutForm shopUid={shopUid} onDone={() => setShowCheckout(false)} />
      </Modal>

      <Modal
        open={returning !== null}
        onClose={() => setReturning(null)}
        title={t('returnItems')}
        size="md"
      >
        {returning && (
          <ReturnForm shopUid={shopUid} sale={returning} onDone={() => setReturning(null)} />
        )}
      </Modal>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <article className="rounded-2xl border border-edge-strong bg-card p-4">
      <p className="text-sm text-text-muted">{label}</p>
      <p
        className={
          emphasis
            ? 'mt-1 text-2xl font-semibold text-text-primary'
            : 'mt-1 text-2xl font-semibold text-text-secondary'
        }
      >
        {value}
      </p>
    </article>
  );
}

function SalesTable({
  sales,
  canManage,
  onReturn,
}: {
  sales: Sale[];
  canManage: boolean;
  onReturn: (sale: Sale) => void;
}) {
  const { t } = useTranslation('sales');
  return (
    <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
      <table className="w-full min-w-200 text-left text-sm">
        <thead>
          <tr className="border-b border-edge-strong text-xs text-text-muted">
            <th className="px-4 py-3 font-medium">{t('table.when')}</th>
            <th className="px-4 py-3 font-medium">{t('table.product')}</th>
            <th className="px-4 py-3 font-medium">{t('table.qty')}</th>
            <th className="px-4 py-3 font-medium">{t('table.unitPrice')}</th>
            <th className="px-4 py-3 font-medium">{t('table.total')}</th>
            <th className="px-4 py-3 font-medium">{t('table.customer')}</th>
            <th className="px-4 py-3 font-medium">{t('table.soldBy')}</th>
            {canManage && (
              <th className="px-4 py-3 font-medium">
                <span className="sr-only">{t('table.actions')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sales.map((sale) => {
            const returned = Number(sale.returned_quantity);
            const fullyReturned = returned >= Number(sale.quantity);
            return (
              <tr key={sale.uid} className="border-b border-edge-strong last:border-0">
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {formatDateTime(sale.sold_at)}
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium text-text-secondary">{sale.product.name}</p>
                  {returned > 0 && (
                    <p className="mt-0.5">
                      <StatusPill
                        label={
                          fullyReturned
                            ? t('table.returnedFull', {
                                amount: formatCurrency(sale.refunded_amount),
                              })
                            : t('table.returnedPartial', {
                                qty: sale.returned_quantity,
                                amount: formatCurrency(sale.refunded_amount),
                              })
                        }
                        tone="negative"
                      />
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {formatNumber(sale.quantity)} {sale.product.unit}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {formatCurrency(sale.unit_price)}
                </td>
                <td className="px-4 py-3 font-medium whitespace-nowrap text-text-primary">
                  {formatCurrency(sale.total_amount)}
                </td>
                <td className="px-4 py-3 text-text-secondary">{sale.sold_for ?? '—'}</td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {sale.sold_by_name}
                </td>
                {canManage && (
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {!fullyReturned && (
                      <Button variant="secondary" size="sm" onClick={() => onReturn(sale)}>
                        {t('table.return')}
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface CartLine extends CheckoutItem {
  product: Pick<Product, 'uid' | 'name' | 'unit'>;
  /** How the line draws stock, shown in the cart. */
  batchLabel: string;
}

/** A product can sit in the cart more than once, each line on its own batch. */
function lineKey(line: Pick<CheckoutItem, 'product_uid' | 'batch_uid'>): string {
  return `${line.product_uid}:${line.batch_uid ?? 'auto'}`;
}

type ScanTone = 'success' | 'warning' | 'error';

const SCAN_TONE_CLASSES: Record<ScanTone, string> = {
  success: 'text-emerald-500',
  warning: 'text-amber-500',
  error: 'text-rose-400',
};

/** Select value for "let the backend take the oldest batches first". */
const AUTO_BATCH = 'auto';

/** Open batches, oldest first: the order a FIFO sale consumes them. */
function fifoOrder(batches: InventoryBatch[]): InventoryBatch[] {
  return [...batches].sort(
    (a, b) =>
      a.purchased_at.localeCompare(b.purchased_at) || a.created_at.localeCompare(b.created_at),
  );
}

/**
 * The highest minimum price among the batches a sale of `quantity` would
 * draw from (each batch's own floor, else the product's).
 */
function floorFor(
  batches: InventoryBatch[],
  quantity: number,
  productMin: string | null,
): number | null {
  let left = quantity;
  let floor: number | null = null;
  for (const batch of batches) {
    if (left <= 0) break;
    left -= batch.remaining_quantity;
    const own = batch.min_price ?? productMin;
    if (own !== null) floor = Math.max(floor ?? 0, Number(own));
  }
  return floor;
}

function CheckoutForm({ shopUid, onDone }: { shopUid: string; onDone: () => void }) {
  const { t } = useTranslation('sales');
  const checkout = useCheckout();
  const fieldErrors = toFieldErrors(checkout.error);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [productUid, setProductUid] = useState('');
  const [batchUid, setBatchUid] = useState(AUTO_BATCH);
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [soldFor, setSoldFor] = useState('');
  const [lineError, setLineError] = useState<string | null>(null);
  const picker = useProductPicker(shopUid, 'active', productUid || null);
  const queryClient = useQueryClient();
  const [scanCode, setScanCode] = useState('');
  const [scanMessage, setScanMessage] = useState<{ tone: ScanTone; text: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  // Scans run one after another against the latest cart, even when a
  // scanner fires faster than the batch lookups return.
  const cartRef = useRef(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);
  const scanQueue = useRef<Promise<void>>(Promise.resolve());

  const inCart = new Set(cart.map((line) => line.product_uid));
  const sellable = picker.products.filter(
    (product) => Number(product.stock_quantity) > 0 && !inCart.has(product.uid),
  );
  const selected = sellable.find((product) => product.uid === productUid);
  const batchQuery = useInventoryBatches(selected ? shopUid : null, {
    productUid: selected?.uid,
    status: 'open',
    limit: 100,
  });
  const openBatches = selected ? fifoOrder(batchQuery.data?.batches ?? []) : [];
  const chosenBatch = openBatches.find((batch) => batch.uid === batchUid);
  // The batches this line will draw from, in order.
  const drawFrom = chosenBatch ? [chosenBatch] : openBatches;
  const available = chosenBatch ? chosenBatch.remaining_quantity : (selected?.stock_quantity ?? 0);
  const floor = selected ? floorFor(drawFrom, Number(quantity) || 1, selected.min_price) : null;
  const batchOptions: SelectOption<string>[] = [
    {
      value: AUTO_BATCH,
      label: t('checkout.autoLabel'),
      description:
        openBatches.length > 1
          ? t('checkout.autoMany', { count: openBatches.length })
          : t('checkout.autoOne'),
    },
    ...openBatches.map((batch) => ({
      value: batch.uid,
      label: t('checkout.bought', { date: formatDate(batch.purchased_at) }),
      description: [
        t('checkout.left', { qty: batch.remaining_quantity, unit: batch.product.unit }),
        (batch.min_price ?? selected?.min_price)
          ? t('checkout.minPrice', {
              price: formatCurrency((batch.min_price ?? selected?.min_price) as string),
            })
          : null,
        batch.supplier_name,
      ]
        .filter(Boolean)
        .join(' · '),
    })),
  ];
  const options = sellable.map((product) => ({
    value: product.uid,
    label: product.name,
    description: product.sku ?? undefined,
    meta: `${formatNumber(product.stock_quantity)} ${product.unit}`,
  }));

  const cartTotal = cart.reduce(
    (sum, line) => sum + Number(lineTotal(line.quantity, line.unit_price)),
    0,
  );

  const addLine = () => {
    if (!selected) return setLineError(t('checkout.errPickProduct'));
    if (!(Number(quantity) > 0)) return setLineError(t('checkout.errQuantity'));
    if (Number(quantity) > available) {
      return setLineError(
        t(chosenBatch ? 'checkout.errOnlyInBatch' : 'checkout.errOnlyInStock', {
          qty: available,
          unit: selected.unit,
        }),
      );
    }
    if (unitPrice === '' || Number(unitPrice) < 0) return setLineError(t('checkout.errUnitPrice'));
    if (floor !== null && Number(unitPrice) < floor) {
      return setLineError(
        t('checkout.errMinPrice', {
          price: formatCurrency(floor.toFixed(2)),
          unit: selected.unit,
        }),
      );
    }
    setCart((lines) => [
      ...lines,
      {
        product: selected,
        product_uid: selected.uid,
        batch_uid: chosenBatch?.uid,
        batchLabel: chosenBatch
          ? t('checkout.batchLabel', { date: formatDate(chosenBatch.purchased_at) })
          : t('checkout.batchLabelAuto'),
        quantity,
        unit_price: unitPrice,
      },
    ]);
    setScanMessage(null);
    setProductUid('');
    setBatchUid(AUTO_BATCH);
    setQuantity('');
    setUnitPrice('');
    setLineError(null);
  };

  /** Puts a scanned product into the manual line form for the seller to finish. */
  const prefillLine = (product: string, batch: string, price: string) => {
    setProductUid(product);
    setBatchUid(batch);
    setQuantity('1');
    setUnitPrice(price);
    setLineError(null);
  };

  const processScan = async (raw: string) => {
    const scannedUid = parseBatchQr(raw);
    if (!scannedUid) {
      setScanMessage({ tone: 'error', text: t('checkout.scanNotBatch') });
      return;
    }
    const detail = await fetchInventoryBatch(queryClient, shopUid, scannedUid).catch(() => null);
    if (!detail) {
      setScanMessage({ tone: 'error', text: t('checkout.scanNotFound') });
      return;
    }
    const { batch } = detail;
    const name = batch.product.name;

    if (batch.remaining_quantity === 0) {
      prefillLine(batch.product.uid, AUTO_BATCH, batch.sale_price ?? '');
      setScanMessage({
        tone: 'warning',
        text: t('checkout.scanSoldOut', { name }),
      });
      return;
    }
    if (batch.sale_price === null) {
      prefillLine(batch.product.uid, batch.uid, '');
      setScanMessage({
        tone: 'warning',
        text: t('checkout.scanNoPrice', { name }),
      });
      return;
    }

    const key = lineKey({ product_uid: batch.product.uid, batch_uid: batch.uid });
    const lines = cartRef.current;
    const existing = lines.find((line) => lineKey(line) === key);
    let next: CartLine[];
    if (existing) {
      const qty = Number(existing.quantity) + 1;
      if (qty > batch.remaining_quantity) {
        setScanMessage({
          tone: 'error',
          text: t('checkout.scanBatchLeft', {
            qty: batch.remaining_quantity,
            unit: batch.product.unit,
            name,
          }),
        });
        return;
      }
      next = lines.map((line) =>
        lineKey(line) === key ? { ...line, quantity: String(qty) } : line,
      );
      setScanMessage({ tone: 'success', text: t('checkout.scanQty', { name, qty }) });
    } else {
      next = [
        ...lines,
        {
          product: batch.product,
          product_uid: batch.product.uid,
          batch_uid: batch.uid,
          batchLabel: t('checkout.batchLabelScanned', { date: formatDate(batch.purchased_at) }),
          quantity: '1',
          unit_price: batch.sale_price,
        },
      ];
      setScanMessage({
        tone: 'success',
        text: t('checkout.scanAdded', { name, price: formatCurrency(batch.sale_price) }),
      });
    }
    cartRef.current = next;
    setCart(next);
  };

  const handleScan = (raw: string) => {
    if (!raw.trim()) return;
    setScanBusy(true);
    scanQueue.current = scanQueue.current
      .then(() => processScan(raw))
      .finally(() => setScanBusy(false));
  };

  /** Scanners type the code and press Enter; that must not submit the sale. */
  const handleScanKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    handleScan(scanCode);
    setScanCode('');
  };

  const handleLineKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (event.target.type === 'number') addLine();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (cart.length === 0) return;
    checkout.mutate(
      {
        shopUid,
        items: cart.map(({ product_uid, batch_uid, quantity: qty, unit_price }) => ({
          product_uid,
          batch_uid,
          quantity: qty,
          unit_price,
        })),
        sold_for: soldFor.trim() || undefined,
      },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 rounded-xl border border-dashed border-edge-strong p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <label className="flex flex-col gap-1.5">
              <FieldLabel hint={t('checkout.scanQrHint')}>{t('checkout.scanQrLabel')}</FieldLabel>
              <input
                type="text"
                value={scanCode}
                onChange={(event) => setScanCode(event.target.value)}
                onKeyDown={handleScanKeyDown}
                placeholder={scanBusy ? t('checkout.lookingUp') : t('checkout.scanPlaceholder')}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                className={INPUT_CLASSES}
              />
            </label>
          </div>
          <Button
            type="button"
            variant={cameraOpen ? 'primary' : 'secondary'}
            size="lg"
            onClick={() => setCameraOpen((open) => !open)}
            aria-pressed={cameraOpen}
          >
            {cameraOpen ? t('checkout.stopCamera') : t('checkout.useCamera')}
          </Button>
        </div>
        {cameraOpen && <QrCameraScanner onScan={handleScan} onClose={() => setCameraOpen(false)} />}
        {scanMessage && (
          <p role="status" className={cn('text-sm', SCAN_TONE_CLASSES[scanMessage.tone])}>
            {scanMessage.text}
          </p>
        )}
      </div>

      {/* Enter inside the line inputs adds the line; it must never submit the sale. */}
      <div className="rounded-xl border border-edge-strong p-4" onKeyDown={handleLineKeyDown}>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
          <Combobox
            label={t('checkout.product')}
            hint={t('checkout.productHint')}
            value={productUid}
            onChange={(value) => {
              setProductUid(value);
              setBatchUid(AUTO_BATCH);
              setLineError(null);
            }}
            options={options}
            onQueryChange={picker.onQueryChange}
            loading={picker.isFetching}
            placeholder={t('checkout.productPlaceholder')}
          />
          <Select
            label={t('checkout.batch')}
            value={selected ? batchUid : AUTO_BATCH}
            onChange={(value) => {
              setBatchUid(value);
              setLineError(null);
            }}
            disabled={!selected}
            options={
              selected
                ? batchOptions
                : [{ value: AUTO_BATCH, label: t('checkout.selectProductFirst') }]
            }
          />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <NumberField
            label={t('checkout.quantity')}
            value={quantity}
            onChange={setQuantity}
            integer
          />
          <NumberField
            label={t('checkout.unitPrice')}
            value={unitPrice}
            onChange={setUnitPrice}
            placeholder={floor !== null ? `min ${floor.toFixed(2)}` : undefined}
          />
          <Button
            type="button"
            variant="secondary"
            size="lg"
            onClick={addLine}
            className="col-span-2 sm:col-span-1 sm:mb-0.5"
          >
            {t('checkout.addToSale')}
          </Button>
        </div>
        {lineError ? (
          <p className="mt-3 text-sm text-rose-400">{lineError}</p>
        ) : (
          selected && (
            <p className="mt-3 text-xs text-text-muted">
              {t(chosenBatch ? 'checkout.availableInBatch' : 'checkout.available', {
                qty: available,
                unit: selected.unit,
              })}
              {floor !== null &&
                ` · ${t('checkout.minimumPer', {
                  price: formatCurrency(floor.toFixed(2)),
                  unit: selected.unit,
                })}`}
            </p>
          )
        )}
      </div>

      {cart.length === 0 ? (
        <p className="text-center text-sm text-text-muted">{t('checkout.emptyCart')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-edge-strong">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-edge-strong text-xs text-text-muted">
                <th className="px-4 py-2.5 font-medium">{t('checkout.product')}</th>
                <th className="px-4 py-2.5 font-medium">{t('table.qty')}</th>
                <th className="px-4 py-2.5 font-medium">{t('checkout.unitPrice')}</th>
                <th className="px-4 py-2.5 font-medium">{t('checkout.total')}</th>
                <th className="px-4 py-2.5">
                  <span className="sr-only">{t('checkout.remove')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {cart.map((line) => (
                <tr key={lineKey(line)} className="border-b border-edge-strong last:border-0">
                  <td className="px-4 py-2.5 font-medium text-text-secondary">
                    {line.product.name}
                    <span className="block text-xs font-normal text-text-muted">
                      {line.batchLabel}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-text-secondary">
                    {formatNumber(line.quantity)} {line.product.unit}
                  </td>
                  <td className="px-4 py-2.5 text-text-secondary">
                    {formatCurrency(line.unit_price)}
                  </td>
                  <td className="px-4 py-2.5 text-text-primary">
                    {formatCurrency(lineTotal(line.quantity, line.unit_price))}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('checkout.removeItem', { name: line.product.name })}
                      onClick={() =>
                        setCart((lines) => lines.filter((l) => lineKey(l) !== lineKey(line)))
                      }
                    >
                      <CloseIcon className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="px-4 py-3 text-right text-text-muted">
                  {t('checkout.total')}
                </td>
                <td colSpan={2} className="px-4 py-3 text-lg font-semibold text-text-primary">
                  {formatCurrency(String(cartTotal))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <TextField
        label={t('checkout.customer')}
        value={soldFor}
        onChange={setSoldFor}
        error={fieldErrors.sold_for}
        placeholder={t('checkout.customerPlaceholder')}
      />

      <Button
        type="submit"
        size="lg"
        isLoading={checkout.isPending}
        loadingText={t('common:saving')}
        disabled={cart.length === 0}
        className="mt-1 self-end"
      >
        {t('checkout.complete')}
      </Button>
    </form>
  );
}

function ReturnForm({
  shopUid,
  sale,
  onDone,
}: {
  shopUid: string;
  sale: Sale;
  onDone: () => void;
}) {
  const { t } = useTranslation('sales');
  const returnSale = useReturnSale();
  const fieldErrors = toFieldErrors(returnSale.error);
  const remaining = String(sale.quantity - sale.returned_quantity);

  const [quantity, setQuantity] = useState(remaining);
  const [refund, setRefund] = useState('');
  const [reason, setReason] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    returnSale.mutate(
      {
        shopUid,
        saleUid: sale.uid,
        quantity,
        refund_amount: refund || undefined,
        reason: reason || undefined,
      },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="rounded-lg border border-edge-strong bg-inset px-4 py-3 text-sm">
        <p className="font-medium text-text-secondary">{sale.product.name}</p>
        <p className="text-text-muted">
          {t('return.summary', {
            qty: sale.quantity,
            unit: sale.product.unit,
            price: formatCurrency(sale.unit_price),
            date: formatDateTime(sale.sold_at),
            remaining,
          })}
        </p>
      </div>
      <NumberField
        label={t('return.quantity')}
        required
        hint={t('return.quantityHint')}
        value={quantity}
        onChange={setQuantity}
        error={fieldErrors.quantity}
        integer
        max={remaining}
      />
      <NumberField
        label={t('return.refund')}
        hint={t('return.refundHint')}
        value={refund}
        onChange={setRefund}
        error={fieldErrors.refund_amount}
        placeholder={quantity ? lineTotal(quantity, sale.unit_price) : undefined}
      />
      <TextField
        label={t('return.reason')}
        value={reason}
        onChange={setReason}
        error={fieldErrors.reason}
      />
      <Button
        type="submit"
        size="lg"
        isLoading={returnSale.isPending}
        loadingText={t('common:saving')}
        className="mt-1 self-end"
      >
        {t('return.submit')}
      </Button>
    </form>
  );
}
