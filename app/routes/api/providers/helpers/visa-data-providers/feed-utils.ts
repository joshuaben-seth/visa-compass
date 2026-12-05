import { CatalogueError } from './catalogue-error.ts';
import countries from '@shared/countries.json';
import isoCountries from 'i18n-iso-countries/index.js';
import type { FeedResponse } from './feed-schemas.ts';

export const names = new Map(countries.map((c) => [c.code, c.name]));

export const code = (value: unknown) => {
  const raw = String(
    value && typeof value === 'object'
      ? 'value' in value
        ? value.value
        : 'code' in value
          ? value.code
          : value
      : value || '',
  ).toUpperCase();
  const iso = raw.length === 3 ? isoCountries.alpha3ToAlpha2(raw) : raw;
  if (!iso || !names.has(iso))
    throw new CatalogueError('Unrecognised country code in the catalogue');
  return iso;
};

export const list = (data: unknown, key: string): unknown[] => {
  const object =
    data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const nested =
    object.data && typeof object.data === 'object'
      ? (object.data as Record<string, unknown>)
      : {};
  const entries = Array.isArray(data)
    ? data
    : (object[key] ?? nested[key] ?? object.data);
  if (!Array.isArray(entries))
    throw new CatalogueError('Provider response did not contain ' + key);
  return entries;
};

export function secureSource(value: unknown) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

export function required(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim())
    throw new CatalogueError('Missing provider ' + label);
  return value.trim();
}

export async function get(url: string, headers: HeadersInit) {
  const response = await fetch(url, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw CatalogueError.response(response.status, true);
  return response.json<FeedResponse>();
}
