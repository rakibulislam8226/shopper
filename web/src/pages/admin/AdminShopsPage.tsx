import { type AdminShopSummary, useAdminShops } from '@api/admin';
import { type Shop } from '@api/shops';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { StoreIcon } from '@components/ui/icons';
import { Pagination } from '@components/ui/Pagination';
import { SearchInput } from '@components/ui/SearchInput';
import { Select, type SelectOption } from '@components/ui/Select';
import { TableSkeleton } from '@components/ui/Skeleton';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { formatDateTime } from '@lib/format';
import { useDebouncedValue } from '@lib/useDebouncedValue';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

const PAGE_SIZE = 10;
const MIN_SEARCH_LENGTH = 2;

const STATUS_VALUES: Shop['status'][] = ['pending', 'active', 'rejected', 'suspended', 'removed'];

const STATUS_TONE: Record<Shop['status'], StatusTone> = {
  pending: 'neutral',
  active: 'positive',
  rejected: 'negative',
  suspended: 'negative',
  removed: 'negative',
};

export function AdminShopsPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const statusFilterOptions: SelectOption<Shop['status'] | 'all'>[] = [
    { value: 'all', label: t('status.all') },
    ...STATUS_VALUES.map((value) => ({ value, label: t(`status.${value}`) })),
  ];
  const [statusFilter, setStatusFilter] = useState<Shop['status'] | 'all'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebouncedValue(searchInput.trim());
  const q = debouncedSearch.length >= MIN_SEARCH_LENGTH ? debouncedSearch : '';

  const { data, isLoading, isFetching, isError } = useAdminShops({
    status: statusFilter === 'all' ? undefined : statusFilter,
    q,
    page,
    limit: PAGE_SIZE,
  });

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={t('shops.title')} description={t('shops.description')} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <SearchInput
            value={searchInput}
            onChange={(value) => {
              setSearchInput(value);
              setPage(1);
            }}
            loading={isFetching && searchInput.trim() !== ''}
            placeholder={t('shops.searchPlaceholder')}
          />
        </div>

        <div className="w-48 shrink-0">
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
      </div>

      {isError ? (
        <p className="text-sm text-rose-400">{t('shops.loadError')}</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : (
        <>
          <ShopsTable
            shops={data?.shops ?? []}
            onOpen={(shopUid) => navigate(`/admin/shops/${shopUid}`)}
          />
          {data && <Pagination meta={data.meta} onPageChange={setPage} />}
        </>
      )}
    </div>
  );
}

function ShopsTable({
  shops,
  onOpen,
}: {
  shops: AdminShopSummary[];
  onOpen: (shopUid: string) => void;
}) {
  const { t } = useTranslation('admin');

  if (shops.length === 0) {
    return <EmptySection title={t('shops.emptyTitle')} description={t('shops.emptyDescription')} />;
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
      <table className="w-full min-w-170 text-left text-sm">
        <thead>
          <tr className="border-b border-edge-strong text-xs text-text-muted">
            <th className="px-4 py-3 font-medium">{t('shops.colShop')}</th>
            <th className="px-4 py-3 font-medium">{t('shops.colOwner')}</th>
            <th className="px-4 py-3 font-medium">{t('common:status')}</th>
            <th className="px-4 py-3 font-medium">{t('shops.colSubmitted')}</th>
          </tr>
        </thead>
        <tbody>
          {shops.map(({ shop, owner }) => {
            return (
              <tr
                key={shop.uid}
                onClick={() => onOpen(shop.uid)}
                className="cursor-pointer border-b border-edge-strong last:border-0 hover:bg-panel"
              >
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-text-muted">
                      <StoreIcon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text-secondary">{shop.name}</p>
                      <p className="truncate text-xs text-text-muted">{shop.slug}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <p className="truncate text-text-secondary">{owner?.name ?? '—'}</p>
                  <p className="truncate text-xs text-text-muted">{owner?.phone ?? ''}</p>
                </td>
                <td className="px-4 py-3">
                  <StatusPill label={t(`status.${shop.status}`)} tone={STATUS_TONE[shop.status]} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-text-muted">
                  {formatDateTime(shop.created_at)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
