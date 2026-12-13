import i18n, { currentLanguage } from '@/i18n';

/**
 * Display-only formatters — never used for further arithmetic. Money stays a
 * string end-to-end (see `MemberPublic.total_sales` in
 * `app/modules/memberships/schemas.py`) specifically so nothing downstream
 * is tempted to do float math on it; this only ever turns it into text.
 */

const CURRENCY_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** `"1234.5"` -> `"৳1,234.50"`. */
export function formatCurrency(amount: string): string {
  return `৳${CURRENCY_FORMATTER.format(Number(amount))}`;
}

/**
 * Dates follow the interface language: Bangla month names in Bangla, with
 * Latin digits in both languages so figures read the same everywhere.
 */
function locale(): string {
  return currentLanguage() === 'bn' ? 'bn-BD-u-nu-latn' : 'en-GB';
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function dateFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale()}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale(), options);
    formatters.set(key, formatter);
  }
  return formatter;
}

/** An ISO timestamp for display, or "Never" for a null one (e.g. no login yet). */
export function formatDateTime(iso: string | null): string {
  return iso
    ? dateFormatter({ dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
    : i18n.t('common:never');
}

/** A `YYYY-MM-DD` calendar date for display, read as local — not UTC midnight,
 * which would show the previous day west of Greenwich. */
export function formatDate(isoDate: string): string {
  const [year = 0, month = 1, day = 1] = isoDate.split('-').map(Number);
  return dateFormatter({ dateStyle: 'medium' }).format(new Date(year, month - 1, day));
}

/** Any Intl date format in the interface language (charts, short labels). */
export function formatDateWith(date: Date, options: Intl.DateTimeFormatOptions): string {
  return dateFormatter(options).format(date);
}

/** Today as `YYYY-MM-DD` in local time — the value an `<input type="date">` uses. */
export function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}
