import { type MyShop, useMyShops, useSwitchShop } from '@api/auth';
import { CheckIcon, ChevronDownIcon } from '@components/ui/icons';
import { cn } from '@lib/cn';
import { useAuthStore } from '@stores/auth';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

/** Translation keys; resolved at render so a language switch applies. */
const ROLE_KEY: Record<MyShop['role'], string> = {
  owner: 'common:roles.owner',
  manager: 'common:roles.manager',
  salesman: 'common:roles.salesman',
};

const STATUS_KEY: Partial<Record<MyShop['status'], string>> = {
  pending: 'shop.status.pending',
  suspended: 'shop.status.suspended',
  rejected: 'shop.status.rejected',
};

function ShopAvatar({ shop, size = 'md' }: { shop: MyShop | undefined; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-7 w-7 text-[11px]' : 'h-9 w-9 text-xs';
  if (shop?.logo) {
    return <img src={shop.logo} alt="" className={cn(box, 'shrink-0 rounded-lg object-cover')} />;
  }
  const letters =
    (shop?.name ?? '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || '?';
  return (
    <span
      className={cn(
        box,
        'flex shrink-0 items-center justify-center rounded-lg bg-brand-soft font-bold text-brand-text ring-1 ring-brand-ring',
      )}
    >
      {letters}
    </span>
  );
}

/**
 * Sidebar shop switcher. Renders nothing unless the user belongs to two or
 * more shops — with one shop there is nothing to switch to. Shops that
 * aren't ACTIVE are listed (so the user knows they exist) but can't be
 * picked; the backend refuses them anyway.
 */
export function ShopSwitcher({
  collapsed = false,
  onSwitched,
}: {
  collapsed?: boolean;
  onSwitched?: () => void;
}) {
  const { t } = useTranslation('nav');
  const navigate = useNavigate();
  const activeShopUid = useAuthStore((state) => state.activeShopUid);
  const { data } = useMyShops();
  const { switchTo, isPending, pendingUid } = useSwitchShop();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const shops = data?.shops ?? [];
  if (shops.length < 2) return null;

  const current = shops.find((shop) => shop.uid === activeShopUid);

  const pick = (shop: MyShop) => {
    if (shop.uid === activeShopUid) {
      setOpen(false);
      return;
    }
    switchTo(shop.uid, () => {
      setOpen(false);
      onSwitched?.();
      void navigate('/dashboard');
    });
  };

  return (
    <div ref={rootRef} className={cn('relative', collapsed ? 'px-2' : 'px-3')}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={collapsed ? (current?.name ?? t('shop.switchShop')) : undefined}
        className={cn(
          'flex w-full cursor-pointer items-center rounded-xl border border-edge-strong bg-inset text-left transition-colors hover:bg-panel',
          collapsed ? 'justify-center p-1.5' : 'gap-3 px-2.5 py-2',
        )}
      >
        <ShopAvatar shop={current} size={collapsed ? 'sm' : 'md'} />
        {collapsed ? (
          <span className="sr-only">{t('shop.switchShop')}</span>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-medium tracking-wide text-text-muted uppercase">
                {t('shop.shop')}
              </span>
              <span className="block truncate text-sm font-semibold text-text-primary">
                {current?.name ?? t('shop.chooseShop')}
              </span>
            </span>
            <ChevronDownIcon
              className={cn(
                'h-4 w-4 shrink-0 text-text-muted transition-transform',
                open && 'rotate-180',
              )}
            />
          </>
        )}
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t('shop.yourShops')}
          className={cn(
            'absolute z-40 mt-1.5 w-64 origin-top animate-pop-in overflow-hidden rounded-xl border border-edge-strong bg-elevated p-1 shadow-xl shadow-black/20',
            collapsed ? 'top-0 left-full ml-2' : 'right-3 left-3 w-auto',
          )}
        >
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-text-muted uppercase">
            {t('shop.switchShop')}
          </p>
          {shops.map((shop) => {
            const isCurrent = shop.uid === activeShopUid;
            const unavailable = shop.status !== 'active';
            const loading = isPending && pendingUid === shop.uid;
            return (
              <button
                key={shop.uid}
                type="button"
                role="option"
                aria-selected={isCurrent}
                disabled={unavailable || isPending}
                onClick={() => pick(shop)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                  isCurrent ? 'bg-brand-soft' : 'hover:bg-panel',
                  unavailable ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                )}
              >
                <ShopAvatar shop={shop} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-text-secondary">
                    {shop.name}
                  </span>
                  <span className="block truncate text-xs text-text-muted">
                    {loading
                      ? t('shop.switching')
                      : t(STATUS_KEY[shop.status] ?? ROLE_KEY[shop.role])}
                  </span>
                </span>
                {isCurrent && <CheckIcon className="h-4 w-4 shrink-0 text-brand-text" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
