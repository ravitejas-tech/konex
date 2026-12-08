/**
 * Utility functions for date parsing and formatting in the user's local timezone (e.g. IST).
 * PocketBase dates ("YYYY-MM-DD HH:mm:ss.SSSZ") are in UTC.
 */

export function parseUtcDate(input: string | Date | null | undefined): Date | null {
  if (!input) return null;
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input;

  let str = String(input).trim();
  if (!str) return null;

  // PocketBase separates date and time with a space; normalise to ISO 8601 for every browser
  str = str.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:)/, '$1T$2');

  // If the ISO string lacks offset info (no 'Z', no '+', no '-' after time), append 'Z' to treat as UTC
  if (!str.endsWith('Z') && !str.includes('+') && !/T\d{2}:\d{2}:\d{2}.*[-+]/.test(str)) {
    // If it's a plain date without time (e.g. "2026-09-21"), leave as is or parse
    if (str.includes('T')) {
      str = str + 'Z';
    }
  }

  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(
  input: string | Date | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }
): string {
  const d = parseUtcDate(input);
  if (!d) return '—';
  return d.toLocaleString(undefined, options);
}

export function formatDate(
  input: string | Date | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }
): string {
  const d = parseUtcDate(input);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, options);
}

export function formatTime(
  input: string | Date | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }
): string {
  const d = parseUtcDate(input);
  if (!d) return '—';
  return d.toLocaleTimeString(undefined, options);
}
