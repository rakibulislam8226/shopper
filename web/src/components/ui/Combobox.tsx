import { FieldError } from '@components/ui/FieldError';
import { FieldLabel } from '@components/ui/FieldLabel';
import { cn } from '@lib/cn';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { CheckIcon, ChevronDownIcon, SearchIcon } from './icons';
import { Spinner } from './Spinner';

export interface ComboboxOption {
  value: string;
  label: string;
  /** Muted second line under the label, e.g. a SKU. */
  description?: string;
  /** Short right-aligned detail, e.g. "18 pcs". */
  meta?: string;
}

export interface ComboboxProps {
  label?: string;
  required?: boolean;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  error?: string;
  /** `md` (default) for forms; `sm` matches the `Select` in filter bars. */
  size?: 'sm' | 'md';
  /** Offers "Create '<query>'" when the typed text matches no option. */
  onCreate?: (label: string) => void;
  creating?: boolean;
  /**
   * Server-side search: called with the typed text (and '' when the list
   * closes). The caller feeds the matching `options` back; they are shown
   * as given, without filtering again here.
   */
  onQueryChange?: (query: string) => void;
  /** Results are being fetched for the current query. */
  loading?: boolean;
}

const FIELD_SIZE: Record<'sm' | 'md', string> = {
  sm: 'h-10 gap-2 px-3 text-sm',
  md: 'h-11 gap-2.5 px-3.5 text-[0.9375rem]',
};

/**
 * Searchable select (WAI-ARIA combobox pattern).
 *
 * Type to filter, ↑/↓ to move, Enter to pick, Esc to close. Options can
 * carry a description line and a right-aligned detail. With `onCreate`, a
 * "Create" row offers to add whatever was typed; with `onQueryChange`, the
 * search runs on the server instead of over `options`.
 */
export function Combobox({
  label,
  required,
  hint,
  value,
  onChange,
  options,
  placeholder,
  error,
  size = 'md',
  onCreate,
  creating = false,
  onQueryChange,
  loading = false,
}: ComboboxProps) {
  const { t } = useTranslation('nav');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    onQueryChange?.(query);
  }, [query, onQueryChange]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  // Keep the highlighted row visible while moving with the arrow keys.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const selected = options.find((option) => option.value === value);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered =
    normalizedQuery && !onQueryChange
      ? options.filter((option) =>
          `${option.label} ${option.description ?? ''}`.toLowerCase().includes(normalizedQuery),
        )
      : options;
  const exactMatch = options.some((option) => option.label.toLowerCase() === normalizedQuery);
  const showCreate = Boolean(onCreate) && normalizedQuery.length > 0 && !exactMatch;
  const rowCount = filtered.length + (showCreate ? 1 : 0);
  // Results can shrink under the highlight (e.g. a server search returns).
  const activeIndex = Math.min(active, Math.max(rowCount - 1, 0));

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const openList = () => {
    if (open) return;
    setOpen(true);
    setQuery('');
    setActive(
      Math.max(
        options.findIndex((option) => option.value === value),
        0,
      ),
    );
  };

  const pick = (index: number) => {
    const option = filtered[index];
    if (option) onChange(option.value);
    else if (showCreate) onCreate?.(query.trim());
    close();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!open) openList();
        else setActive(Math.min(activeIndex + 1, rowCount - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive(Math.max(activeIndex - 1, 0));
        break;
      case 'Enter':
        // Enter picks an option; it must never submit the surrounding form.
        event.preventDefault();
        if (open && rowCount > 0 && !(creating && activeIndex === filtered.length))
          pick(activeIndex);
        break;
      case 'Escape':
        if (open) {
          // Close the list only: preventDefault tells an enclosing Modal the
          // key was handled.
          event.preventDefault();
          close();
        }
        break;
      case 'Tab':
        close();
        break;
    }
  };

  return (
    <div className="flex flex-col gap-1.5" ref={rootRef}>
      {label && (
        <FieldLabel required={required} hint={hint}>
          {label}
        </FieldLabel>
      )}

      <div className="relative">
        <div
          onClick={() => inputRef.current?.focus()}
          className={cn(
            'flex cursor-text items-center rounded-lg border bg-inset shadow-xs transition-[border-color,box-shadow] duration-150',
            FIELD_SIZE[size],
            error
              ? 'border-rose-500/60'
              : open
                ? 'border-brand ring-4 ring-brand-ring'
                : 'border-edge-strong hover:border-text-faint/40',
          )}
        >
          {open && <SearchIcon className="h-4 w-4 shrink-0 text-text-faint" />}
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && rowCount > 0 ? `${listId}-${activeIndex}` : undefined}
            autoComplete="off"
            value={open ? query : (selected?.label ?? '')}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={openList}
            onKeyDown={handleKeyDown}
            placeholder={
              open && selected ? selected.label : (placeholder ?? t('ui.searchPlaceholder'))
            }
            className="w-full min-w-0 truncate bg-transparent text-text-primary outline-none placeholder:text-text-faint"
          />
          {loading && open ? (
            <Spinner className="h-4 w-4 shrink-0 text-text-faint" />
          ) : (
            <ChevronDownIcon
              className={cn(
                'h-4 w-4 shrink-0 text-text-faint transition-transform duration-150',
                open && 'rotate-180',
              )}
            />
          )}
        </div>

        {open && (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-30 mt-1.5 max-h-72 w-full origin-top animate-pop-in overflow-y-auto rounded-xl border border-edge-strong bg-elevated p-1 shadow-xl shadow-black/20"
          >
            {filtered.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <li
                  key={option.value}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  onPointerMove={() => setActive(index)}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => pick(index)}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors duration-75',
                    index === activeIndex && 'bg-panel',
                    isSelected ? 'text-text-primary' : 'text-text-secondary',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate', isSelected && 'font-medium')}>
                      {option.label}
                    </span>
                    {option.description && (
                      <span className="block truncate text-xs text-text-muted">
                        {option.description}
                      </span>
                    )}
                  </span>
                  {option.meta && (
                    <span className="shrink-0 text-xs text-text-muted tabular-nums">
                      {option.meta}
                    </span>
                  )}
                  <CheckIcon
                    className={cn(
                      'h-4 w-4 shrink-0 text-brand-text',
                      isSelected ? 'visible' : 'invisible',
                    )}
                  />
                </li>
              );
            })}

            {showCreate && (
              <li
                id={`${listId}-${filtered.length}`}
                role="option"
                aria-selected={false}
                aria-disabled={creating}
                onPointerMove={() => setActive(filtered.length)}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => !creating && pick(filtered.length)}
                className={cn(
                  'cursor-pointer rounded-lg px-2.5 py-2 text-sm text-brand-text',
                  filtered.length > 0 && 'border-t border-edge',
                  activeIndex === filtered.length && 'bg-panel',
                  creating && 'cursor-wait opacity-60',
                )}
              >
                {creating
                  ? t('common:creating')
                  : t('common:createOption', { value: query.trim() })}
              </li>
            )}

            {rowCount === 0 && (
              <li className="px-3 py-2 text-sm text-text-muted">
                {loading
                  ? t('common:searching')
                  : query.trim()
                    ? t('common:noMatches')
                    : t('common:nothingToShow')}
              </li>
            )}
          </ul>
        )}
      </div>

      <FieldError message={error} />
    </div>
  );
}
