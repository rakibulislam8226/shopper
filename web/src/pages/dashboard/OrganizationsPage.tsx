import { type MyShop, useMyShops, useSwitchShop } from '@api/auth';
import { PageHeader } from '@components/dashboard/PageHeader';
import { Button } from '@components/ui/Button';
import { PageSkeleton } from '@components/ui/Skeleton';
import { StatusPill, type StatusTone } from '@components/ui/StatusPill';
import { useAuthStore } from '@stores/auth';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';

const STATUS_TONE: Record<MyShop['status'], StatusTone> = {
  active: 'positive',
  pending: 'neutral',
  suspended: 'negative',
  rejected: 'negative',
  removed: 'negative',
};

/**
 * Every shop the user belongs to, with a switch action. Only reachable (and
 * only in the nav) for someone with two or more shops; anyone else is sent
 * back to the dashboard.
 */
export function OrganizationsPage() {
  const { t } = useTranslation('settings');
  const navigate = useNavigate();
  const activeShopUid = useAuthStore((state) => state.activeShopUid);
  const { data, isLoading, isError } = useMyShops();
  const { switchTo, isPending, pendingUid } = useSwitchShop();

  if (isLoading) {
    return <PageSkeleton />;
  }
  if (isError) {
    return (
      <p className="mx-auto max-w-4xl text-sm text-rose-400">{t('organizations.loadError')}</p>
    );
  }
  if ((data?.shops.length ?? 0) < 2) return <Navigate to="/dashboard" replace />;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('organizations.title')} description={t('organizations.description')} />
      <ul className="divide-y divide-edge-strong rounded-2xl border border-edge-strong bg-card">
        {data?.shops.map((shop) => {
          const isCurrent = shop.uid === activeShopUid;
          return (
            <li key={shop.uid} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-text-primary">{shop.name}</p>
                <p className="text-xs text-text-muted">
                  {t('organizations.yourRole', { role: t(`common:roles.${shop.role}`) })}
                </p>
              </div>
              <StatusPill
                label={t(`organizations.status.${shop.status}`)}
                tone={STATUS_TONE[shop.status]}
              />
              {isCurrent ? (
                <span className="w-24 text-center text-sm font-medium text-brand-text">
                  {t('organizations.current')}
                </span>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-24"
                  disabled={shop.status !== 'active' || isPending}
                  isLoading={isPending && pendingUid === shop.uid}
                  loadingText={t('organizations.switching')}
                  onClick={() => switchTo(shop.uid, () => void navigate('/dashboard'))}
                >
                  {t('organizations.switch')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
