import { describe, expect, it } from 'vitest';

import {
  contentSecurityPolicy,
  contentSecurityPolicyHeaderName,
  CSP_NONCE_PLACEHOLDER,
  CSP_REPORT_PATH,
  REPORTING_ENDPOINTS,
  TRUSTED_TYPES_POLICY,
} from './csp';
import { WALLET_INSTALL_ORIGINS } from './wallet-guidance';
import { FX_RATES_ORIGIN, FX_RATES_URL } from './local-currency';

/**
 * The policy is a pure function of the build environment so it can be
 * asserted here, in Node, without a browser. The Playwright suite then
 * checks the header the running app actually sends
 * (tests/e2e/security-headers.spec.ts).
 */

const BASE_ENV = {
  NEXT_PUBLIC_API_URL: 'https://api.example.test',
  NEXT_PUBLIC_STELLAR_NETWORK: 'testnet',
  NEXT_PUBLIC_SOROBAN_RPC_URL: 'https://soroban-testnet.stellar.org',
  NEXT_PUBLIC_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
  NEXT_PUBLIC_REGISTRY_CONTRACT_ID: `C${'A'.repeat(55)}`,
};

function directives(policy: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of policy.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    if (name) {
      map.set(name, values.join(' '));
    }
  }
  return map;
}

describe('contentSecurityPolicy', () => {
  it('includes the Trusted Types directives (#147)', () => {
    const csp = contentSecurityPolicy(BASE_ENV);
    const map = directives(csp);

    expect(map.get('require-trusted-types-for')).toBe("'script'");
    expect(map.get('trusted-types')).toBe(
      `default ${TRUSTED_TYPES_POLICY} 'allow-duplicates'`,
    );
  });

  it('keeps Trusted Types in the same policy as the script sources', () => {
    const csp = contentSecurityPolicy(BASE_ENV);
    expect(directives(csp).get('script-src')).toContain("'self'");

    // No wildcard policy: a permissive `trusted-types *` would turn every
    // string into TrustedHTML and make the directive decorative.
    expect(directives(csp).get('trusted-types')).not.toContain('*');
  });

  it('allows exactly the origins the app calls', () => {
    const csp = contentSecurityPolicy({
      ...BASE_ENV,
      NEXT_PUBLIC_SENTRY_DSN: 'https://key@sentry.example.test/42',
      NEXT_PUBLIC_PLAUSIBLE_DOMAIN: 'stats.example.test',
    });
    const map = directives(csp);

    expect(map.get('connect-src')).toContain('https://api.example.test');
    expect(map.get('connect-src')).toContain(
      'https://soroban-testnet.stellar.org',
    );
    expect(map.get('connect-src')).toContain(
      'https://horizon-testnet.stellar.org',
    );
    expect(map.get('connect-src')).toContain('https://albedo.link');
    expect(map.get('connect-src')).toContain('https://wallet.xbull.app');
    expect(map.get('connect-src')).toContain('https://plausible.io');
    expect(map.get('connect-src')).toContain('https://sentry.example.test');
    expect(map.get('img-src')).toContain('https://tile.openstreetmap.org');
    expect(map.get('img-src')).toContain('https://stellar.creit.tech');

    // The no-wallet guidance may only link to hosts this policy allows (#317).
    for (const origin of WALLET_INSTALL_ORIGINS) {
      expect(map.get('connect-src')).toContain(origin);
    }
  });

  it('allows the exchange-rate origin the local-currency estimate fetches (#132)', () => {
    const map = directives(contentSecurityPolicy(BASE_ENV));
    expect(map.get('connect-src')).toContain(FX_RATES_ORIGIN);
    expect(new URL(FX_RATES_URL).origin).toBe(FX_RATES_ORIGIN);
  });

  it('picks Horizon from the network', () => {
    const publicNet = contentSecurityPolicy({
      ...BASE_ENV,
      NEXT_PUBLIC_STELLAR_NETWORK: 'public',
    });
    expect(directives(publicNet).get('connect-src')).toContain(
      'https://horizon.stellar.org',
    );

    const futurenet = contentSecurityPolicy({
      ...BASE_ENV,
      NEXT_PUBLIC_STELLAR_NETWORK: 'futurenet',
    });
    expect(directives(futurenet).get('connect-src')).toContain(
      'https://horizon-futurenet.stellar.org',
    );
  });

  it('does not allow WalletConnect or analytics when they are not configured', () => {
    const map = directives(contentSecurityPolicy(BASE_ENV));
    expect(map.get('connect-src')).not.toContain('relay.walletconnect.com');
    expect(map.get('connect-src')).not.toContain('plausible.io');
    expect(map.get('img-src')).not.toContain('walletconnect.com');
  });

  it('adds WalletConnect origins only with a project id', () => {
    const map = directives(
      contentSecurityPolicy({
        ...BASE_ENV,
        NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: 'project-id',
      }),
    );
    expect(map.get('connect-src')).toContain('https://relay.walletconnect.com');
    expect(map.get('connect-src')).toContain('wss://relay.walletconnect.com');
    expect(map.get('frame-src')).toContain('https://verify.walletconnect.com');
  });

  it('allows the configured SEP-24 anchors and nothing else (#196)', () => {
    const anchor = {
      name: 'Test Anchor',
      domain: 'anchor.example.test',
      countries: ['NG'],
      assetCode: 'USDC',
      assetIssuer: `G${'A'.repeat(55)}`,
    };

    const configured = directives(
      contentSecurityPolicy({
        ...BASE_ENV,
        NEXT_PUBLIC_SEP24_ANCHORS: JSON.stringify([anchor]),
      }),
    ).get('connect-src');
    expect(configured).toContain('https://anchor.example.test');
    expect(configured).toContain('https://*.anchor.example.test');

    // Malformed anchor config must not widen the policy.
    const broken = directives(
      contentSecurityPolicy({ ...BASE_ENV, NEXT_PUBLIC_SEP24_ANCHORS: '{' }),
    ).get('connect-src');
    expect(broken).toBe(
      directives(contentSecurityPolicy(BASE_ENV)).get('connect-src'),
    );
  });

  it('adds the development-only allowances only in development', () => {
    expect(
      directives(contentSecurityPolicy(BASE_ENV, true)).get('script-src'),
    ).toContain("'unsafe-eval'");
    expect(
      directives(contentSecurityPolicy(BASE_ENV, false)).get('script-src'),
    ).not.toContain("'unsafe-eval'");
  });

  it('keeps the page unframeable and plugins off', () => {
    const map = directives(contentSecurityPolicy(BASE_ENV));
    expect(map.get('default-src')).toBe("'self'");
    expect(map.get('frame-ancestors')).toBe("'none'");
    expect(map.get('object-src')).toBe("'none'");
    expect(map.get('base-uri')).toBe("'self'");
    expect(map.get('form-action')).toBe("'self'");
    expect(map.get('worker-src')).toBe("'self'");
  });
});

describe('inline script and style (#508)', () => {
  it('has no unsafe- directive in a production build', () => {
    const csp = contentSecurityPolicy({
      ...BASE_ENV,
      NEXT_PUBLIC_SENTRY_DSN: 'https://key@sentry.example.test/42',
      NEXT_PUBLIC_PLAUSIBLE_DOMAIN: 'stats.example.test',
    });
    expect(csp).not.toContain('unsafe-');
  });

  it('allows the nonce it is given, for scripts and styles', () => {
    const map = directives(contentSecurityPolicy(BASE_ENV, false, 'abc123=='));
    expect(map.get('script-src')).toContain("'nonce-abc123=='");
    expect(map.get('style-src')).toBe("'self' 'nonce-abc123=='");
  });

  it('leaves a placeholder for the proxy when no nonce is given', () => {
    expect(contentSecurityPolicy(BASE_ENV)).toContain(
      `'nonce-${CSP_NONCE_PLACEHOLDER}'`,
    );
  });

  it('keeps inline styles, never inline scripts, for WalletConnect', () => {
    const map = directives(
      contentSecurityPolicy({
        ...BASE_ENV,
        NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: 'project-id',
      }),
    );
    // A nonce here would make browsers ignore 'unsafe-inline'.
    expect(map.get('style-src')).toBe("'self' 'unsafe-inline'");
    expect(map.get('script-src')).not.toContain('unsafe-');
    expect(map.get('trusted-types')).toContain('lit-html');
  });

  it('reports violations to this app', () => {
    const map = directives(contentSecurityPolicy(BASE_ENV));
    expect(map.get('report-uri')).toBe(CSP_REPORT_PATH);
    expect(REPORTING_ENDPOINTS).toBe(
      `${map.get('report-to')}="${CSP_REPORT_PATH}"`,
    );
  });
});

describe('contentSecurityPolicyHeaderName', () => {
  it('is report-only until CSP_ENFORCE is set', () => {
    expect(contentSecurityPolicyHeaderName({})).toBe(
      'Content-Security-Policy-Report-Only',
    );
    expect(contentSecurityPolicyHeaderName({ CSP_ENFORCE: '' })).toBe(
      'Content-Security-Policy-Report-Only',
    );
  });

  it('enforces when the build sets CSP_ENFORCE=1', () => {
    expect(contentSecurityPolicyHeaderName({ CSP_ENFORCE: '1' })).toBe(
      'Content-Security-Policy',
    );
  });
});
