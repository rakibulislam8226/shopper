import { type AdminUser, useAdminUsers } from '@api/admin';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { ShieldIcon, UserIcon } from '@components/ui/icons';
import { Pagination } from '@components/ui/Pagination';
import { SearchInput } from '@components/ui/SearchInput';
import { TableSkeleton } from '@components/ui/Skeleton';
import { StatusPill } from '@components/ui/StatusPill';
import { formatDateTime } from '@lib/format';
import { useDebouncedValue } from '@lib/useDebouncedValue';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

const PAGE_SIZE = 10;
const MIN_SEARCH_LENGTH = 2;

export function AdminUsersPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebouncedValue(searchInput.trim());
  const q = debouncedSearch.length >= MIN_SEARCH_LENGTH ? debouncedSearch : '';

  const { data, isLoading, isFetching, isError } = useAdminUsers({ q, page, limit: PAGE_SIZE });

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('users.title')} description={t('users.description')} />

      <SearchInput
        className="mb-4"
        value={searchInput}
        onChange={(value) => {
          setSearchInput(value);
          setPage(1);
        }}
        loading={isFetching && searchInput.trim() !== ''}
        placeholder={t('users.searchPlaceholder')}
      />

      {isError ? (
        <p className="text-sm text-rose-400">{t('users.loadError')}</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : (
        <>
          <UsersTable
            users={data?.users ?? []}
            onOpen={(userUid) => navigate(`/admin/users/${userUid}`)}
          />
          {data && <Pagination meta={data.meta} onPageChange={setPage} />}
        </>
      )}
    </div>
  );
}

function UsersTable({ users, onOpen }: { users: AdminUser[]; onOpen: (userUid: string) => void }) {
  const { t } = useTranslation('admin');

  if (users.length === 0) {
    return <EmptySection title={t('users.emptyTitle')} description={t('users.emptyDescription')} />;
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
      <table className="w-full min-w-170 text-left text-sm">
        <thead>
          <tr className="border-b border-edge-strong text-xs text-text-muted">
            <th className="px-4 py-3 font-medium">{t('common:name')}</th>
            <th className="px-4 py-3 font-medium">{t('users.colOrganizations')}</th>
            <th className="px-4 py-3 font-medium">{t('common:status')}</th>
            <th className="px-4 py-3 font-medium">{t('users.colLastLogin')}</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr
              key={user.uid}
              onClick={() => onOpen(user.uid)}
              className="cursor-pointer border-b border-edge-strong last:border-0 hover:bg-panel"
            >
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-text-muted">
                    <UserIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate font-medium text-text-secondary">
                      {user.name}
                      {user.is_superuser && (
                        <ShieldIcon className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      )}
                    </p>
                    <p className="truncate text-xs text-text-muted">{user.phone}</p>
                  </div>
                </div>
              </td>
              <td className="px-4 py-3">
                {user.organizations.length === 0 ? (
                  <span className="text-xs text-text-muted">—</span>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {user.organizations.map(({ shop }) => (
                      <span
                        key={shop.uid}
                        className="rounded-full bg-elevated px-2 py-0.5 text-xs text-text-muted"
                      >
                        {shop.name}
                      </span>
                    ))}
                  </div>
                )}
              </td>
              <td className="px-4 py-3">
                <StatusPill
                  label={user.is_active ? t('status.active') : t('users.deactivated')}
                  tone={user.is_active ? 'positive' : 'negative'}
                />
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-text-muted">
                {formatDateTime(user.last_login_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
