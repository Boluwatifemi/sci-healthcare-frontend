import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import ha from '@/messages/ha.json';
import sw from '@/messages/sw.json';
import yo from '@/messages/yo.json';
import type { Locale } from './config';

const messages: Record<Locale, Record<string, unknown>> = {
  en: en as unknown as Record<string, unknown>,
  fr: fr as unknown as Record<string, unknown>,
  ha: ha as unknown as Record<string, unknown>,
  sw: sw as unknown as Record<string, unknown>,
  yo: yo as unknown as Record<string, unknown>,
};

function readPath(catalogue: Record<string, unknown>, keys: string[]): unknown {
  let current: unknown = catalogue;
  for (const key of keys) {
    if (current && typeof current === 'object' && key in current) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  return current;
}

export function translateServer(
  locale: Locale,
  path: string,
  params?: Record<string, string | number>,
): string {
  const keys = path.split('.');
  let value = readPath(messages[locale], keys);
  if (value === undefined) value = readPath(messages.en, keys);
  if (typeof value !== 'string') return path;
  if (!params) return value;
  return value.replace(/{(\w+)}/g, (_, key: string) =>
    params[key] !== undefined ? String(params[key]) : `{${key}}`,
  );
}
