import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  FaucetClient,
  ReceiptClient,
  RegistryClient,
  VoucherClient,
} from './index';

/**
 * `funcArgsToScVals` throws for a method the vendored bindings do not know,
 * but only when a user presses the button. Methods newer than the bindings
 * must encode their arguments with `arg.*` instead, so every name passed to
 * the spec is checked here.
 */
const OPTIONS = {
  contractId: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
  networkPassphrase: 'Test SDF Network ; September 2015',
  rpcUrl: 'https://soroban-testnet.stellar.org',
};

const CLIENTS = {
  getVoucherClient: new VoucherClient(OPTIONS),
  getRegistryClient: new RegistryClient(OPTIONS),
  getFaucetClient: new FaucetClient(OPTIONS),
  getReceiptClient: new ReceiptClient(OPTIONS),
};

/**
 * Methods the bindings do not contain and that no screen calls today. Remove
 * an entry once the bindings are regenerated or the wrapper encodes directly.
 */
const KNOWN_GAPS = new Set([
  'getVoucherClient:reduce',
  'getVoucherClient:get_admin',
  'getRegistryClient:set_service_available',
]);

function specCalls(): { client: keyof typeof CLIENTS; method: string }[] {
  const source = readFileSync(
    join(process.cwd(), 'src/lib/protocol.ts'),
    'utf8',
  );
  const calls: { client: keyof typeof CLIENTS; method: string }[] = [];
  let client: keyof typeof CLIENTS | null = null;
  const token =
    /const client = (get\w+Client)\(\)|funcArgsToScVals\(\s*'(\w+)'/g;
  for (const match of source.matchAll(token)) {
    if (match[1]) client = match[1] as keyof typeof CLIENTS;
    else if (match[2] && client) calls.push({ client, method: match[2] });
  }
  return calls;
}

describe('contract bindings', () => {
  it('contain every method the protocol layer encodes through them', () => {
    const calls = specCalls();
    expect(calls.length).toBeGreaterThan(10);
    const missing = calls.filter(
      ({ client, method }) =>
        !KNOWN_GAPS.has(`${client}:${method}`) &&
        !CLIENTS[client].spec
          .funcs()
          .some((fn) => fn.name.toString() === method),
    );
    expect(missing).toEqual([]);
  });
});
