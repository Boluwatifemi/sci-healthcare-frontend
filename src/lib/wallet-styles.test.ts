// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { prepareWalletStyles } from './wallet-styles';

beforeEach(() => {
  document.head.innerHTML = '';
});

describe('prepareWalletStyles (#508)', () => {
  it('adds the element the wallet kit looks for, with the page nonce', () => {
    const script = document.createElement('script');
    script.setAttribute('nonce', 'abc123==');
    document.head.append(script);

    prepareWalletStyles();
    prepareWalletStyles();

    const styles = document.querySelectorAll<HTMLStyleElement>(
      'style[data-library]',
    );
    expect(styles).toHaveLength(1);
    expect(styles[0]!.nonce).toBe('abc123==');
  });

  it('still adds it where there is no nonce, as in development', () => {
    prepareWalletStyles();
    expect(document.querySelector('style[data-library]')).not.toBeNull();
  });
});
