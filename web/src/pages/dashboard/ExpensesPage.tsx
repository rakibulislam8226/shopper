import {
  type Expense,
  useCreateExpenseCategory,
  useDeleteExpense,
  useExpenseCategories,
  useExpenses,
  useSaveExpense,
} from '@api/expenses';
import { useEmployees } from '@api/memberships';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Button } from '@components/ui/Button';
import { Combobox } from '@components/ui/Combobox';
import { FieldError } from '@components/ui/FieldError';
import { FieldLabel } from '@components/ui/FieldLabel';
import { INPUT_CLASSES, NumberField, TextField } from '@components/ui/FormFields';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { Select, type SelectOption } from '@components/ui/Select';
import { TableSkeleton } from '@components/ui/Skeleton';
import { toFieldErrors } from '@lib/apiErrors';
import { formatCurrency, formatDate, todayIsoDate } from '@lib/format';
import { useClampPage } from '@lib/useClampPage';
import { useAuthStore } from '@stores/auth';
import { type FormEvent, useMemo, useState } from 'react';

const PAGE_SIZE = 10;
const ALL = 'all';
const NO_STAFF = 'none';

type Period = 'month' | '30d' | 'last-month' | 'all';

const PERIOD_OPTIONS: SelectOption<Period>[] = [
  { value: 'month', label: 'This month' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'last-month', label: 'Last month' },
  { value: 'all', label: 'All time' },
];

function isoDate(value: Date): string {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

/** Inclusive local-date bounds for a period; `undefined` means unbounded. */
function periodRange(period: Period): { startDate?: string; endDate?: string } {
  const now = new Date();
  if (period === 'month') {
    return { startDate: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)) };
  }
  if (period === '30d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { startDate: isoDate(start) };
  }
  if (period === 'last-month') {
    return {
      startDate: isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      endDate: isoDate(new Date(now.getFullYear(), now.getMonth(), 0)),
    };
  }
  return {};
}

export function ExpensesPage() {
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Expenses" description="Rent, salaries, bills and other running costs." />
      {activeShopUid ? (
        <ExpensesSection shopUid={activeShopUid} />
      ) : (
        <EmptySection
          title="No active shop"
          description="Select a shop from the switcher to manage its expenses."
        />
      )}
    </div>
  );
}

function ExpensesSection({ shopUid }: { shopUid: string }) {
  const [period, setPeriod] = useState<Period>('month');
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);

  const range = useMemo(() => periodRange(period), [period]);
  const categories = useExpenseCategories(shopUid);
  const { data, isLoading, isError, error } = useExpenses(shopUid, {
    ...range,
    categoryUid: categoryFilter === ALL ? undefined : categoryFilter,
    page,
    limit: PAGE_SIZE,
  });
  useClampPage(data?.meta, setPage);

  if ((error as { httpStatus?: number } | null)?.httpStatus === 403) {
    return (
      <EmptySection
        title="Owner or manager only"
        description="Expenses are part of the shop's books. Ask the owner or a manager if you need to record one."
      />
    );
  }

  const categoryOptions: SelectOption<string>[] = [
    { value: ALL, label: 'All categories' },
    ...(categories.data ?? []).map((category) => ({ value: category.uid, label: category.name })),
  ];
  const topCategories = data?.summary.by_category.slice(0, 3) ?? [];

  return (
    <div className="flex flex-col gap-4">
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <article className="rounded-2xl border border-edge-strong bg-card p-4">
            <p className="text-sm text-text-muted">Total spent</p>
            <p className="mt-1 text-2xl font-semibold text-text-primary">
              {formatCurrency(data.summary.total_amount)}
            </p>
            <p className="mt-0.5 text-xs text-text-muted">
              {data.summary.count} {data.summary.count === 1 ? 'expense' : 'expenses'}
            </p>
          </article>
          {topCategories.map((category) => (
            <article
              key={category.uid}
              className="rounded-2xl border border-edge-strong bg-card p-4"
            >
              <p className="truncate text-sm text-text-muted">{category.name}</p>
              <p className="mt-1 text-2xl font-semibold text-text-secondary">
                {formatCurrency(category.amount)}
              </p>
              <p className="mt-0.5 text-xs text-text-muted">
                {Number(data.summary.total_amount) > 0
                  ? `${Math.round((Number(category.amount) / Number(data.summary.total_amount)) * 100)}% of total`
                  : '—'}
              </p>
            </article>
          ))}
        </div>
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
            options={PERIOD_OPTIONS}
          />
        </div>
        <div className="w-48 shrink-0">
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
        <div className="flex-1" />
        <Button variant="primary" size="lg" onClick={() => setEditing('new')}>
          Add expense
        </Button>
      </div>

      {isError ? (
        <p className="text-sm text-rose-400">Unable to load expenses.</p>
      ) : isLoading && !data ? (
        <TableSkeleton />
      ) : !data || data.expenses.length === 0 ? (
        <EmptySection
          title="No expenses found"
          description="Try a different period or category, or add an expense."
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
            <table className="w-full min-w-200 text-left text-sm">
              <thead>
                <tr className="border-b border-edge-strong text-xs text-text-muted">
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">Paid to</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Added by</th>
                  <th className="px-4 py-3 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.expenses.map((expense) => (
                  <tr key={expense.uid} className="border-b border-edge-strong last:border-0">
                    <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                      {formatDate(expense.expense_date)}
                    </td>
                    <td className="px-4 py-3 font-medium text-text-secondary">
                      {expense.category.name}
                    </td>
                    <td
                      className="max-w-72 truncate px-4 py-3 text-text-muted"
                      title={expense.description ?? ''}
                    >
                      {expense.description ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">{expense.staff?.name ?? '—'}</td>
                    <td className="px-4 py-3 font-medium whitespace-nowrap text-text-primary">
                      {formatCurrency(expense.amount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                      {expense.added_by_name}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setEditing(expense)}>
                          Edit
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="text-rose-500 hover:text-rose-500"
                          onClick={() => setDeleting(expense)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add expense' : 'Edit expense'}
        size="lg"
      >
        {editing !== null && (
          <ExpenseForm
            shopUid={shopUid}
            expense={editing === 'new' ? undefined : editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Delete expense?"
        size="sm"
      >
        {deleting && (
          <DeleteExpense shopUid={shopUid} expense={deleting} onDone={() => setDeleting(null)} />
        )}
      </Modal>
    </div>
  );
}

function ExpenseForm({
  shopUid,
  expense,
  onDone,
}: {
  shopUid: string;
  expense?: Expense;
  onDone: () => void;
}) {
  const categories = useExpenseCategories(shopUid);
  const createCategory = useCreateExpenseCategory();
  const employees = useEmployees(shopUid, { limit: 100 });
  const save = useSaveExpense();
  const fieldErrors = toFieldErrors(save.error);

  const [categoryUid, setCategoryUid] = useState(expense?.category.uid ?? '');
  const [amount, setAmount] = useState(expense?.amount ?? '');
  const [expenseDate, setExpenseDate] = useState(expense?.expense_date ?? todayIsoDate());
  const [description, setDescription] = useState(expense?.description ?? '');
  const [staffUid, setStaffUid] = useState(expense?.staff?.uid ?? NO_STAFF);

  const categoryOptions = (categories.data ?? []).map((category) => ({
    value: category.uid,
    label: category.name,
  }));
  const staffOptions = [
    { value: NO_STAFF, label: 'Not a staff payment' },
    ...(employees.data?.members ?? []).map((member) => ({
      value: member.user_uid,
      label: member.name,
    })),
  ];
  // Keep a past staff member selectable on edit even if they've left.
  if (expense?.staff && !staffOptions.some((option) => option.value === expense.staff?.uid)) {
    staffOptions.push({ value: expense.staff.uid, label: expense.staff.name });
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate(
      {
        shopUid,
        expenseUid: expense?.uid,
        category_uid: categoryUid,
        amount,
        expense_date: expenseDate,
        description: description.trim() || null,
        staff_uid: staffUid === NO_STAFF ? null : staffUid,
      },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <Combobox
        label="Category"
        required
        hint="Search for one, or type a new name to create it (e.g. Rent, Salary, Electricity)."
        value={categoryUid}
        onChange={setCategoryUid}
        options={categoryOptions}
        placeholder="Search or create a category…"
        error={fieldErrors.category_uid}
        onCreate={(name) =>
          createCategory.mutate(
            { shopUid, name },
            { onSuccess: (response) => response.data && setCategoryUid(response.data.uid) },
          )
        }
        creating={createCategory.isPending}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <NumberField
          label="Amount"
          required
          value={amount}
          onChange={setAmount}
          error={fieldErrors.amount}
          min="0.01"
        />
        <label className="flex flex-col gap-1.5">
          <FieldLabel required>Date</FieldLabel>
          <input
            type="date"
            value={expenseDate}
            max={todayIsoDate()}
            required
            onChange={(event) => setExpenseDate(event.target.value)}
            className={INPUT_CLASSES}
          />
          <FieldError message={fieldErrors.expense_date} />
        </label>
      </div>

      <Select
        label="Paid to staff member"
        value={staffUid}
        onChange={setStaffUid}
        options={staffOptions}
        error={fieldErrors.staff_uid}
      />

      <TextField
        label="Description"
        value={description}
        onChange={setDescription}
        error={fieldErrors.description}
        placeholder="Optional — e.g. December electricity bill"
      />

      <Button
        type="submit"
        size="lg"
        isLoading={save.isPending}
        loadingText="Saving…"
        disabled={!categoryUid}
        className="mt-1 self-end"
      >
        {expense ? 'Save changes' : 'Add expense'}
      </Button>
    </form>
  );
}

function DeleteExpense({
  shopUid,
  expense,
  onDone,
}: {
  shopUid: string;
  expense: Expense;
  onDone: () => void;
}) {
  const remove = useDeleteExpense();

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-text-secondary">
        {expense.category.name} · {formatCurrency(expense.amount)} on{' '}
        {formatDate(expense.expense_date)} will be removed from every total.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="lg" onClick={onDone}>
          Cancel
        </Button>
        <Button
          variant="danger"
          size="lg"
          isLoading={remove.isPending}
          loadingText="Deleting…"
          onClick={() =>
            remove.mutate(
              { shopUid, expenseUid: expense.uid },
              { onSuccess: (response) => response.status && onDone() },
            )
          }
        >
          Delete
        </Button>
      </div>
    </div>
  );
}
