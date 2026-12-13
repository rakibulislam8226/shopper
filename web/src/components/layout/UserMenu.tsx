import { Button, ButtonLink } from '@components/ui/Button';
import { signOut } from '@lib/session';
import { useAuthStore } from '@stores/auth';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

/** First letters of the user's name, for the avatar disc. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join('') || '?';
}

/** Signed-in navbar control: avatar button opening a profile panel. */
export function UserMenu() {
  const { t } = useTranslation('nav');
  const navigate = useNavigate();
  const name = useAuthStore((state) => state.name);
  const [open, setOpen] = useState(false);

  if (!name) return null;

  const handleSignOut = () => {
    setOpen(false);
    signOut();
    void navigate('/', { replace: true });
  };

  return (
    <div className="relative">
      <Button
        variant="plain"
        size="icon"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t('account.menu')}
        className="rounded-full bg-linear-to-br from-indigo-500 to-purple-600 font-bold text-white shadow-md shadow-indigo-500/20 hover:scale-105"
      >
        {initials(name)}
      </Button>

      {open ? (
        <>
          <button
            type="button"
            aria-label={t('account.closeMenu')}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 cursor-default"
          />

          <div
            role="menu"
            className="absolute right-0 z-50 mt-2 w-60 origin-top-right animate-pop-in overflow-hidden rounded-xl border border-edge-strong bg-elevated shadow-xl"
          >
            <div className="border-b border-edge px-4 py-3">
              <p className="truncate text-sm font-semibold text-text-primary">{name}</p>
            </div>

            <ButtonLink
              to="/dashboard/settings/appearance"
              variant="ghost"
              size="lg"
              fullWidth
              role="menuitem"
              onClick={() => setOpen(false)}
              className="justify-start rounded-none"
            >
              {t('items.appearance')}
            </ButtonLink>

            <Button
              variant="ghost"
              size="lg"
              fullWidth
              role="menuitem"
              onClick={handleSignOut}
              className="justify-start rounded-none border-t border-edge hover:text-rose-400"
            >
              {t('account.signOut')}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
