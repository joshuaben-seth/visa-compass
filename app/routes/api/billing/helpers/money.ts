import { HttpError } from '@/routes/api/shared/http.ts';

export function minor(value: unknown, currency: string) {
  if (!Intl.supportedValuesOf('currency').includes(currency))
    throw new HttpError(400, 'Choose a supported currency.');
  const digits =
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const parts = String(value).split('.');
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(String(value)) || (parts[1]?.length || 0) > digits)
    throw new HttpError(
      400,
      'Enter an amount in ' + currency + ' with the correct number of decimal places.',
    );
  return Number(parts[0]) * 10 ** digits + Number((parts[1] || '').padEnd(digits, '0'));
}

export function decimal(amount: number, currency: string) {
  const digits =
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  return (amount / 10 ** digits).toFixed(digits);
}
