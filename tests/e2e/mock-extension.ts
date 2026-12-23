import { expect, type Page } from '@playwright/test';

import { hydrated } from './helpers';

/**
 * A wallet extension for end-to-end tests (#510).
 *
 * `useMockWallet` replaces the app's own wallet code, so a test using it says
 * nothing about connecting or about what a refusal looks like. This double
 * sits one layer lower. It answers the `window.postMessage` protocol of
 * `@stellar/freighter-api`, so the app runs its real path: the wallet kit,
 * its dialog, the Freighter module and `WalletProvider`. The messages and
 * error shapes below are the ones that library sends and reads, including its
 * misspelt `messagedId`.
 *
 * It holds an address and no key: "signing" returns the transaction it was
 * given. Pair it with `useMockRpc`, which stands in for the network.
 */

/** `ignore` never answers, like a popup nobody looks at. */
export type WalletBehaviour = 'approve' | 'reject' | 'ignore';

type ExtensionState = {
  connect: WalletBehaviour;
  sign: WalletBehaviour;
  /** Message types received, in order. */
  requests: string[];
};

declare global {
  interface Window {
    __MOCK_EXTENSION__?: ExtensionState;
  }
}

const TESTNET = 'Test SDF Network ; September 2015';

export async function installMockExtension(
  page: Page,
  address: string,
  behaviour: Partial<Pick<ExtensionState, 'connect' | 'sign'>> = {},
): Promise<void> {
  await page.addInitScript(
    ({ address, behaviour, passphrase }) => {
      const state: ExtensionState = {
        connect: 'approve',
        sign: 'approve',
        requests: [],
        ...behaviour,
      };
      window.__MOCK_EXTENSION__ = state;
      const rejected = {
        apiError: { code: -4, message: 'The user rejected this request.' },
      };

      const answer = (
        request: Record<string, unknown>,
      ): Record<string, unknown> | null => {
        switch (request.type) {
          case 'REQUEST_CONNECTION_STATUS':
            return { isConnected: true };
          case 'REQUEST_ALLOWED_STATUS':
          case 'SET_ALLOWED_STATUS':
            return { isAllowed: true };
          case 'REQUEST_NETWORK_DETAILS':
            return {
              networkDetails: {
                network: 'TESTNET',
                networkPassphrase: passphrase,
              },
            };
          case 'REQUEST_PUBLIC_KEY':
            return { publicKey: address };
          case 'REQUEST_ACCESS':
            if (state.connect === 'ignore') return null;
            return state.connect === 'reject'
              ? { publicKey: '', ...rejected }
              : { publicKey: address };
          case 'SUBMIT_TRANSACTION':
            if (state.sign === 'ignore') return null;
            return state.sign === 'reject'
              ? { signedTransaction: '', signerAddress: '', ...rejected }
              : {
                  signedTransaction: request.transactionXdr,
                  signerAddress: address,
                };
          default:
            return null;
        }
      };

      window.addEventListener('message', (event: MessageEvent) => {
        const request = event.data as Record<string, unknown> | null;
        if (
          event.source !== window ||
          request?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST'
        )
          return;
        state.requests.push(String(request.type));
        const response = answer(request);
        if (!response) return;
        window.postMessage(
          {
            source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE',
            messagedId: request.messageId,
            ...response,
          },
          window.location.origin,
        );
      });
    },
    { address, behaviour, passphrase: TESTNET },
  );
  // Wallet icons in the kit's dialog; nothing here needs the network.
  await page.route('https://stellar.creit.tech/**', (route) => route.abort());
}

/** Changes what the wallet does from now on, as a user changing their mind. */
export async function setWallet(
  page: Page,
  behaviour: Partial<Pick<ExtensionState, 'connect' | 'sign'>>,
): Promise<void> {
  await page.evaluate((next) => {
    Object.assign(window.__MOCK_EXTENSION__!, next);
  }, behaviour);
}

/** How many times the wallet was asked to sign. */
export async function signatureRequests(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      window.__MOCK_EXTENSION__!.requests.filter(
        (type) => type === 'SUBMIT_TRANSACTION',
      ).length,
  );
}

/** Presses Connect wallet and picks the extension in the kit's dialog. */
export async function chooseExtension(page: Page): Promise<void> {
  // Pages that need a wallet have a button of their own with the same name.
  const connect = page
    .getByRole('banner')
    .getByRole('button', { name: 'Connect wallet' });
  await hydrated(connect);
  await connect.click();
  // The kit lists Freighter under its current product name.
  await page.getByText('Varial', { exact: true }).click();
}

/**
 * Connects and waits until the header shows the account.
 *
 * When the kit's dialog is opened a second time it lists the wallets it
 * already knows up to a second before it listens for the result, so an
 * instant click is lost. Choosing the wallet again is what a person does.
 */
export async function connectExtension(page: Page): Promise<void> {
  await chooseExtension(page);
  const account = page.locator('#wallet-menu-button');
  const wallet = page.getByText('Varial', { exact: true });
  await expect(async () => {
    if (await wallet.isVisible()) await wallet.click({ timeout: 1_000 });
    await expect(account).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
}
