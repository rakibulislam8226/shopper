import { cn } from '@lib/cn';
import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { CloseIcon } from './icons';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  size?: ModalSize;
  children: ReactNode;
}

/**
 * Reusable overlay dialog, shared by every "add/edit X" flow in the
 * dashboard. Locks page scroll while open, portals to `document.body` so it
 * stacks above the layout, and animates in and out.
 *
 * Closes on Escape or a backdrop click.
 */
export function Modal({ open, onClose, title, description, size = 'md', children }: ModalProps) {
  const { t } = useTranslation();
  const titleId = useId();
  // Callers usually render content only while open (`{item && <Form />}`);
  // keep the last open content so the panel doesn't empty during its exit.
  const [shown, setShown] = useState(children);
  if (open && shown !== children) setShown(children);

  useEffect(() => {
    if (!open) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      // A field that used Escape itself (closing its own dropdown) marks it handled.
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            className="absolute inset-0 bg-scrim backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            onClick={(event) => event.stopPropagation()}
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 4 }}
            transition={{ type: 'spring', duration: 0.28, bounce: 0.12 }}
            className={cn(
              'relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl',
              'border border-edge-strong bg-elevated shadow-2xl shadow-black/30',
              SIZE_CLASSES[size],
            )}
          >
            {(title ?? description) && (
              <div className="flex items-start justify-between gap-4 border-b border-edge px-5 py-4 sm:px-6 sm:py-5">
                <div className="min-w-0">
                  {title && (
                    <h2
                      id={titleId}
                      className="text-base font-semibold tracking-tight text-text-primary sm:text-lg"
                    >
                      {title}
                    </h2>
                  )}
                  {description && (
                    <p className="mt-1 text-sm leading-relaxed text-text-muted">{description}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('common:close')}
                  className="-mr-1.5 shrink-0 rounded-lg p-1.5 text-text-muted transition-colors hover:bg-panel hover:text-text-primary"
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>
            )}

            <div className="overflow-y-auto px-5 py-5 sm:px-6">{open ? children : shown}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
