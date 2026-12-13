import { useTheme } from '@app/themeContext';
import { SearchIcon } from '@components/ui/icons';
import { changeLanguage, useLanguage } from '@lib/language';
import { signOut } from '@lib/session';
import { Command } from 'cmdk';
import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { LANGUAGES } from '@/i18n';

import { type NavItem } from './navigation';
import { useVisibleNav } from './useVisibleNav';

/** Every page reachable from the sidebar, with its parent's label for context. */
function leaves(items: NavItem[], parent?: string): { item: NavItem; parent?: string }[] {
  return items.flatMap((item) =>
    item.children ? leaves(item.children, item.label) : [{ item, parent }],
  );
}

const ITEM_CLASSES =
  'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-text-secondary ' +
  'data-[selected=true]:bg-panel data-[selected=true]:text-text-primary';

function ItemIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0 text-text-faint"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Ctrl/⌘ K: jump to any page or run a quick action from the keyboard. */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('nav');
  const language = useLanguage();
  const otherLanguage = LANGUAGES.find((option) => option.value !== language) ?? LANGUAGES[0];
  const navigate = useNavigate();
  const sections = useVisibleNav();
  const { resolved, setMode } = useTheme();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  const themeLabel = resolved === 'dark' ? t('palette.switchToLight') : t('palette.switchToDark');

  const run = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-60 flex items-start justify-center px-4 pt-[12vh]">
          <motion.div
            className="absolute inset-0 bg-scrim backdrop-blur-[2px]"
            onClick={() => onOpenChange(false)}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t('palette.label')}
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-edge-strong bg-elevated shadow-2xl shadow-black/40"
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -4 }}
            transition={{ type: 'spring', duration: 0.24, bounce: 0.1 }}
          >
            <Command
              loop
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  onOpenChange(false);
                }
              }}
            >
              <div className="flex items-center gap-3 border-b border-edge px-4">
                <SearchIcon className="h-4 w-4 shrink-0 text-text-faint" />
                <Command.Input
                  autoFocus
                  placeholder={t('palette.placeholder')}
                  className="h-13 w-full bg-transparent text-[0.9375rem] text-text-primary outline-none placeholder:text-text-faint"
                />
                <kbd className="shrink-0 rounded border border-edge-strong px-1.5 py-0.5 font-sans text-[0.6875rem] text-text-faint">
                  Esc
                </kbd>
              </div>

              <Command.List className="max-h-80 overflow-y-auto p-2 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-1.5 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-text-faint">
                <Command.Empty className="px-3 py-8 text-center text-sm text-text-muted">
                  {t('palette.noResults')}
                </Command.Empty>

                <Command.Group heading={t('palette.pages')}>
                  {sections.flatMap((section) =>
                    leaves(section.items).map(({ item, parent }) => (
                      <Command.Item
                        key={item.path}
                        value={`${parent ? t(parent) : ''} ${t(item.label)}`}
                        onSelect={() => run(() => void navigate(item.path ?? '/dashboard'))}
                        className={ITEM_CLASSES}
                      >
                        <ItemIcon>{item.icon}</ItemIcon>
                        <span className="flex-1">{t(item.label)}</span>
                        {parent && <span className="text-xs text-text-faint">{t(parent)}</span>}
                      </Command.Item>
                    )),
                  )}
                </Command.Group>

                <Command.Group heading={t('palette.actions')}>
                  <Command.Item
                    value={`theme toggle dark light mode ${themeLabel}`}
                    onSelect={() => run(() => setMode(resolved === 'dark' ? 'light' : 'dark'))}
                    className={ITEM_CLASSES}
                  >
                    <ItemIcon>
                      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                    </ItemIcon>
                    {themeLabel}
                  </Command.Item>
                  <Command.Item
                    value={`language switch bangla english ${otherLanguage?.label ?? ''}`}
                    onSelect={() => run(() => otherLanguage && changeLanguage(otherLanguage.value))}
                    className={ITEM_CLASSES}
                  >
                    <ItemIcon>
                      <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
                    </ItemIcon>
                    {t('palette.switchLanguage', { language: otherLanguage?.label })}
                  </Command.Item>
                  <Command.Item
                    value={`log out sign out ${t('account.logOut')}`}
                    onSelect={() =>
                      run(() => {
                        signOut();
                        void navigate('/', { replace: true });
                      })
                    }
                    className={ITEM_CLASSES}
                  >
                    <ItemIcon>
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
                    </ItemIcon>
                    {t('account.logOut')}
                  </Command.Item>
                </Command.Group>
              </Command.List>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
