import { FieldError } from '@components/ui/FieldError';
import { FieldLabel } from '@components/ui/FieldLabel';
import { type ReactNode } from 'react';

/** Shared chrome for the dashboard's form inputs. */
export const INPUT_CLASSES =
  'rounded-lg border border-edge-strong bg-inset px-3.5 py-3 text-base text-text-primary outline-none focus:border-indigo-500 focus:ring-4 focus:ring-brand-ring';

/** Amounts are never negative: drop a typed minus sign. */
function nonNegative(value: string): string {
  return value.replace(/-/g, '');
}

export function NumberField({
  label,
  required,
  hint,
  value,
  onChange,
  error,
  min,
  max,
  placeholder,
  integer = false,
  aside,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  min?: string;
  max?: string;
  placeholder?: string;
  /** Whole units only (stock quantities): no decimals, minimum 1 by default. */
  integer?: boolean;
  /** Small control shown at the right of the label row (e.g. a unit toggle). */
  aside?: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between gap-2">
        <FieldLabel required={required} hint={hint}>
          {label}
        </FieldLabel>
        {aside}
      </span>
      <input
        type="number"
        inputMode={integer ? 'numeric' : 'decimal'}
        min={min ?? (integer ? '1' : '0')}
        max={max}
        step={integer ? '1' : '0.01'}
        placeholder={placeholder}
        value={value}
        onChange={(event) =>
          onChange(
            integer ? event.target.value.replace(/\D/g, '') : nonNegative(event.target.value),
          )
        }
        required={required}
        className={INPUT_CLASSES}
      />
      <FieldError message={error} />
    </label>
  );
}

export function TextField({
  label,
  required,
  value,
  onChange,
  error,
  placeholder,
}: {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <FieldLabel required={required}>{label}</FieldLabel>
      <input
        type="text"
        value={value}
        maxLength={500}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        placeholder={placeholder}
        className={INPUT_CLASSES}
      />
      <FieldError message={error} />
    </label>
  );
}
