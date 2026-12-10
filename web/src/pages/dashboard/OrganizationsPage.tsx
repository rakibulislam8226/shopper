import { type MyShop, useMyShops, useSwitchShop } from '@api/auth';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Button } from '@components/ui/Button';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { useAuthStore } from '@stores/auth';
import { Navigate, useNavigate } from 'react-router-dom';

const ROLE_LABEL: Record<MyShop['role'], string> = {
  owner: 'Owner',
  manager: 'Manager',
  salesman: 'Staff',
};

const STATUS_COPY: Record<MyShop['status'], { label: string; tone: StatusTone }> = {
  active: { label: 'Active', tone: 'positive' },
  pending: { label: 'Under review', tone: 'neutral' },
  suspended: { label: 'Suspended', tone: 'negative' },
  rejected: { label: 'Rejected', tone: 'negative' },
  removed: { label: 'Removed', tone: 'negative' },
};

/**
 * Every shop the user belongs to, with a switch action. Only reachable (and
 * only in the nav) for someone with two or more shops; anyone else is sent
 * back to the dashboard.
 */
export function OrganizationsPage() {
  const navigate = useNavigate();
  const activeShopUid = useAuthStore((state) => state.activeShopUid);
  const { data, isLoading, isError } = useMyShops();
  const { switchTo, isPending, pendingUid } = useSwitchShop();

  if (isLoading) {
    return <p className="mx-auto max-w-4xl text-sm text-text-muted">Loading your shops…</p>;
  }
  if (isError) {
    return <p className="mx-auto max-w-4xl text-sm text-rose-400">Unable to load your shops.</p>;
  }
  if ((data?.shops.length ?? 0) < 2) return <Navigate to="/dashboard" replace />;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Organizations"
        description="The shops you work in. Switch to one to see and manage its data."
      />
      <ul className="divide-y divide-edge-strong rounded-2xl border border-edge-strong bg-card">
        {data?.shops.map((shop) => {
          const isCurrent = shop.uid === activeShopUid;
          const status = STATUS_COPY[shop.status];
          return (
            <li key={shop.uid} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-text-primary">{shop.name}</p>
                <p className="text-xs text-text-muted">Your role: {ROLE_LABEL[shop.role]}</p>
              </div>
              <StatusPill label={status.label} tone={status.tone} />
              {isCurrent ? (
                <span className="w-24 text-center text-sm font-medium text-brand-text">
                  Current
                </span>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-24"
                  disabled={shop.status !== 'active' || isPending}
                  isLoading={isPending && pendingUid === shop.uid}
                  loadingText="Switching…"
                  onClick={() => switchTo(shop.uid, () => void navigate('/dashboard'))}
                >
                  Switch
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
