import { useShopStatus } from '@api/shops';
import { WarningIcon } from '@components/ui/icons';
import { Spinner } from '@components/ui/Spinner';
import { useAuthStore } from '@stores/auth';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const STATUS_MESSAGE_KEYS = ['pending', 'suspended', 'rejected', 'removed'];

/** Blocks every dashboard screen until the active shop is ACTIVE. */
export function OrganizationGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation('nav');
  const activeShopUid = useAuthStore((state) => state.activeShopUid);
  const { data: shop, isLoading } = useShopStatus(activeShopUid);

  if (!activeShopUid) return children;
  // Hold the screen until the status is known: a non-active shop's data
  // calls are refused, so rendering early would only flash errors.
  if (isLoading) {
    return (
      <div
        className="flex justify-center py-24 text-text-faint"
        role="status"
        aria-label={t('common:loading')}
      >
        <Spinner className="h-5 w-5" />
      </div>
    );
  }
  if (shop && shop.status !== 'active') {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-edge-strong bg-card px-6 py-16 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-elevated text-amber-500">
          <WarningIcon className="h-6 w-6" />
        </span>
        <h2 className="text-base font-semibold text-text-secondary">
          {t(STATUS_MESSAGE_KEYS.includes(shop.status) ? `gate.${shop.status}` : 'gate.inactive')}
        </h2>
        <p className="max-w-sm text-sm leading-relaxed text-text-muted">
          {shop.rejection_reason || t('gate.contactAdmin')}
        </p>
      </div>
    );
  }

  return children;
}
