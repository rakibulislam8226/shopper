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

const PAGE_SIZE = 20;
const ALL = 'all';

type Period = 'today' | '7d' | '30d' | 'all';

const PERIOD_OPTIONS: SelectOption<Period>[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
];

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  product: 'Products',
  inventory: 'Inventory',
  sale: 'Sales',
  purchase: 'Purchases',
  expense: 'Expenses',
  member: 'Staff',
  shop: 'Shop',
};

const CATEGORY_OPTIONS: SelectOption<AuditCategory | typeof ALL>[] = [
  { value: ALL, label: 'Everything' },
  ...(Object.keys(CATEGORY_LABELS) as AuditCategory[]).map((value) => ({
    value,
    label: CATEGORY_LABELS[value],
  })),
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

const KEY_LABELS: Record<string, string> = {
  min_price: 'Min. price',
  unit_cost: 'Unit cost',
  carry_cost: 'Carry cost',
  other_cost: 'Other costs',
  is_active: 'Active',
  paid_to: 'Paid to',
  purchased_at: 'Bought on',
  document_type: 'Document',
  new_account: 'New account',
};

function periodStart(period: Period): string | undefined {
  if (period === 'all') return undefined;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (period === '7d') start.setDate(start.getDate() - 6);
  if (period === '30d') start.setDate(start.getDate() - 29);
  return start.toISOString();
}

function label(key: string): string {
  return KEY_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
}

function show(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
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
  switch (entry.action) {
    case 'product.created':
      return `Added product ${subject}`;
    case 'product.updated':
      return `Edited product ${subject}`;
    case 'product.activated':
      return `Activated product ${subject}`;
    case 'product.deactivated':
      return `Deactivated product ${subject}`;
    case 'product.image_updated':
      return `Changed the photo of ${subject}`;
    case 'product.category_created':
      return `Created product category ${subject}`;
    case 'inventory.stock_in':
      return `Stocked in ${qty} of ${subject}`;
    case 'inventory.stock_out':
      return `Removed ${qty} of ${subject} from stock`;
    case 'inventory.batch_adjusted':
      return `Adjusted a batch of ${subject}`;
    case 'sale.recorded': {
      const items = Array.isArray(after?.items) ? after.items.length : 0;
      return `Recorded a sale of ${formatCurrency(str(after, 'total') || '0')} (${items} ${items === 1 ? 'product' : 'products'})`;
    }
    case 'sale.returned':
      return `Took back ${qty} of ${subject} from a customer`;
    case 'purchase.returned':
      return `Returned ${qty} of ${subject} to the supplier`;
    case 'expense.created':
      return `Added expense: ${str(after, 'category')}, ${formatCurrency(str(after, 'amount') || '0')}`;
    case 'expense.updated':
      return 'Edited an expense';
    case 'expense.deleted':
      return `Deleted expense: ${str(before, 'category')}, ${formatCurrency(str(before, 'amount') || '0')}`;
    case 'expense.category_created':
      return `Created expense category ${subject}`;
    case 'member.added':
      return `Added ${subject} as ${str(after, 'role')}`;
    case 'member.role_changed':
      return `Changed ${subject}'s role from ${str(before, 'role')} to ${str(after, 'role')}`;
    case 'member.invited':
      return `Invited ${subject} as ${str(after, 'role')}`;
    case 'member.invite_resent':
      return `Sent a new invite link to ${subject}`;
    case 'member.invite_cancelled':
      return `Cancelled the invite for ${subject}`;
    case 'member.joined':
      return `${subject} joined as ${str(after, 'role')} from an invite link`;
    case 'member.removed':
      return `Removed ${subject} from the shop`;
    case 'shop.profile_updated':
      return 'Edited the shop profile';
    case 'shop.logo_updated':
      return 'Changed the shop logo';
    case 'shop.document_uploaded':
      return 'Uploaded a shop document';
    case 'shop.approved':
      return 'Approved the shop';
    case 'shop.rejected':
      return 'Rejected the shop';
    case 'shop.suspended':
      return 'Suspended the shop';
    case 'shop.reactivated':
      return 'Reactivated the shop';
    case 'shop.removed':
      return 'Removed the shop';
    default:
      return entry.action.replace(/[._]/g, ' ');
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
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Audit log" description="Who did what in your shop, and when." />
      {activeShopUid ? (
        <AuditSection shopUid={activeShopUid} />
      ) : (
        <EmptySection
          title="No active shop"
          description="Select a shop from the switcher to see its history."
        />
      )}
    </div>
  );
}

function AuditSection({ shopUid }: { shopUid: string }) {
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
    return (
      <EmptySection
        title="Owner only"
        description="The audit log is for the shop owner — it records what everyone, managers included, has done."
      />
    );
  }

  const actorOptions: SelectOption<string>[] = [
    { value: ALL, label: 'Everyone' },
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
            options={PERIOD_OPTIONS}
          />
        </div>
        <div className="w-44">
          <Select
            size="sm"
            value={category}
            onChange={resetPage(setCategory)}
            options={CATEGORY_OPTIONS}
          />
        </div>
        <div className="w-48">
          <Select size="sm" value={actor} onChange={resetPage(setActor)} options={actorOptions} />
        </div>
      </div>

      {isError ? (
        <p className="text-sm text-rose-400">Unable to load the audit log.</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.entries.length === 0 ? (
        <EmptySection
          title="Nothing recorded"
          description="No changes match these filters. Try a longer period."
        />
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
  const category = entry.action.split('.')[0] ?? '';
  const rows = details(entry);

  return (
    <li className="flex gap-4 px-5 py-4">
      <div className="w-24 shrink-0 pt-0.5">
        <StatusPill
          label={CATEGORY_LABELS[category as AuditCategory] ?? category}
          tone={TONE_BY_CATEGORY[category] ?? 'neutral'}
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text-primary">{describe(entry)}</p>
        <p className="mt-0.5 text-xs text-text-muted">
          {entry.actor.name}
          {entry.actor.is_platform_admin ? ' (platform admin)' : ''} ·{' '}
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
