import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from '@/i18n/config';

import { MAX_ITEMS, unseenItems, WHATS_NEW } from './whats-new';

const ENTRIES = [
  { id: '2026-03-02', items: ['c'] },
  { id: '2026-02-01-2', items: ['b2'] },
  { id: '2026-02-01', items: ['b'] },
  { id: '2026-01-01', items: ['a'] },
];

describe('WHATS_NEW', () => {
  it('is newest first with unique, well-formed ids', () => {
    const ids = WHATS_NEW.map((entry) => entry.id);
    for (const id of ids) expect(id).toMatch(/^\d{4}-\d{2}-\d{2}(-[2-9])?$/);
    expect(ids).toEqual([...new Set(ids)].sort().reverse());
  });

  // `ha` is a stub catalogue that falls back to English everywhere.
  it.each(['en', 'fr', 'sw', 'yo'] as const)(
    'has text for every item in %s',
    (locale) => {
      const { items } = messages[locale].whatsNew as {
        items: Record<string, string>;
      };
      for (const entry of WHATS_NEW) {
        for (const item of entry.items) {
          expect(items[item], item).toBeTruthy();
        }
      }
    },
  );
});

describe('unseenItems', () => {
  it('shows everything newer than the last entry seen', () => {
    expect(unseenItems(ENTRIES, '2026-02-01', true)).toEqual(['c', 'b2']);
    expect(unseenItems(ENTRIES, '2026-03-02', true)).toEqual([]);
  });

  it('shows nothing on a first visit', () => {
    expect(unseenItems(ENTRIES, null, false)).toEqual([]);
  });

  it('shows the latest entry to a browser from before the list existed', () => {
    expect(unseenItems(ENTRIES, null, true)).toEqual(['c']);
  });

  it('caps a long absence', () => {
    const many = Array.from({ length: 9 }, (_, index) => ({
      id: `2026-01-0${9 - index}`,
      items: [`item-${index}`],
    }));
    expect(unseenItems(many, '2025-12-31', true)).toHaveLength(MAX_ITEMS);
  });
});

describe('whatsNew.markSeen', () => {
  let values: Map<string, string>;

  beforeEach(() => {
    values = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('records the latest entry and never moves backwards', async () => {
    const { whatsNew } = await import('./whats-new');
    whatsNew.markSeen();
    expect(values.get('sci:whats-new-seen')).toBe(WHATS_NEW[0]!.id);

    values.set('sci:whats-new-seen', '9999-01-01');
    whatsNew.markSeen();
    expect(values.get('sci:whats-new-seen')).toBe('9999-01-01');
  });
});
