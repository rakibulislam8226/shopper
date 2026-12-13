import { type AuditCategory, type AuditEntry, type AuditState, useAuditLog } from '@api/audit';
import { useEmployees } from '@api/memberships';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Pagination } from '@components/ui/Pagination';
import { Select, type SelectOption } from '@components/ui/Select';
import { TableSkeleton } from '@components/ui/Skeleton';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { formatCurrency, formatDate, formatDateTime } from '@lib/format';
import { useAuthStore } from '@stores/auth';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import i18n from '@/i18n';

const PAGE_SIZE = 20;
const ALL = 'all';

type Period = 'today' | '7d' | '30d' | 'all';

const periodOptions = (): SelectOption<Period>[] => [
  { value: 'today', label: i18n.t('common:today') },
  { value: '7d', label: i18n.t('common:last7Days') },
  { value: '30d', label: i18n.t('common:last30Days') },
  { value: 'all', label: i18n.t('common:allTime') },
];

const CATEGORIES: AuditCategory[] = [
  'product',
  'inventory',
  'sale',
  'purchase',
  'expense',
  'member',
  'shop',
];

const categoryLabel = (category: string): string =>
  i18n.exists(`audit:categories.${category}`) ? i18n.t(`audit:categories.${category}`) : category;

const categoryOptions = (): SelectOption<AuditCategory | typeof ALL>[] => [
  { value: ALL, label: i18n.t('audit:everything') },
  ...CATEGORIES.map((value) => ({ value, label: categoryLabel(value) })),
];

/** Keys holding money — shown with the currency sign. */
const MONEY_KEYS = new Set([
  'min_price',
  'unit_cost',
  'carry_cost',
  'other_cost',
  'unit_price',
  'amount',
  'refund',
  'total',
]);

function periodStart(period: Period): string | undefined {
  if (period === 'all') return undefined;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (period === '7d') start.setDate(start.getDate() - 6);
  if (period === '30d') start.setDate(start.getDate() - 29);
  return start.toISOString();
}

function label(key: string): string {
  if (i18n.exists(`audit:fields.${key}`)) return i18n.t(`audit:fields.${key}`);
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
}

/** Raw role enum from an audit snapshot, as the translated role name. */
function roleName(role: string): string {
  return i18n.exists(`common:roles.${role}`) ? i18n.t(`common:roles.${role}`) : role;
}

function show(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? i18n.t('common:yes') : i18n.t('common:no');
  if (MONEY_KEYS.has(key) && typeof value === 'string') return formatCurrency(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return formatDate(String(value));
  if (typeof value === 'string') return value.replace(/_/g, ' ');
  return String(value);
}

function str(state: AuditState | null, key: string): string {
  const value = state?.[key];
  return typeof value === 'string' ? value : '';
}

/** One readable sentence per action; details below carry the specifics. */
function describe(entry: AuditEntry): string {
  const { before, after } = entry;
  const subject = str(after, 'name') || str(before, 'name') || str(after, 'product');
  const qty = `${str(after, 'quantity')} ${str(after, 'unit')}`.trim();
  const tr = (key: string, extra: Record<string, unknown> = {}) =>
    i18n.t(`audit:actions.${key}`, { subject, qty, ...extra });
  switch (entry.action) {
    case 'sale.recorded': {
      const items = Array.isArray(after?.items) ? after.items.length : 0;
      return tr('sale_recorded', {
        total: formatCurrency(str(after, 'total') || '0'),
        count: items,
      });
    }
    case 'expense.created':
      return tr('expense_created', {
        category: str(after, 'category'),
        amount: formatCurrency(str(after, 'amount') || '0'),
      });
    case 'expense.deleted':
      return tr('expense_deleted', {
        category: str(before, 'category'),
        amount: formatCurrency(str(before, 'amount') || '0'),
      });
    case 'member.added':
    case 'member.invited':
    case 'member.joined':
      return tr(entry.action.replace('.', '_'), { role: roleName(str(after, 'role')) });
    case 'member.role_changed':
      return tr('member_role_changed', {
        from: roleName(str(before, 'role')),
        to: roleName(str(after, 'role')),
      });
    default: {
      const key = entry.action.replace('.', '_');
      return i18n.exists(`audit:actions.${key}`) ? tr(key) : entry.action.replace(/[._]/g, ' ');
    }
  }
}

/** Keys already said in the sentence, so the details don't repeat them. */
const SENTENCE_KEYS = new Set(['name', 'product', 'unit', 'items', 'total']);

interface Detail {
  key: string;
  before?: unknown;
  after?: unknown;
  changed: boolean;
}

function details(entry: AuditEntry): Detail[] {
  const before = entry.before ?? {};
  const after = entry.after ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => !SENTENCE_KEYS.has(key),
  );
  return keys
    .map((key) => ({
      key,
      before: before[key],
      after: after[key],
      changed: entry.before !== null && entry.after !== null && key in before && key in after,
    }))
    .filter((detail) => detail.changed || show(detail.key, detail.after ?? detail.before) !== '—');
}

const TONE_BY_CATEGORY: Record<string, StatusTone> = {
  sale: 'positive',
  expense: 'negative',
  purchase: 'negative',
};

export function AuditPage() {
  const { t } = useTranslation('audit');
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('title')} description={t('description')} />
      {activeShopUid ? (
        <AuditSection shopUid={activeShopUid} />
      ) : (
        <EmptySection title={t('noShop.title')} description={t('noShop.description')} />
      )}
    </div>
  );
}

function AuditSection({ shopUid }: { shopUid: string }) {
  const { t } = useTranslation('audit');
  const [period, setPeriod] = useState<Period>('7d');
  const [category, setCategory] = useState<AuditCategory | typeof ALL>(ALL);
  const [actor, setActor] = useState<string>(ALL);
  const [page, setPage] = useState(1);

  const start = useMemo(() => periodStart(period), [period]);
  const employees = useEmployees(shopUid, { limit: 100 });
  const { data, isLoading, isError, error } = useAuditLog(shopUid, {
    category: category === ALL ? undefined : category,
    actorUid: actor === ALL ? undefined : actor,
    start,
    page,
    limit: PAGE_SIZE,
  });

  if ((error as { httpStatus?: number } | null)?.httpStatus === 403) {
    return <EmptySection title={t('ownerOnly.title')} description={t('ownerOnly.description')} />;
  }

  const actorOptions: SelectOption<string>[] = [
    { value: ALL, label: t('everyone') },
    ...(employees.data?.members ?? []).map((member) => ({
      value: member.user_uid,
      label: member.name,
    })),
  ];
  const resetPage =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-40">
          <Select
            size="sm"
            value={period}
            onChange={resetPage(setPeriod)}
            options={periodOptions()}
          />
        </div>
        <div className="w-44">
          <Select
            size="sm"
            value={category}
            onChange={resetPage(setCategory)}
            options={categoryOptions()}
          />
        </div>
        <div className="w-48">
          <Select size="sm" value={actor} onChange={resetPage(setActor)} options={actorOptions} />
        </div>
      </div>

      {isError ? (
        <p className="text-sm text-rose-400">{t('loadError')}</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.entries.length === 0 ? (
        <EmptySection title={t('empty.title')} description={t('empty.description')} />
      ) : (
        <>
          <ol className="divide-y divide-edge rounded-2xl border border-edge-strong bg-card">
            {data.entries.map((entry) => (
              <AuditRow key={entry.uid} entry={entry} />
            ))}
          </ol>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

function AuditRow({ entry }: { entry: AuditEntry }) {
  const { t } = useTranslation('audit');
  const category = entry.action.split('.')[0] ?? '';
  const rows = details(entry);

  return (
    <li className="flex gap-4 px-5 py-4">
      <div className="w-24 shrink-0 pt-0.5">
        <StatusPill
          label={categoryLabel(category)}
          tone={TONE_BY_CATEGORY[category] ?? 'neutral'}
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text-primary">{describe(entry)}</p>
        <p className="mt-0.5 text-xs text-text-muted">
          {entry.actor.name}
          {entry.actor.is_platform_admin ? ` (${t('platformAdmin')})` : ''} ·{' '}
          {formatDateTime(entry.created_at)}
        </p>
        {rows.length > 0 && (
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
            {rows.map((row) => (
              <div key={row.key} className="flex min-w-0 gap-2">
                <dt className="shrink-0 text-text-muted">{label(row.key)}</dt>
                <dd className="truncate text-text-secondary">
                  {row.changed ? (
                    <>
                      <span className="text-text-muted line-through">
                        {show(row.key, row.before)}
                      </span>{' '}
                      → {show(row.key, row.after)}
                    </>
                  ) : (
                    show(row.key, row.after ?? row.before)
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  );
}
