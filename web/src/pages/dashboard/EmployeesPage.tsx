import {
  type Invite,
  type InviteLinkData,
  type InviteRole,
  useCancelInvite,
  useCreateInvite,
  useInvites,
  useResendInvite,
} from '@api/invites';
import {
  type AddEmployeePayload,
  type Employee,
  type MembershipRole,
  useAddEmployee,
  useEmployees,
  useRemoveMember,
  useUpdateMemberRole,
} from '@api/memberships';
import { EmptySection } from '@components/dashboard/EmptySection';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Button } from '@components/ui/Button';
import { FieldError } from '@components/ui/FieldError';
import { LockIcon, PhoneIcon, UserIcon, UsersIcon } from '@components/ui/icons';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { SearchInput } from '@components/ui/SearchInput';
import { Select, type SelectOption } from '@components/ui/Select';
import { TableSkeleton } from '@components/ui/Skeleton';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { toFieldErrors } from '@lib/apiErrors';
import { cn } from '@lib/cn';
import { formatCurrency, formatDateTime } from '@lib/format';
import { useDebouncedValue } from '@lib/useDebouncedValue';
import { useAuthStore } from '@stores/auth';
import { type TFunction } from 'i18next';
import { type FormEvent, type InputHTMLAttributes, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

const PAGE_SIZE = 10;
/** Below this many characters, a search is too broad to be worth sending. */
const MIN_SEARCH_LENGTH = 2;

type TFn = TFunction;

const roleFilterOptions = (t: TFn): SelectOption<MembershipRole | 'all'>[] => [
  { value: 'all', label: t('allRoles') },
  { value: 'owner', label: t('common:roles.owner') },
  { value: 'manager', label: t('common:roles.manager') },
  { value: 'salesman', label: t('common:roles.salesman') },
];

const ROLE_TONE: Record<MembershipRole, StatusTone> = {
  owner: 'positive',
  manager: 'neutral',
  salesman: 'neutral',
};

const STATUS_TONE: Record<Employee['status'], StatusTone> = {
  active: 'positive',
  invited: 'neutral',
  removed: 'negative',
  resigned: 'negative',
};

const roleOptions = (
  t: TFn,
): { value: AddEmployeePayload['role']; label: string; description: string }[] => [
  { value: 'salesman', label: t('roleStaff'), description: t('roleStaffDesc') },
  { value: 'manager', label: t('common:roles.manager'), description: t('roleManagerDesc') },
];

export function EmployeesPage() {
  const { t } = useTranslation('employees');
  const activeShopUid = useAuthStore((state) => state.activeShopUid);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={t('title')} description={t('description')} />
      {activeShopUid ? (
        <EmployeesSection shopUid={activeShopUid} />
      ) : (
        <EmptySection title={t('noShop.title')} description={t('noShop.description')} />
      )}
    </div>
  );
}

function EmployeesSection({ shopUid }: { shopUid: string }) {
  const { t } = useTranslation('employees');
  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('invite');
  const [sharedLink, setSharedLink] = useState<InviteLinkData | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [removingEmployee, setRemovingEmployee] = useState<Employee | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [roleFilter, setRoleFilter] = useState<MembershipRole | 'all'>('all');
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebouncedValue(searchInput.trim());
  // A 1-character query is too broad to be worth a backend round trip — wait
  // for at least 2 before it's sent as a filter at all.
  const q = debouncedSearch.length >= MIN_SEARCH_LENGTH ? debouncedSearch : '';

  const { data, isLoading, isFetching, isError } = useEmployees(shopUid, {
    q,
    role: roleFilter === 'all' ? undefined : roleFilter,
    page,
    limit: PAGE_SIZE,
  });

  const viewerRole = data?.viewer_role;
  const canAddEmployees = viewerRole === 'owner' || viewerRole === 'manager';
  const invites = useInvites(shopUid, canAddEmployees);

  if (isError) {
    return <p className="text-sm text-rose-400">{t('loadError')}</p>;
  }

  /** Whether the viewer may change this member's role or remove them. */
  const canManage = (employee: Employee) => {
    if (viewerRole !== 'owner' && viewerRole !== 'manager') return false;
    if (employee.role === 'owner') return false;
    if (employee.role === 'manager' && viewerRole !== 'owner') return false;
    return true;
  };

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
          {searchInput.trim().length > 0 && searchInput.trim().length < MIN_SEARCH_LENGTH && (
            <p className="mt-1 text-xs text-text-faint">
              {t('common:typeToSearch', { count: MIN_SEARCH_LENGTH })}
            </p>
          )}
        </div>

        <div className="w-40 shrink-0">
          <Select
            className="cursor-pointer"
            size="md"
            value={roleFilter}
            onChange={(value) => {
              setRoleFilter(value);
              setPage(1);
            }}
            options={roleFilterOptions(t)}
          />
        </div>

        {canAddEmployees && (
          <Button variant="primary" size="lg" onClick={() => setShowAddModal(true)}>
            {t('addEmployee')}
          </Button>
        )}
      </div>

      {canAddEmployees && (invites.data?.length ?? 0) > 0 && (
        <PendingInvites
          shopUid={shopUid}
          invites={invites.data ?? []}
          canManageManagerInvites={viewerRole === 'owner'}
          onNewLink={setSharedLink}
        />
      )}

      {isLoading && !data ? (
        <TableSkeleton />
      ) : (
        <>
          <EmployeesTable
            employees={data?.members ?? []}
            canManage={canManage}
            onEditRole={setEditingEmployee}
            onRemove={setRemovingEmployee}
          />
          {data && <Pagination meta={data.meta} onPageChange={setPage} />}
        </>
      )}

      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title={t('addModal.title')}
        description={
          addMode === 'invite' ? t('addModal.inviteDescription') : t('addModal.directDescription')
        }
        size="xl"
      >
        <div className="mb-5 inline-flex rounded-lg border border-edge-strong bg-inset p-1 text-sm">
          {addModes(t).map((mode) => (
            <button
              key={mode.value}
              type="button"
              onClick={() => setAddMode(mode.value)}
              className={cn(
                'rounded-md px-3 py-1.5 font-medium transition-colors',
                addMode === mode.value
                  ? 'bg-card text-text-primary shadow-sm'
                  : 'text-text-muted hover:text-text-secondary',
              )}
            >
              {mode.label}
            </button>
          ))}
        </div>
        {addMode === 'invite' ? (
          <InviteForm
            shopUid={shopUid}
            canInviteManager={viewerRole === 'owner'}
            onCreated={(link) => {
              setShowAddModal(false);
              setSharedLink(link);
            }}
          />
        ) : (
          <AddEmployeeForm
            shopUid={shopUid}
            canAddManager={viewerRole === 'owner'}
            onAdded={() => setShowAddModal(false)}
          />
        )}
      </Modal>

      <Modal
        open={sharedLink !== null}
        onClose={() => setSharedLink(null)}
        title={t('shareModal.title')}
        description={
          sharedLink
            ? t('shareModal.description', {
                name: sharedLink.invite.name,
                expires: formatDateTime(sharedLink.invite.expires_at),
              })
            : undefined
        }
        size="md"
      >
        {sharedLink && <InviteLinkPanel link={sharedLink} onDone={() => setSharedLink(null)} />}
      </Modal>

      <Modal
        open={editingEmployee !== null}
        onClose={() => setEditingEmployee(null)}
        title={t('changeRole')}
        description={
          editingEmployee ? t('editModal.description', { name: editingEmployee.name }) : undefined
        }
        size="sm"
      >
        {editingEmployee && (
          <EditRoleForm
            shopUid={shopUid}
            employee={editingEmployee}
            canAssignManager={viewerRole === 'owner'}
            onDone={() => setEditingEmployee(null)}
          />
        )}
      </Modal>

      <Modal
        open={removingEmployee !== null}
        onClose={() => setRemovingEmployee(null)}
        title={t('removeModal.title')}
        description={
          removingEmployee
            ? t('removeModal.description', { name: removingEmployee.name })
            : undefined
        }
        size="sm"
      >
        {removingEmployee && (
          <RemoveMemberConfirm
            shopUid={shopUid}
            employee={removingEmployee}
            onDone={() => setRemovingEmployee(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function EmployeesTable({
  employees,
  canManage,
  onEditRole,
  onRemove,
}: {
  employees: Employee[];
  canManage: (employee: Employee) => boolean;
  onEditRole: (employee: Employee) => void;
  onRemove: (employee: Employee) => void;
}) {
  const { t } = useTranslation('employees');
  if (employees.length === 0) {
    return <EmptySection title={t('empty.title')} description={t('empty.description')} />;
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-edge-strong bg-card">
      <table className="w-full min-w-170 text-left text-sm">
        <thead>
          <tr className="border-b border-edge-strong text-xs text-text-muted">
            <th className="px-4 py-3 font-medium">{t('common:name')}</th>
            <th className="px-4 py-3 font-medium">{t('role')}</th>
            <th className="px-4 py-3 font-medium">{t('common:status')}</th>
            <th className="px-4 py-3 font-medium">{t('totalSales')}</th>
            <th className="px-4 py-3 font-medium">{t('lastLogin')}</th>
            <th className="px-4 py-3 font-medium">
              <span className="sr-only">{t('common:actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {employees.map((employee) => {
            return (
              <tr key={employee.user_uid} className="border-b border-edge-strong last:border-0">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-text-muted">
                      <UserIcon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text-secondary">{employee.name}</p>
                      <p className="truncate text-xs text-text-muted">{employee.phone}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <StatusPill
                    label={t(`common:roles.${employee.role}`)}
                    tone={ROLE_TONE[employee.role]}
                  />
                </td>
                <td className="px-4 py-3">
                  <StatusPill
                    label={t(`status.${employee.status}`)}
                    tone={STATUS_TONE[employee.status]}
                  />
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-text-secondary">
                  {formatCurrency(employee.total_sales)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-text-muted">
                  {formatDateTime(employee.last_login_at)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {canManage(employee) && (
                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => onEditRole(employee)}>
                        {t('changeRole')}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="text-rose-500 hover:text-rose-500"
                        onClick={() => onRemove(employee)}
                      >
                        {t('common:remove')}
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AddEmployeeForm({
  shopUid,
  canAddManager,
  onAdded,
}: {
  shopUid: string;
  canAddManager: boolean;
  onAdded: () => void;
}) {
  const { t } = useTranslation('employees');
  const addEmployee = useAddEmployee();
  const fieldErrors = toFieldErrors(addEmployee.error);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<AddEmployeePayload['role']>('salesman');

  const allRoleOptions = roleOptions(t);
  const availableRoleOptions = canAddManager
    ? allRoleOptions
    : allRoleOptions.filter((option) => option.value !== 'manager');

  // Only nag once the visitor has actually typed a confirmation — see
  // SignUpForm for the same rule on the registration form.
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (passwordsMismatch) return;

    addEmployee.mutate(
      { shopUid, name, phone, password, confirm_password: confirmPassword, role },
      {
        onSuccess: (response) => {
          if (!response.status) return;
          setName('');
          setPhone('');
          setPassword('');
          setConfirmPassword('');
          setRole('salesman');
          onAdded();
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-text-muted">{t('fullName')}</span>
          <div
            className={cn(
              'flex items-start gap-2.5 rounded-lg border bg-inset px-3.5 py-3 focus-within:ring-4',
              fieldErrors.name
                ? 'border-rose-500/60 focus-within:border-rose-500 focus-within:ring-rose-500/15'
                : 'border-edge-strong focus-within:border-indigo-500 focus-within:ring-brand-ring',
            )}
          >
            <UserIcon className="h-5 w-5 shrink-0 text-text-faint" />
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              className="w-full bg-transparent text-base text-text-primary outline-none"
            />
          </div>
          <FieldError message={fieldErrors.name} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-text-muted">{t('common:phone')}</span>
          <div
            className={cn(
              'flex items-center gap-2.5 rounded-lg border bg-inset px-3.5 py-3 focus-within:ring-4',
              fieldErrors.phone
                ? 'border-rose-500/60 focus-within:border-rose-500 focus-within:ring-rose-500/15'
                : 'border-edge-strong focus-within:border-indigo-500 focus-within:ring-brand-ring',
            )}
          >
            <PhoneIcon className="h-5 w-5 shrink-0 text-text-faint" />
            <input
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="01XXXXXXXXX"
              required
              className="w-full bg-transparent text-base text-text-primary outline-none placeholder:text-text-faint"
            />
          </div>
          <FieldError message={fieldErrors.phone} />
        </label>
      </div>

      <Select
        label={t('role')}
        icon={<UsersIcon className="h-5 w-5" />}
        value={role}
        onChange={setRole}
        options={availableRoleOptions}
        error={fieldErrors.role}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-text-muted">{t('initialPassword')}</span>
          <div
            className={cn(
              'flex items-center gap-2.5 rounded-lg border bg-inset px-3.5 py-3 focus-within:ring-4',
              fieldErrors.password
                ? 'border-rose-500/60 focus-within:border-rose-500 focus-within:ring-rose-500/15'
                : 'border-edge-strong focus-within:border-indigo-500 focus-within:ring-brand-ring',
            )}
          >
            <LockIcon className="h-5 w-5 shrink-0 text-text-faint" />
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
              className="w-full bg-transparent text-base text-text-primary outline-none"
            />
          </div>
          <FieldError message={fieldErrors.password} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-text-muted">{t('confirmPassword')}</span>
          <div
            className={cn(
              'flex items-center gap-2.5 rounded-lg border bg-inset px-3.5 py-3 focus-within:ring-4',
              passwordsMismatch || fieldErrors.confirm_password
                ? 'border-rose-500/60 focus-within:border-rose-500 focus-within:ring-rose-500/15'
                : 'border-edge-strong focus-within:border-indigo-500 focus-within:ring-brand-ring',
            )}
          >
            <LockIcon className="h-5 w-5 shrink-0 text-text-faint" />
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              minLength={8}
              required
              className="w-full bg-transparent text-base text-text-primary outline-none"
            />
          </div>
          <FieldError
            message={passwordsMismatch ? t('passwordMismatch') : fieldErrors.confirm_password}
          />
        </label>
      </div>

      <Button
        type="submit"
        size="lg"
        isLoading={addEmployee.isPending}
        loadingText={t('adding')}
        className="mt-1 self-end"
      >
        {t('addEmployee')}
      </Button>
    </form>
  );
}

type AddMode = 'invite' | 'direct';

const addModes = (t: TFn): { value: AddMode; label: string }[] => [
  { value: 'invite', label: t('addModal.modeInvite') },
  { value: 'direct', label: t('addModal.modeDirect') },
];

const INVITE_STATUS_TONE: Record<'pending' | 'expired', StatusTone> = {
  pending: 'neutral',
  expired: 'negative',
};

function IconInput({
  label,
  icon,
  error,
  ...input
}: {
  label: string;
  icon: ReactNode;
  error?: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-text-muted">{label}</span>
      <div
        className={cn(
          'flex items-center gap-2.5 rounded-lg border bg-inset px-3.5 py-3 focus-within:ring-4',
          error
            ? 'border-rose-500/60 focus-within:border-rose-500 focus-within:ring-rose-500/15'
            : 'border-edge-strong focus-within:border-indigo-500 focus-within:ring-brand-ring',
        )}
      >
        <span className="shrink-0 text-text-faint">{icon}</span>
        <input
          {...input}
          className="w-full bg-transparent text-base text-text-primary outline-none placeholder:text-text-faint"
        />
      </div>
      <FieldError message={error} />
    </label>
  );
}

function InviteForm({
  shopUid,
  canInviteManager,
  onCreated,
}: {
  shopUid: string;
  canInviteManager: boolean;
  onCreated: (link: InviteLinkData) => void;
}) {
  const { t } = useTranslation('employees');
  const createInvite = useCreateInvite();
  const fieldErrors = toFieldErrors(createInvite.error);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<InviteRole>('salesman');

  const allRoleOptions = roleOptions(t);
  const availableRoleOptions = canInviteManager
    ? allRoleOptions
    : allRoleOptions.filter((option) => option.value !== 'manager');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    createInvite.mutate(
      { shopUid, name, phone, role },
      {
        onSuccess: (response) => {
          if (!response.data) return;
          setName('');
          setPhone('');
          setRole('salesman');
          onCreated(response.data);
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <IconInput
          label={t('fullName')}
          icon={<UserIcon className="h-5 w-5" />}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          error={fieldErrors.name}
        />
        <IconInput
          label={t('common:phone')}
          icon={<PhoneIcon className="h-5 w-5" />}
          type="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="01XXXXXXXXX"
          required
          error={fieldErrors.phone}
        />
      </div>
      <Select
        label={t('role')}
        icon={<UsersIcon className="h-5 w-5" />}
        value={role}
        onChange={setRole}
        options={availableRoleOptions}
        error={fieldErrors.role}
      />
      <Button
        type="submit"
        size="lg"
        isLoading={createInvite.isPending}
        loadingText={t('creatingLink')}
        className="mt-1 self-end"
      >
        {t('createInviteLink')}
      </Button>
    </form>
  );
}

/** wa.me wants an international number without "+"; local BD numbers get 880. */
function whatsAppUrl(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  const international = /^01\d{9}$/.test(digits) ? `88${digits}` : digits;
  return `https://wa.me/${international}?text=${encodeURIComponent(text)}`;
}

function InviteLinkPanel({ link, onDone }: { link: InviteLinkData; onDone: () => void }) {
  const { t } = useTranslation('employees');
  const [copied, setCopied] = useState(false);
  const message = t('whatsappMessage', { url: link.invite_url });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.invite_url);
      setCopied(true);
    } catch {
      // Clipboard needs a secure context; the field below stays selectable.
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <input
        readOnly
        value={link.invite_url}
        onFocus={(event) => event.currentTarget.select()}
        aria-label={t('inviteLink')}
        className="w-full rounded-lg border border-edge-strong bg-inset px-3.5 py-3 font-mono text-sm text-text-secondary outline-none focus:border-indigo-500"
      />
      <p className="text-xs text-text-muted">{t('linkWarning', { name: link.invite.name })}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <a
          href={whatsAppUrl(link.invite.phone, message)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center rounded-lg border border-edge-strong px-4 py-2.5 text-sm font-medium text-text-secondary hover:bg-elevated"
        >
          {t('sendWhatsapp')}
        </a>
        <Button variant="secondary" size="lg" onClick={() => void copy()}>
          {copied ? t('common:copied') : t('copyLink')}
        </Button>
        <Button size="lg" onClick={onDone}>
          {t('done')}
        </Button>
      </div>
    </div>
  );
}

function PendingInvites({
  shopUid,
  invites,
  canManageManagerInvites,
  onNewLink,
}: {
  shopUid: string;
  invites: Invite[];
  canManageManagerInvites: boolean;
  onNewLink: (link: InviteLinkData) => void;
}) {
  const { t } = useTranslation('employees');
  const resend = useResendInvite();
  const cancel = useCancelInvite();

  return (
    <section className="rounded-2xl border border-edge-strong bg-card">
      <header className="border-b border-edge-strong px-4 py-3">
        <h2 className="text-sm font-semibold text-text-primary">{t('pending.title')}</h2>
        <p className="text-xs text-text-muted">{t('pending.description')}</p>
      </header>
      <ul className="divide-y divide-edge-strong">
        {invites.map((invite) => {
          const statusKey = invite.status === 'expired' ? 'expired' : 'pending';
          const canAct = invite.role !== 'manager' || canManageManagerInvites;
          const busy =
            (resend.isPending && resend.variables?.inviteUid === invite.uid) ||
            (cancel.isPending && cancel.variables?.inviteUid === invite.uid);
          return (
            <li key={invite.uid} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text-secondary">{invite.name}</p>
                <p className="truncate text-xs text-text-muted">
                  {invite.phone} · {t(`common:roles.${invite.role}`)} ·{' '}
                  {t('pending.invitedBy', { name: invite.invited_by })}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <StatusPill
                  label={t(`pending.status.${statusKey}`)}
                  tone={INVITE_STATUS_TONE[statusKey]}
                />
                <span className="text-xs whitespace-nowrap text-text-muted">
                  {invite.status === 'expired' ? t('pending.expired') : t('pending.expires')}{' '}
                  {formatDateTime(invite.expires_at)}
                </span>
              </div>
              {canAct && (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      resend.mutate(
                        { shopUid, inviteUid: invite.uid },
                        { onSuccess: (response) => response.data && onNewLink(response.data) },
                      )
                    }
                  >
                    {t('pending.newLink')}
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => cancel.mutate({ shopUid, inviteUid: invite.uid })}
                  >
                    {t('common:cancel')}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EditRoleForm({
  shopUid,
  employee,
  canAssignManager,
  onDone,
}: {
  shopUid: string;
  employee: Employee;
  canAssignManager: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation('employees');
  const updateRole = useUpdateMemberRole();
  const [role, setRole] = useState<'manager' | 'salesman'>(
    employee.role === 'manager' ? 'manager' : 'salesman',
  );

  const allRoleOptions = roleOptions(t);
  const availableRoleOptions = canAssignManager
    ? allRoleOptions
    : allRoleOptions.filter((option) => option.value !== 'manager');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateRole.mutate(
      { shopUid, userUid: employee.user_uid, role },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <Select
        label={t('role')}
        icon={<UsersIcon className="h-5 w-5" />}
        value={role}
        onChange={setRole}
        options={availableRoleOptions}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="lg" onClick={onDone}>
          {t('common:cancel')}
        </Button>
        <Button
          type="submit"
          size="lg"
          isLoading={updateRole.isPending}
          loadingText={t('common:saving')}
          disabled={role === employee.role}
        >
          {t('common:save')}
        </Button>
      </div>
    </form>
  );
}

function RemoveMemberConfirm({
  shopUid,
  employee,
  onDone,
}: {
  shopUid: string;
  employee: Employee;
  onDone: () => void;
}) {
  const { t } = useTranslation('employees');
  const removeMember = useRemoveMember();

  const handleRemove = () => {
    removeMember.mutate(
      { shopUid, userUid: employee.user_uid },
      { onSuccess: (response) => response.status && onDone() },
    );
  };

  return (
    <div className="flex justify-end gap-2">
      <Button variant="secondary" size="lg" onClick={onDone}>
        {t('common:cancel')}
      </Button>
      <Button
        variant="danger"
        size="lg"
        isLoading={removeMember.isPending}
        loadingText={t('removing')}
        onClick={handleRemove}
      >
        {t('common:remove')}
      </Button>
    </div>
  );
}
