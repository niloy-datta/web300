export const formatNumber = (value: number) => new Intl.NumberFormat('en').format(Math.round(value));

export function formatDuration(ms: number): string
{
  if (!ms || ms < 1000) return '0s';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** Change versus the previous period. `null` when there is nothing to compare with. */
export function growth(current: number, previous: number): number | null
{
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** Country flag from a two-letter code. Empty when the code is missing or invalid. */
export function flag(code: string | null | undefined): string
{
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...code.toUpperCase().split('').map((char) => 0x1f1e6 + char.charCodeAt(0) - 65));
}

export type Preset = 'today' | '7d' | '30d' | '90d' | 'custom';

export const PRESETS:
{ id: Preset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
  { id: 'custom', label: 'Custom' },
];

export type Range =
{ from: string; to: string };

/** Date range for a preset. `anchor` is "now", passed in so the result is stable between renders. */
export function rangeFor(preset: Preset, anchor: number, customFrom: string, customTo: string): Range | null
{
  const day = 86_400_000;
  if (preset === 'today')
  {
    const start = new Date(anchor);
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString(), to: new Date(anchor).toISOString() };
  }
  if (preset === 'custom')
  {
    if (!customFrom || !customTo) return null;
    const from = new Date(`${customFrom}T00:00:00`);
    const to = new Date(`${customTo}T00:00:00`);
    to.setDate(to.getDate() + 1);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return null;
    return { from: from.toISOString(), to: to.toISOString() };
  }
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  return { from: new Date(anchor - days * day).toISOString(), to: new Date(anchor).toISOString() };
}

export const isShortRange = (range: Range) => Date.parse(range.to) - Date.parse(range.from) <= 2 * 86_400_000;
