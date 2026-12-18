/**
 * Number, size, duration and date formatting for the admin screens. Everything uses the
 * browser's locale; nothing here depends on a secure context.
 */

const counts = new Intl.NumberFormat();
const dateTimes = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const times = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
const relativeTimes = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

/** 1234 -> "1,234". */
export function formatCount(value: number): string {
  return counts.format(value);
}

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB'] as const;

/**
 * 536870912 -> "512 MiB". Binary units, as container memory limits are set in them; one decimal
 * below 100 so small changes stay visible.
 */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${BYTE_UNITS[unit]}`;
}

/** 7980 -> "2 h 13 min"; only the two largest units. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds);
  const parts: [number, string][] = [
    [Math.floor(seconds / 86_400), 'd'],
    [Math.floor((seconds % 86_400) / 3600), 'h'],
    [Math.floor((seconds % 3600) / 60), 'min'],
    [seconds % 60, 's'],
  ];
  const first = parts.findIndex(([amount]) => amount > 0);
  if (first === -1) return '0 s';
  return parts
    .slice(first, first + 2)
    .filter(([amount]) => amount > 0)
    .map(([amount, unit]) => `${amount} ${unit}`)
    .join(' ');
}

/** "18 Dec 2026, 10:00" in the browser's locale. */
export function formatDateTime(iso: string): string {
  return dateTimes.format(new Date(iso));
}

/** "10:00:05": for "updated at" notes. */
export function formatTime(epochMs: number): string {
  return times.format(new Date(epochMs));
}

const RELATIVE_STEPS: [limitSeconds: number, unitSeconds: number, Intl.RelativeTimeFormatUnit][] = [
  [60, 1, 'second'],
  [3600, 60, 'minute'],
  [86_400, 3600, 'hour'],
  [30 * 86_400, 86_400, 'day'],
  [365 * 86_400, 30 * 86_400, 'month'],
  [Infinity, 365 * 86_400, 'year'],
];

/** "5 minutes ago", "yesterday", "now". */
export function formatRelativeTime(iso: string, now = Date.now()): string {
  const seconds = (new Date(iso).getTime() - now) / 1000;
  const [, unitSeconds, unit] =
    RELATIVE_STEPS.find(([limit]) => Math.abs(seconds) < limit) ?? RELATIVE_STEPS.at(-1)!;
  return relativeTimes.format(Math.round(seconds / unitSeconds), unit);
}
