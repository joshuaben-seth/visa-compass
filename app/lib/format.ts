export function formatDate(
  value: string | number | null | undefined,
  time = false,
): string {
  if (!value) return '';
  const normalized =
    typeof value === 'string' && /^\d{4}-\d\d-\d\d /.test(value)
      ? value.replace(' ', 'T') + 'Z'
      : value;
  const instant = new Date(normalized);
  return Number.isFinite(+instant)
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        ...(time ? { timeStyle: 'short' as const } : { timeZone: 'UTC' }),
      }).format(instant)
    : '';
}

export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
    : (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export function formatCurrency(amount: string | number, currency: string): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency,
    currencyDisplay: 'symbol',
    useGrouping: true,
  }).format(Number(amount));
}
