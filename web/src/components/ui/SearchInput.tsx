import { cn } from '@lib/cn';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { CloseIcon, SearchIcon } from './icons';
import { Spinner } from './Spinner';

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Shows a spinner while results for the current text are on their way. */
  loading?: boolean;
  /** Focus on "/" from anywhere on the page, like most modern apps. */
  shortcut?: boolean;
  className?: string;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/** List search box: icon, inline spinner, one-click clear, Escape clears. */
export function SearchInput({
  value,
  onChange,
  placeholder,
  loading = false,
  shortcut = true,
  className,
}: SearchInputProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!shortcut) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || isTypingTarget(event.target)) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [shortcut]);

  return (
    <div
      className={cn(
        'group flex h-11 items-center gap-2.5 rounded-lg border border-edge-strong bg-inset px-3.5 shadow-xs',
        'transition-[border-color,box-shadow] duration-150 hover:border-text-faint/40',
        'focus-within:border-brand focus-within:ring-4 focus-within:ring-brand-ring focus-within:hover:border-brand',
        className,
      )}
    >
      {loading ? (
        <Spinner className="h-4 w-4 shrink-0 text-text-faint" />
      ) : (
        <SearchIcon className="h-4 w-4 shrink-0 text-text-faint transition-colors group-focus-within:text-text-muted" />
      )}
      <input
        ref={inputRef}
        type="text"
        role="searchbox"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.preventDefault();
            onChange('');
          }
        }}
        placeholder={placeholder ?? t('common:search')}
        autoComplete="off"
        spellCheck={false}
        className="h-full w-full min-w-0 bg-transparent text-[0.9375rem] text-text-primary outline-none placeholder:text-text-faint"
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          aria-label={t('common:clearSearch')}
          className="-mr-1 shrink-0 rounded-md p-1 text-text-faint transition-colors hover:bg-panel hover:text-text-primary"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      ) : (
        shortcut && (
          <kbd className="hidden shrink-0 rounded border border-edge-strong px-1.5 font-sans text-[0.6875rem] text-text-faint sm:inline-block">
            /
          </kbd>
        )
      )}
    </div>
  );
}
