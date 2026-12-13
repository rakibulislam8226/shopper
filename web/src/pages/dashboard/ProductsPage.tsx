import { useInventoryBatches } from '@api/inventory';
import {
  type CreateProductPayload,
  type Product,
  type ProductFormFields,
  type ProductStock,
  useCategories,
  useCreateCategory,
  useCreateProduct,
  useProducts,
  useSetProductActive,
  useUpdateProduct,
  useUploadProductImage,
} from '@api/products';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Button } from '@components/ui/Button';
import { Combobox } from '@components/ui/Combobox';
import { FieldError } from '@components/ui/FieldError';
import { FieldLabel } from '@components/ui/FieldLabel';
import { INPUT_CLASSES, TEXTAREA_CLASSES } from '@components/ui/FormFields';
import { BoxIcon, ImageIcon } from '@components/ui/icons';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { SearchInput } from '@components/ui/SearchInput';
import { Select, type SelectOption } from '@components/ui/Select';
import { Skeleton, TableSkeleton } from '@components/ui/Skeleton';
import { StatusPill } from '@components/ui/StatusPill';
import { toFieldErrors } from '@lib/apiErrors';
import { formatCurrency, formatDate, formatNumber } from '@lib/format';
import { useDebouncedValue } from '@lib/useDebouncedValue';
import { useAuthStore } from '@stores/auth';
import type { TFunction } from 'i18next';
import { type FormEvent, Fragment, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const PAGE_SIZE = 10;
const MIN_SEARCH_LENGTH = 2;
const NO_CATEGORY = 'none';

export function ProductsPage() {
  const { t } = useTranslation('products');
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={t('title')} description={t('description')} />
      {activeShopUid ? (
        <ProductsSection shopUid={activeShopUid} />
      ) : (
        <EmptySection title={t('noShop.title')} description={t('noShop.description')} />
      )}
    </div>
  );
}

function ProductsSection({ shopUid }: { shopUid: string }) {
  const { t } = useTranslation('products');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebouncedValue(searchInput.trim());
  const q = debouncedSearch.length >= MIN_SEARCH_LENGTH ? debouncedSearch : '';

  const categories = useCategories(shopUid);
  const { data, isLoading, isFetching, isError } = useProducts(shopUid, {
    q,
    categoryUid: categoryFilter === 'all' ? undefined : categoryFilter,
    status: statusFilter,
    page,
    limit: PAGE_SIZE,
  });
  const setActive = useSetProductActive();

  const canManage = data?.viewer_role === 'owner' || data?.viewer_role === 'manager';

  const statusFilterOptions: SelectOption<'active' | 'inactive' | 'all'>[] = [
    { value: 'active', label: t('common:active') },
    { value: 'inactive', label: t('common:inactive') },
    { value: 'all', label: t('common:all') },
  ];

  const categoryOptions: SelectOption<string>[] = [
    { value: 'all', label: t('allCategories') },
    ...(categories.data ?? []).map((category) => ({ value: category.uid, label: category.name })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <SearchInput
            value={searchInput}
            onChange={(value) => {
              setSearchInput(value);
              setPage(1);
            }}
            loading={isFetching && searchInput.trim() !== ''}
            placeholder={t('searchPlaceholder')}
          />
        </div>

        <div className="w-44 shrink-0">
          <Select
            size="md"
            value={categoryFilter}
            onChange={(value) => {
              setCategoryFilter(value);
              setPage(1);
            }}
            options={categoryOptions}
          />
        </div>

        <div className="w-32 shrink-0">
          <Select
            size="md"
            value={statusFilter}
            onChange={(value) => {
              setStatusFilter(value);
              setPage(1);
            }}
            options={statusFilterOptions}
          />
        </div>

        {canManage && (
          <Button variant="primary" size="lg" onClick={() => setShowAddModal(true)}>
            {t('addProduct')}
          </Button>
        )}
      </div>

      {isError ? (
        <p className="text-sm text-rose-400">{t('loadError')}</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : (
        <>
          <ProductsTable
            shopUid={shopUid}
            products={data?.products ?? []}
            canManage={canManage}
            onEdit={setEditingProduct}
            onToggleActive={(product) =>
              setActive.mutate({ shopUid, productUid: product.uid, active: !product.is_active })
            }
          />
          {data && <Pagination meta={data.meta} onPageChange={setPage} />}
        </>
      )}

      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title={t('addModalTitle')}
        size="xl"
      >
        <ProductForm shopUid={shopUid} onDone={() => setShowAddModal(false)} />
      </Modal>

      <Modal
        open={editingProduct !== null}
        onClose={() => setEditingProduct(null)}
        title={t('editModalTitle')}
        size="xl"
      >
        {editingProduct && (
          <ProductForm
            shopUid={shopUid}
            product={editingProduct}
            onDone={() => setEditingProduct(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function ProductsTable({
  shopUid,
  products,
  canManage,
  onEdit,
  onToggleActive,
}: {
  shopUid: string;
  products: Product[];
  canManage: boolean;
  onEdit: (product: Product) => void;
  onToggleActive: (product: Product) => void;
}) {
  const { t } = useTranslation('products');
  const [expanded, setExpanded] = useState<string | null>(null);

  if (products.length === 0) {
    return <EmptySection title={t('empty.title')} description={t('empty.description')} />;
  }

  const columns = canManage ? 6 : 5;

  return (
    <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
      <table className="w-full min-w-170 text-left text-sm">
        <thead>
          <tr className="border-b border-edge-strong text-xs text-text-muted">
            <th className="px-4 py-3 font-medium">{t('columns.product')}</th>
            <th className="px-4 py-3 font-medium">{t('columns.category')}</th>
            <th className="px-4 py-3 font-medium">{t('columns.stock')}</th>
            <th className="px-4 py-3 font-medium">{t('columns.minPrice')}</th>
            <th className="px-4 py-3 font-medium">{t('common:status')}</th>
            {canManage && (
              <th className="px-4 py-3 font-medium">
                <span className="sr-only">{t('common:actions')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <Fragment key={product.uid}>
              <tr className="border-b border-edge-strong last:border-0">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-elevated text-text-muted">
                      {product.image ? (
                        <img src={product.image} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <BoxIcon className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text-secondary">{product.name}</p>
                      <p className="truncate text-xs text-text-muted">{product.sku ?? '—'}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-text-secondary">{product.category?.name ?? '—'}</td>
                <td className="px-4 py-3">
                  <p className="font-medium whitespace-nowrap text-text-secondary">
                    {t('inStock', { quantity: product.stock.current, unit: product.unit })}
                  </p>
                  <p className="text-xs text-text-muted">{stockHistory(product.stock, t)}</p>
                  {product.stock.purchased > 0 && (
                    <button
                      type="button"
                      aria-expanded={expanded === product.uid}
                      onClick={() => setExpanded(expanded === product.uid ? null : product.uid)}
                      className="mt-1 text-xs font-medium text-brand-text hover:underline"
                    >
                      {expanded === product.uid ? t('hideBatches') : t('viewBatches')}
                    </button>
                  )}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {product.min_price ? formatCurrency(product.min_price) : '—'}
                </td>
                <td className="px-4 py-3">
                  <StatusPill
                    label={product.is_active ? t('common:active') : t('common:inactive')}
                    tone={product.is_active ? 'positive' : 'negative'}
                  />
                </td>
                {canManage && (
                  <td className="px-4 py-3 whitespace-nowrap text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => onEdit(product)}>
                        {t('common:edit')}
                      </Button>
                      <Button
                        variant="secondary"
                        className={
                          product.is_active ? 'text-rose-500 hover:text-rose-500' : undefined
                        }
                        size="sm"
                        onClick={() => onToggleActive(product)}
                      >
                        {product.is_active ? t('deactivate') : t('activate')}
                      </Button>
                    </div>
                  </td>
                )}
              </tr>
              {expanded === product.uid && (
                <tr className="border-b border-edge-strong bg-elevated/40">
                  <td colSpan={columns} className="px-4 py-3">
                    <ProductBatches shopUid={shopUid} product={product} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProductBatches({ shopUid, product }: { shopUid: string; product: Product }) {
  const { t } = useTranslation('products');
  const { data, isLoading, isError } = useInventoryBatches(shopUid, {
    productUid: product.uid,
    status: 'all',
    limit: 50,
  });

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2.5 py-1">
        <Skeleton className="h-3 w-full max-w-lg" />
        <Skeleton className="h-3 w-full max-w-md" />
      </div>
    );
  }
  if (isError || !data) return <p className="text-xs text-text-muted">{t('batches.loadError')}</p>;
  if (data.batches.length === 0)
    return <p className="text-xs text-text-muted">{t('batches.none')}</p>;

  const showCost = data.batches.some((batch) => batch.unit_cost !== null);

  return (
    <div>
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="text-text-muted">
            <th className="py-1.5 pr-4 font-medium">{t('batches.bought')}</th>
            <th className="py-1.5 pr-4 font-medium">{t('batches.received')}</th>
            <th className="py-1.5 pr-4 font-medium">{t('batches.left')}</th>
            {showCost && <th className="py-1.5 pr-4 font-medium">{t('batches.costPerUnit')}</th>}
            <th className="py-1.5 pr-4 font-medium">{t('columns.minPrice')}</th>
            <th className="py-1.5 font-medium">{t('batches.supplier')}</th>
          </tr>
        </thead>
        <tbody className="text-text-secondary">
          {data.batches.map((batch) => (
            <tr key={batch.uid} className={batch.remaining_quantity === 0 ? 'opacity-60' : ''}>
              <td className="py-1.5 pr-4 whitespace-nowrap">{formatDate(batch.purchased_at)}</td>
              <td className="py-1.5 pr-4">
                {formatNumber(batch.quantity)} {product.unit}
              </td>
              <td className="py-1.5 pr-4">
                {batch.remaining_quantity === 0
                  ? t('batches.soldOut')
                  : `${formatNumber(batch.remaining_quantity)} ${product.unit}`}
              </td>
              {showCost && (
                <td className="py-1.5 pr-4 whitespace-nowrap">
                  {batch.total_cost && batch.quantity > 0
                    ? formatCurrency((Number(batch.total_cost) / batch.quantity).toFixed(2))
                    : '—'}
                </td>
              )}
              <td className="py-1.5 pr-4 whitespace-nowrap">
                {batch.min_price ? formatCurrency(batch.min_price) : '—'}
              </td>
              <td className="py-1.5">{batch.supplier_name ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.meta.total > data.batches.length && (
        <p className="mt-2 text-xs text-text-muted">
          {t('batches.showingLatest', { shown: data.batches.length, total: data.meta.total })}
        </p>
      )}
    </div>
  );
}

function ProductForm({
  shopUid,
  product,
  onDone,
}: {
  shopUid: string;
  product?: Product;
  onDone: () => void;
}) {
  const { t } = useTranslation('products');
  const categories = useCategories(shopUid);
  const createCategory = useCreateCategory();
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const uploadImage = useUploadProductImage();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const mutation = product ? updateProduct : createProduct;
  const fieldErrors = toFieldErrors(mutation.error);

  const [name, setName] = useState(product?.name ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [unit, setUnit] = useState(product?.unit ?? 'pcs');
  const [description, setDescription] = useState(product?.description ?? '');
  const [minPrice, setMinPrice] = useState(product?.min_price ?? '');
  const [categoryUid, setCategoryUid] = useState(product?.category?.uid ?? NO_CATEGORY);

  const categoryOptions = [
    { value: NO_CATEGORY, label: t('form.noCategory') },
    ...(categories.data ?? []).map((category) => ({ value: category.uid, label: category.name })),
  ];

  const handleCreateCategory = (categoryName: string) => {
    createCategory.mutate(
      { shopUid, name: categoryName },
      {
        onSuccess: (response) => {
          if (response.data) setCategoryUid(response.data.uid);
        },
      },
    );
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    // Empty optional fields go as null, so editing can clear a saved value.
    const fields: ProductFormFields = {
      name,
      sku: sku.trim() || null,
      unit,
      description: description.trim() || null,
      min_price: minPrice || null,
      category_uid: categoryUid === NO_CATEGORY ? null : categoryUid,
    };

    const onSuccess = (response: { status: boolean; data: Product | null }) => {
      if (!response.status || !response.data) return;
      const file = fileInputRef.current?.files?.[0];
      if (file) {
        uploadImage.mutate({ shopUid, productUid: response.data.uid, file });
      }
      onDone();
    };

    if (product) {
      updateProduct.mutate({ shopUid, productUid: product.uid, ...fields }, { onSuccess });
    } else {
      const payload: CreateProductPayload = { shopUid, ...fields };
      createProduct.mutate(payload, { onSuccess });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <FieldLabel required hint={t('form.nameHint')}>
            {t('common:name')}
          </FieldLabel>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            className={INPUT_CLASSES}
          />
          <FieldError message={fieldErrors.name} />
        </label>

        <label className="flex flex-col gap-1.5">
          <FieldLabel hint={t('form.skuHint')}>{t('form.sku')}</FieldLabel>
          <input
            type="text"
            value={sku}
            onChange={(event) => setSku(event.target.value)}
            className={INPUT_CLASSES}
          />
          <FieldError message={fieldErrors.sku} />
        </label>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <FieldLabel required hint={t('form.unitHint')}>
            {t('form.unit')}
          </FieldLabel>
          <input
            type="text"
            value={unit}
            onChange={(event) => setUnit(event.target.value)}
            placeholder={t('form.unitPlaceholder')}
            required
            className={INPUT_CLASSES}
          />
          <FieldError message={fieldErrors.unit} />
        </label>

        <label className="flex flex-col gap-1.5">
          <FieldLabel hint={t('form.minPriceHint')}>{t('form.minPrice')}</FieldLabel>
          <input
            type="number"
            min="0"
            step="0.01"
            value={minPrice}
            onChange={(event) => setMinPrice(event.target.value)}
            className={INPUT_CLASSES}
          />
          <FieldError message={fieldErrors.min_price} />
        </label>
      </div>

      <Combobox
        label={t('columns.category')}
        hint={t('form.categoryHint')}
        value={categoryUid}
        onChange={setCategoryUid}
        options={categoryOptions}
        placeholder={t('form.categoryPlaceholder')}
        onCreate={handleCreateCategory}
        creating={createCategory.isPending}
      />

      <label className="flex flex-col gap-1.5">
        <FieldLabel hint={t('form.descriptionHint')}>{t('form.description')}</FieldLabel>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={3}
          className={TEXTAREA_CLASSES}
        />
        <FieldError message={fieldErrors.description} />
      </label>

      <label className="flex flex-col gap-1.5">
        <FieldLabel hint={t('form.imageHint')}>{t('form.image')}</FieldLabel>
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-elevated text-text-muted">
            {product?.image ? (
              <img src={product.image} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImageIcon className="h-5 w-5" />
            )}
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="text-sm text-text-muted file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-edge-strong file:bg-elevated file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-text-secondary file:transition-colors hover:file:text-text-primary"
          />
        </div>
      </label>

      <Button
        type="submit"
        size="lg"
        isLoading={mutation.isPending || uploadImage.isPending}
        loadingText={t('common:saving')}
        className="mt-1 self-end"
      >
        {product ? t('common:saveChanges') : t('addProduct')}
      </Button>
    </form>
  );
}

/** "Bought 50 · Sold 12 · Returned 2" — only the movements that happened. */
function stockHistory(stock: ProductStock, t: TFunction<'products'>): string {
  const parts: [string, string, number][] = [
    ['purchased', t('history.purchased'), stock.purchased],
    ['sold', t('history.sold'), stock.sold],
    ['customer_returned', t('history.customerReturned'), stock.customer_returned],
    ['supplier_returned', t('history.supplierReturned'), stock.supplier_returned],
    ['adjusted', t('history.adjusted'), stock.adjusted],
  ];
  const shown = parts
    .filter(([key, , value]) => key === 'purchased' || value !== 0)
    .map(
      ([key, label, value]) => `${label} ${key === 'adjusted' && value > 0 ? `+${value}` : value}`,
    );
  return shown.join(' · ');
}
