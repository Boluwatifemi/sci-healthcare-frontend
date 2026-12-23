import { batchSettleMethod } from './batch-settle';
import type { xdr } from '@stellar/stellar-sdk';

import { claimOrQueue } from './claim-queue';
import { config, isTestnet, sponsorEnabled } from './config';
import {
  FaucetClient,
  ProviderCategory,
  ReceiptClient,
  RegistryClient,
  SponsorClient,
  VoucherClient,
} from './contracts';
import { ProviderStatus } from './contracts/generated/registry';
import type { SponsorRules } from './sponsor-rules';
import {
  arg,
  invokeContract,
  invokeContractBatch,
  invokePathPaymentThenContract,
  prepareContractInvocation,
  readContract,
  simulateContractFee,
  type ContractCall,
  type PreparedInvocation,
  type SignFn,
} from './stellar';

export {
  RegistryClient,
  VoucherClient,
  FaucetClient,
  ReceiptClient,
  ProviderCategory,
} from './contracts';

/**
 * Typed wrappers for every contract call the app makes.
 *
 * Calls route through generated TypeScript contract bindings (#62), which
 * enforce type safety and exact argument names/order from the Soroban contract specs.
 *
 * The wrappers maintain the same exported API and return shapes so callers across
 * the app remain unchanged.
 */

function getVoucherClient() {
  return new VoucherClient({
    contractId: config.contracts.voucher,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
  });
}

function getRegistryClient() {
  return new RegistryClient({
    contractId: config.contracts.registry,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
  });
}

function getFaucetClient() {
  return new FaucetClient({
    contractId: config.contracts.faucet,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
  });
}

function getReceiptClient() {
  return new ReceiptClient({
    contractId: config.contracts.receipt,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
  });
}

function getSponsorClient() {
  return new SponsorClient(config.contracts.sponsor);
}

export type CreateVoucherParams = {
  funder: string;
  beneficiaryRef: string;
  provider: string;
  serviceCode: number;
  amount: bigint;
  expiresAt: number;
};

/**
 * `create_voucher` arguments, shared by the signing flow and the SEP-7
 * preparation flow so both put exactly the same values on chain.
 */
function createVoucherArgs(params: CreateVoucherParams): xdr.ScVal[] {
  const client = getVoucherClient();
  const clean = params.beneficiaryRef.startsWith('0x')
    ? params.beneficiaryRef.slice(2)
    : params.beneficiaryRef;
  return client.spec.funcArgsToScVals('create_voucher', {
    funder: params.funder,
    beneficiary_ref: Buffer.from(clean, 'hex'),
    provider: params.provider,
    service_code: params.serviceCode,
    amount: params.amount,
    expires_at: BigInt(params.expiresAt),
  });
}

/**
 * `create_voucher_with_options` arguments, encoded against the contract's
 * published ABI. Built here rather than through the checked-in voucher
 * bindings because those predate the options method.
 */
async function createVoucherOptionsArgs(
  params: CreateVoucherParams,
  options: { presenceCommitment?: string; disputeWindow?: number },
): Promise<xdr.ScVal[]> {
  const clean = params.beneficiaryRef.startsWith('0x')
    ? params.beneficiaryRef.slice(2)
    : params.beneficiaryRef;
  const commitment = options.presenceCommitment
    ? await arg.bytes32(options.presenceCommitment)
    : null;
  return [
    await arg.address(params.funder),
    await arg.bytes32(clean),
    await arg.address(params.provider),
    await arg.u32(params.serviceCode),
    await arg.i128(params.amount),
    await arg.u64(params.expiresAt),
    await arg.struct({
      presence_commitment: await arg.option(commitment),
      dispute_window: await arg.option(
        options.disputeWindow === undefined
          ? null
          : await arg.u64(options.disputeWindow),
      ),
    }),
  ];
}

export const voucher = {
  /** get_config() -> Config */
  async admin(): Promise<string> {
    const result = await readContract<{ admin: string }>(
      config.contracts.voucher,
      'get_config',
    );
    return result.admin;
  },

  /** create_voucher(funder, beneficiary_ref, provider, service_code, amount, expires_at) -> u64 */
  async create(params: CreateVoucherParams, sign: SignFn, sponsored = false, fee?: bigint) {
    return invokeContract(
      config.contracts.voucher,
      'create_voucher',
      createVoucherArgs(params),
      params.funder,
      sign,
      sponsored,
      fee,
    );
  },

  /**
   * `create_voucher_with_options`: the same call with optional terms (#285).
   * `presenceCommitment` is `SHA-256(secret)` as hex; `disputeWindow` is in
   * seconds. Both unset behaves exactly like `create`.
   */
  async createWithOptions(
    params: CreateVoucherParams,
    options: { presenceCommitment?: string; disputeWindow?: number },
    sign: SignFn,
  ) {
    return invokeContract(
      config.contracts.voucher,
      'create_voucher_with_options',
      await createVoucherOptionsArgs(params, options),
      params.funder,
      sign,
    );
  },

  /** Simulates create_voucher without signing or submitting it. */
  async estimateCreateFee(params: CreateVoucherParams): Promise<bigint> {
    return simulateContractFee(
      config.contracts.voucher,
      'create_voucher',
      createVoucherArgs(params),
      params.funder,
    );
  },

  /**
   * Builds and simulates the same call without signing it, for a SEP-7
   * payment link (#162): the user's wallet signs and submits the envelope.
   * `source` is the account that pays, which is the funder.
   */
  async prepareCreate(
    params: CreateVoucherParams,
    source: string,
  ): Promise<PreparedInvocation> {
    return prepareContractInvocation(
      config.contracts.voucher,
      'create_voucher',
      createVoucherArgs(params),
      source,
    );
  },

  /**
   * Buys the missing USDC with XLM through a strict-receive path payment,
   * then creates the voucher, in one transaction (#27).
   */
  async createWithXlmSwap(
    params: CreateVoucherParams & { swapAmount: bigint },
    sign: SignFn,
    slippageBps = 100,
  ) {
    const args = createVoucherArgs(params);
    return invokePathPaymentThenContract(
      config.contracts.voucher,
      'create_voucher',
      args,
      params.funder,
      sign,
      { usdcAmount: params.swapAmount, slippageBps },
    );
  },

  /**
   * Creates several vouchers, preferring a single batched transaction when the
   * wallet/SDK supports it, while still falling back to individual writes so a
   * later failure can be reported without losing already-created vouchers.
   */
  async createMany(
    requests: Array<{
      funder: string;
      beneficiaryRef: string;
      provider: string;
      serviceCode: number;
      amount: bigint;
      expiresAt: number;
    }>,
    sign: SignFn,
    onProgress?: (
      index: number,
      request: {
        funder: string;
        beneficiaryRef: string;
        provider: string;
        serviceCode: number;
        amount: bigint;
        expiresAt: number;
      },
      total: number,
    ) => void,
  ) {
    if (requests.length === 0)
      return [] as Array<{ hash: string; returnValue: unknown }>;

    const batchCalls: ContractCall[] = [];
    const callArgs = requests.map((params) => {
      const client = getVoucherClient();
      const clean = params.beneficiaryRef.startsWith('0x')
        ? params.beneficiaryRef.slice(2)
        : params.beneficiaryRef;
      const args = client.spec.funcArgsToScVals('create_voucher', {
        funder: params.funder,
        beneficiary_ref: Buffer.from(clean, 'hex'),
        provider: params.provider,
        service_code: params.serviceCode,
        amount: params.amount,
        expires_at: BigInt(params.expiresAt),
      });
      batchCalls.push({
        contractId: config.contracts.voucher,
        method: 'create_voucher',
        args,
        walletAddress: params.funder,
      });
      return {
        params,
        args,
      };
    });

    try {
      if (requests.length > 1) {
        const batch = await invokeContractBatch(batchCalls, sign);
        for (let i = 0; i < batch.length; i++) {
          const arg = callArgs[i];
          if (arg) {
            onProgress?.(i + 1, arg.params, requests.length);
          }
        }
        return batch;
      }
    } catch {
      // A batch call may be unavailable or a single voucher may fail, so the UI
      // continues with per-item writes to preserve partial success reporting.
    }

    const results: Array<{ hash: string; returnValue: unknown }> = [];
    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      if (!req) continue;
      onProgress?.(i + 1, req, requests.length);
      results.push(await this.create(req, sign));
    }
    return results;
  },

  /**
   * claim(provider, voucher_id)
   *
   * Goes through the offline queue (#301): the call is prepared and signed
   * first, then submitted. If the browser is offline, or submission fails
   * for want of a network, the signed envelope is kept locally and submitted
   * when the connection returns. See src/lib/claim-queue.ts.
   */
  async claim(provider: string, voucherId: string, sign: SignFn) {
    return claimOrQueue(provider, voucherId, sign);
  },

  /**
   * claim_with_proof(provider, voucher_id, secret): claims a voucher funded
   * with a presence commitment by revealing the patient's code (#285).
   */
  async claimWithProof(
    provider: string,
    voucherId: string,
    secret: string,
    sign: SignFn,
  ) {
    return invokeContract(
      config.contracts.voucher,
      'claim_with_proof',
      [
        await arg.address(provider),
        await arg.u64(BigInt(voucherId)),
        await arg.bytes(secret),
      ],
      provider,
      sign,
    );
  },

  /** The voucher's optional terms (#285); absent fields read as null. */
  async options(voucherId: string): Promise<{
    presenceCommitment: string | null;
    disputeWindow: number | null;
  }> {
    const raw = await readContract<{
      presence_commitment: Uint8Array | Buffer | null;
      dispute_window: bigint | null;
    }>(config.contracts.voucher, 'get_voucher_options', [
      await arg.u64(BigInt(voucherId)),
    ]);
    const commitment = raw.presence_commitment;
    return {
      presenceCommitment: commitment
        ? Buffer.from(commitment).toString('hex')
        : null,
      disputeWindow:
        raw.dispute_window === null ? null : Number(raw.dispute_window),
    };
  },

  /** A clinic's open vouchers and value, straight from the voucher contract. */
  async exposure(provider: string): Promise<{ vouchers: number; value: bigint }> {
    const raw = await readContract<{ vouchers: number; value: bigint }>(
      config.contracts.voucher,
      'get_exposure',
      [await arg.address(provider)],
    );
    return { vouchers: Number(raw.vouchers), value: BigInt(raw.value) };
  },

  /** attestations_left(attester) -> u32, remaining today (UTC). */
  async attestationsLeft(attester: string): Promise<number> {
    return Number(
      await readContract<bigint>(
        config.contracts.voucher,
        'attestations_left',
        [await arg.address(attester)],
      ),
    );
  },

  /** escrow_summary() -> (open_escrow, token_balance), both in base units. */
  async escrowSummary(): Promise<[bigint, bigint]> {
    const [openEscrow, tokenBalance] = await readContract<[bigint, bigint]>(
      config.contracts.voucher,
      'escrow_summary',
      [],
    );
    return [BigInt(openEscrow), BigInt(tokenBalance)];
  },

  /** attest(attester, voucher_id) */
  async attest(attester: string, voucherId: string, sign: SignFn) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('attest', {
      attester,
      voucher_id: BigInt(voucherId),
    });
    return invokeContract(
      config.contracts.voucher,
      'attest',
      args,
      attester,
      sign,
    );
  },

  /** dispute(funder, voucher_id, reason_code) */
  async dispute(
    funder: string,
    voucherId: string,
    reasonCode: number,
    sign: SignFn,
  ) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('dispute', {
      funder,
      voucher_id: BigInt(voucherId),
      reason_code: reasonCode,
    });
    return invokeContract(
      config.contracts.voucher,
      'dispute',
      args,
      funder,
      sign,
    );
  },

  /** settle(voucher_id) — permissionless, so any address may submit it. */
  async settle(caller: string, voucherId: string, sign: SignFn) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('settle', {
      voucher_id: BigInt(voucherId),
    });
    return invokeContract(
      config.contracts.voucher,
      'settle',
      args,
      caller,
      sign,
    );
  },

  /**
   * Settles several vouchers, using the contract's own batch method when its
   * spec exposes one (contracts #4) and otherwise writing them one by one.
   *
   * Only the ids the caller passes are touched; the caller is responsible for
   * filtering to `isSettleable` (see `@/lib/batch-settle`). Progress is
   * reported per voucher so the desk can show how far it has got, and a
   * failure is collected instead of aborting the run: one voucher the
   * contract rejects must not strand the others. `invoke` simulates first, so
   * each write is rejected before a signature is requested.
   *
   * If the batch write itself fails the fallback settles each remaining
   * voucher individually. A failed batch cannot have settled any of them —
   * one transaction is atomic — and a voucher that did land in a batch whose
   * confirmation timed out answers `InvalidStatus` on the retry, which is
   * reported as a failure rather than silently counted twice.
   */
  async settleMany(
    caller: string,
    voucherIds: string[],
    sign: SignFn,
    onProgress?: (settled: number, total: number, id: string) => void,
  ): Promise<{
    settled: string[];
    failed: Array<{ id: string; error: unknown }>;
  }> {
    const settled: string[] = [];
    const failed: Array<{ id: string; error: unknown }> = [];
    const total = voucherIds.length;
    if (total === 0) return { settled, failed };

    const batch = total > 1 ? contractBatchSettle() : null;
    if (batch) {
      try {
        const client = getVoucherClient();
        const args = client.spec.funcArgsToScVals(batch.method, {
          [batch.argName]: voucherIds.map((id) => BigInt(id)),
        });
        await invokeContract(
          config.contracts.voucher,
          batch.method,
          args,
          caller,
          sign,
        );
        for (const id of voucherIds) {
          settled.push(id);
          onProgress?.(settled.length, total, id);
        }
        return { settled, failed };
      } catch {
        // The spec advertises a batch method the deployed contract rejects.
        // Nothing was settled, so settle each voucher the ordinary way.
      }
    }

    for (const id of voucherIds) {
      try {
        await this.settle(caller, id, sign);
        settled.push(id);
        onProgress?.(settled.length, total, id);
      } catch (err) {
        failed.push({ id, error: err });
      }
    }
    return { settled, failed };
  },

  /** refund(voucher_id) — permissionless. */
  async refund(caller: string, voucherId: string, sign: SignFn) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('refund', {
      voucher_id: BigInt(voucherId),
    });
    return invokeContract(
      config.contracts.voucher,
      'refund',
      args,
      caller,
      sign,
    );
  },

  /** reduce(voucher_id, new_amount) — reduce the escrowed amount. */
  async reduce(caller: string, voucherId: string, newAmount: bigint, sign: SignFn) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('reduce', {
      voucher_id: BigInt(voucherId),
      new_amount: newAmount,
    });
    return invokeContract(config.contracts.voucher, 'reduce', args, caller, sign);
  },

  /**
   * Refunds selected vouchers one per transaction. Keeping each write to one
   * contract invocation stays within Soroban transaction resource limits,
   * while collecting failures lets later vouchers continue.
   */
  async refundMany(
    caller: string,
    voucherIds: string[],
    sign: SignFn,
    onProgress?: (current: number, total: number, id: string) => void,
  ): Promise<{
    refunded: string[];
    failed: Array<{ id: string; error: unknown }>;
  }> {
    const refunded: string[] = [];
    const failed: Array<{ id: string; error: unknown }> = [];
    const total = voucherIds.length;

    for (let i = 0; i < total; i++) {
      const id = voucherIds[i];
      if (!id) continue;
      onProgress?.(i + 1, total, id);
      try {
        await this.refund(caller, id, sign);
        refunded.push(id);
      } catch (error) {
        failed.push({ id, error });
      }
    }

    return { refunded, failed };
  },

  /** quote(amount) -> (fee, net) */
  async quote(amount: bigint): Promise<[bigint, bigint]> {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('quote', { amount });
    return readContract<[bigint, bigint]>(
      config.contracts.voucher,
      'quote',
      args,
    );
  },

  /** resolve_dispute(admin, voucher_id, refund_funder): admin routes escrow to one party. */
  async resolveDispute(
    admin: string,
    voucherId: string,
    refundFunder: boolean,
    sign: SignFn,
  ) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('resolve_dispute', {
      admin,
      voucher_id: BigInt(voucherId),
      refund_funder: refundFunder,
    });
    return invokeContract(
      config.contracts.voucher,
      'resolve_dispute',
      args,
      admin,
      sign,
    );
  },

  /**
   * resolve_split(admin, voucher_id, to_provider): admin splits escrow,
   * routing `to_provider` to the clinic (#289). The vendored bindings predate
   * this method, so its arguments are encoded directly.
   */
  async resolveSplit(
    admin: string,
    voucherId: string,
    toProvider: bigint,
    sign: SignFn,
  ) {
    const args = [
      await arg.address(admin),
      await arg.u64(BigInt(voucherId)),
      await arg.i128(toProvider),
    ];
    return invokeContract(
      config.contracts.voucher,
      'resolve_split',
      args,
      admin,
      sign,
    );
  },

  /**
   * redirect(funder, voucher_id, new_provider): move a funded voucher to
   * another clinic (#287). Encoded directly, as for `resolveSplit`.
   */
  async redirect(
    funder: string,
    voucherId: string,
    newProvider: string,
    sign: SignFn,
  ) {
    const args = [
      await arg.address(funder),
      await arg.u64(BigInt(voucherId)),
      await arg.address(newProvider),
    ];
    return invokeContract(
      config.contracts.voucher,
      'redirect',
      args,
      funder,
      sign,
    );
  },

  /** Current administrator of the voucher contract. */
  async getAdmin(): Promise<string> {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('get_admin', {});
    return readContract<string>(config.contracts.voucher, 'get_admin', args);
  },

  /** Nominated (pending) administrator, or null when no handover is in flight. */
  async getPendingAdmin(): Promise<string | null> {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('get_pending_admin', {});
    return readContract<string | null>(config.contracts.voucher, 'get_pending_admin', args);
  },

  /** Propose a new administrator. Only the current admin may call. */
  async proposeAdmin(admin: string, newAdmin: string, sign: SignFn) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('propose_admin', {
      admin,
      new_admin: newAdmin,
    });
    return invokeContract(
      config.contracts.voucher,
      'propose_admin',
      args,
      admin,
      sign,
    );
  },

  /** Accept a pending admin nomination. Only the nominee may call. */
  async acceptAdmin(nominee: string, sign: SignFn) {
    const client = getVoucherClient();
    const args = client.spec.funcArgsToScVals('accept_admin', {
      new_admin: nominee,
    });
    return invokeContract(
      config.contracts.voucher,
      'accept_admin',
      args,
      nominee,
      sign,
    );
  },
};

/**
 * The batch-settle method of the deployed voucher contract, with the name of
 * its voucher-id argument read off the spec, or null when it only offers the
 * single `settle`. Contracts #4 is an optional upgrade, so this is asked of
 * the spec every time rather than assumed.
 */
function contractBatchSettle(): { method: string; argName: string } | null {
  const spec = getVoucherClient().spec;
  const method = batchSettleMethod(spec.funcs().map((f) => String(f.name)));
  if (!method) return null;
  const [input] = spec.getFunc(method).inputs;
  return input ? { method, argName: String(input.name) } : null;
}

/** ProviderStatus discriminants in the registry contract, in order. */
const PROVIDER_STATUSES = ['Pending', 'Active', 'Suspended'] as const;
export type ProviderStanding = (typeof PROVIDER_STATUSES)[number];

export const registry = {
  /** get_admin() */
  async admin(): Promise<string> {
    return readContract<string>(config.contracts.registry, 'get_admin');
  },

  /** set_service_available(provider_addr, code, available) */
  async setServiceAvailable(
    provider: string,
    code: number,
    available: boolean,
    sign: SignFn,
  ) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('set_service_available', {
      provider_addr: provider,
      code,
      available,
    });
    return invokeContract(
      config.contracts.registry,
      'set_service_available',
      args,
      provider,
      sign,
    );
  },

  /** set_provider_status(admin, provider_addr, status) */
  async setProviderStatus(
    admin: string,
    provider: string,
    status: ProviderStanding,
    sign: SignFn,
  ) {
    const client = getRegistryClient();
    const statusValue = {
      Pending: ProviderStatus.Pending,
      Active: ProviderStatus.Active,
      Suspended: ProviderStatus.Suspended,
    }[status];
    const args = client.spec.funcArgsToScVals('set_provider_status', {
      admin,
      provider_addr: provider,
      status: statusValue,
    });
    return invokeContract(
      config.contracts.registry,
      'set_provider_status',
      args,
      admin,
      sign,
    );
  },

  /** add_attester(admin, attester) */
  async addAttester(admin: string, attester: string, sign: SignFn) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('add_attester', {
      admin,
      attester,
    });
    return invokeContract(
      config.contracts.registry,
      'add_attester',
      args,
      admin,
      sign,
    );
  },

  /** remove_attester(admin, attester) */
  async removeAttester(admin: string, attester: string, sign: SignFn) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('remove_attester', {
      admin,
      attester,
    });
    return invokeContract(
      config.contracts.registry,
      'remove_attester',
      args,
      admin,
      sign,
    );
  },

  /** register_provider(owner, name, country) */
  async registerProvider(
    owner: string,
    name: string,
    country: string,
    categoryOrSign?: ProviderCategory | SignFn,
    maybeSign?: SignFn,
  ) {
    const category = typeof categoryOrSign === 'number' ? categoryOrSign : ProviderCategory.Clinic;
    const sign = typeof categoryOrSign === 'function' ? categoryOrSign : maybeSign!;
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('register_provider', {
      owner,
      name,
      country,
      category,
    });
    return invokeContract(
      config.contracts.registry,
      'register_provider',
      args,
      owner,
      sign,
    );
  },

  /** retire(owner, reason_code) */
  async retire(owner: string, reasonCode: number, sign: SignFn) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('retire', {
      owner,
      reason_code: reasonCode,
    });
    return invokeContract(
      config.contracts.registry,
      'retire',
      args,
      owner,
      sign,
    );
  },

  /** upsert_service(provider_addr, code, label, price) */
  async upsertService(
    provider: string,
    code: number,
    label: string,
    price: bigint,
    sign: SignFn,
  ) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('upsert_service', {
      provider_addr: provider,
      code,
      label,
      price,
    });
    return invokeContract(
      config.contracts.registry,
      'upsert_service',
      args,
      provider,
      sign,
    );
  },

  /** remove_service(provider_addr, code). Funded vouchers are unaffected. */
  async removeService(provider: string, code: number, sign: SignFn) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('remove_service', {
      provider_addr: provider,
      code,
    });
    return invokeContract(
      config.contracts.registry,
      'remove_service',
      args,
      provider,
      sign,
    );
  },

  /**
   * schedule_service_price(provider_addr, code, price, effective_at):
   * schedules a price at least the contract's notice period away (#282).
   */
  async scheduleServicePrice(
    provider: string,
    code: number,
    price: bigint,
    effectiveAt: number,
    sign: SignFn,
  ) {
    return invokeContract(
      config.contracts.registry,
      'schedule_service_price',
      [
        await arg.address(provider),
        await arg.u32(code),
        await arg.i128(price),
        await arg.u64(effectiveAt),
      ],
      provider,
      sign,
    );
  },

  /** get_upcoming_price(provider_addr, code) -> (price, effective_at). */
  async upcomingPrice(
    provider: string,
    code: number,
  ): Promise<{ price: bigint; effectiveAt: number }> {
    const raw = await readContract<[bigint, bigint] | bigint[]>(
      config.contracts.registry,
      'get_upcoming_price',
      [await arg.address(provider), await arg.u32(code)],
    );
    return { price: BigInt(raw[0]), effectiveAt: Number(raw[1]) };
  },

  /** set_capacity(provider_addr, max_outstanding); 0 means no limit (#284). */
  async setCapacity(provider: string, maxOutstanding: number, sign: SignFn) {
    return invokeContract(
      config.contracts.registry,
      'set_capacity',
      [await arg.address(provider), await arg.u32(maxOutstanding)],
      provider,
      sign,
    );
  },

  /** get_capacity(provider_addr) -> u32; 0 means no limit. */
  async capacity(provider: string): Promise<number> {
    return readContract<number>(config.contracts.registry, 'get_capacity', [
      await arg.address(provider),
    ]);
  },

  /**
   * The provider's lifecycle state straight from the registry, or null if
   * it never registered. Read on chain rather than from the indexer so a
   * clinic sees its own registration the moment it lands.
   */
  async providerStatus(address: string): Promise<ProviderStanding | null> {
    try {
      const client = getRegistryClient();
      const args = client.spec.funcArgsToScVals('get_provider', {
        provider_addr: address,
      });
      const p = await readContract<{ status: number | string }>(
        config.contracts.registry,
        'get_provider',
        args,
      );
      return typeof p.status === 'string'
        ? (p.status as ProviderStanding)
        : (PROVIDER_STATUSES[p.status] ?? null);
    } catch (err) {
      // ProviderNotFound is #4 in RegistryError.
      if (/Error\(Contract,\s*#4\)/.test(String(err))) return null;
      throw err;
    }
  },

  async isActiveProvider(address: string): Promise<boolean> {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('is_active_provider', {
      provider_addr: address,
    });
    return readContract<boolean>(
      config.contracts.registry,
      'is_active_provider',
      args,
    );
  },

  async isAttester(address: string): Promise<boolean> {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('is_attester', {
      addr: address,
    });
    return readContract<boolean>(
      config.contracts.registry,
      'is_attester',
      args,
    );
  },

  /** Current administrator of the registry contract. */
  async getAdmin(): Promise<string> {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('get_admin', {});
    return readContract<string>(config.contracts.registry, 'get_admin', args);
  },

  /** Nominated (pending) administrator, or null when no handover is in flight. */
  async getPendingAdmin(): Promise<string | null> {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('get_pending_admin', {});
    return readContract<string | null>(config.contracts.registry, 'get_pending_admin', args);
  },

  /** Propose a new administrator. Only the current admin may call. */
  async proposeAdmin(admin: string, newAdmin: string, sign: SignFn) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('propose_admin', {
      admin,
      new_admin: newAdmin,
    });
    return invokeContract(
      config.contracts.registry,
      'propose_admin',
      args,
      admin,
      sign,
    );
  },

  /** Accept a pending admin nomination. Only the nominee may call. */
  async acceptAdmin(nominee: string, sign: SignFn) {
    const client = getRegistryClient();
    const args = client.spec.funcArgsToScVals('accept_admin', {
      new_admin: nominee,
    });
    return invokeContract(
      config.contracts.registry,
      'accept_admin',
      args,
      nominee,
      sign,
    );
  },
};

export const faucet = {
  // Testnet only, even if a faucet id leaks into a mainnet build: the
  // contract mints demo USDC to anyone, which must never surface as real.
  enabled: (): boolean => isTestnet && Boolean(config.contracts.faucet),

  /** drip(to) -> i128. Mints the daily amount of test USDC to `to`. */
  async drip(to: string, sign: SignFn) {
    const client = getFaucetClient();
    const args = client.spec.funcArgsToScVals('drip', { to });
    return invokeContract(config.contracts.faucet, 'drip', args, to, sign);
  },

  /** Ledger time (seconds) `to` may drip again, or 0 if it may now. */
  async nextDripAt(to: string): Promise<number> {
    const client = getFaucetClient();
    const args = client.spec.funcArgsToScVals('next_drip_at', { to });
    return Number(
      await readContract<bigint>(config.contracts.faucet, 'next_drip_at', args),
    );
  },

  async amount(): Promise<bigint> {
    const client = getFaucetClient();
    const args = client.spec.funcArgsToScVals('get_config', {});
    const c = await readContract<{ amount: bigint }>(
      config.contracts.faucet,
      'get_config',
      args,
    );
    return BigInt(c.amount);
  },
};

/**
 * The care-receipt contract (issue #294).
 *
 * Reads are simulations with a dummy source account, so verification works
 * without a connected wallet. `get_receipt` returns the struct minted on
 * settlement; the beneficiary reference it carries is never displayed or
 * logged, only the fields already shown on the receipt.
 */
export type ChainReceipt = {
  voucher_id: bigint | number | string;
  beneficiary_ref?: unknown;
  provider: string;
  service_code: bigint | number | string;
  amount: bigint | number | string;
  settled_at: bigint | number | string;
};

export const receipt = {
  /** get_receipt(voucher_id) -> Receipt */
  async get(voucherId: string | bigint | number): Promise<ChainReceipt> {
    if (!config.contracts.receipt) {
      throw new Error('This deployment has no receipt contract configured.');
    }
    const client = getReceiptClient();
    const args = client.spec.funcArgsToScVals('get_receipt', {
      voucher_id: BigInt(voucherId),
    });
    return readContract<ChainReceipt>(config.contracts.receipt, 'get_receipt', args);
  },

  /** get_receipt alias matching contract method name */
  async get_receipt(voucherId: string | bigint | number): Promise<ChainReceipt> {
    return receipt.get(voucherId);
  },

  /** count_for(beneficiary_ref) -> u32 */
  async countFor(beneficiaryRef: string): Promise<number> {
    if (!config.contracts.receipt) {
      throw new Error('This deployment has no receipt contract configured.');
    }
    const client = getReceiptClient();
    const clean = beneficiaryRef.startsWith('0x')
      ? beneficiaryRef.slice(2)
      : beneficiaryRef;
    const args = client.spec.funcArgsToScVals('count_for', {
      beneficiary_ref: Buffer.from(clean, 'hex'),
    });
    const count = await readContract<number | bigint>(config.contracts.receipt, 'count_for', args);
    return Number(count);
  },

  /** count_for alias matching contract method name */
  async count_for(beneficiaryRef: string): Promise<number> {
    return receipt.countFor(beneficiaryRef);
  },

  /** provider_stats(provider) -> (u32, i128) as { count: number; totalAmount: bigint } */
  async providerStats(providerAddress: string): Promise<{ count: number; totalAmount: bigint }> {
    if (!config.contracts.receipt) {
      throw new Error('This deployment has no receipt contract configured.');
    }
    const client = getReceiptClient();
    const args = client.spec.funcArgsToScVals('provider_stats', {
      provider: providerAddress,
    });
    const res = await readContract<readonly [number | bigint, bigint | number | string]>(
      config.contracts.receipt,
      'provider_stats',
      args,
    );
    return {
      count: Number(res[0]),
      totalAmount: BigInt(res[1]),
    };
  },

  /** provider_stats alias matching contract method name */
  async provider_stats(providerAddress: string): Promise<{ count: number; totalAmount: bigint }> {
    return receipt.providerStats(providerAddress);
  },
};

export const usdc = {
  async balance(address: string): Promise<bigint> {
    if (!config.contracts.usdc) return 0n;
    return readContract<bigint>(config.contracts.usdc, 'balance', [
      await arg.address(address),
    ]);
  },
};

/**
 * Matching-sponsor desk (#293). Every method is a no-op guard when
 * `NEXT_PUBLIC_SPONSOR_CONTRACT_ID` is unset: the page and the voucher-page
 * match lookup are not offered at all.
 */
export const sponsor = {
  enabled: (): boolean => sponsorEnabled,

  config: () => getSponsorClient().getConfig(),

  account: (address: string) => getSponsorClient().getAccount(address),

  rules: (address: string) => getSponsorClient().getRules(address),

  availableBudget: (address: string) =>
    getSponsorClient().availableBudget(address),

  budgetSummary: () => getSponsorClient().budgetSummary(),

  match: (voucherId: string) => getSponsorClient().getMatch(voucherId),

  matchOf: (voucherId: string) => getSponsorClient().getMatchOf(voucherId),

  deposit: (address: string, amount: bigint, sign: SignFn) =>
    getSponsorClient().deposit(address, amount, sign),

  setRules: (address: string, rules: SponsorRules, sign: SignFn) =>
    getSponsorClient().setRules(address, rules, sign),

  matchVoucher: (address: string, voucherId: string, sign: SignFn) =>
    getSponsorClient().matchVoucher(address, voucherId, sign),

  withdraw: (address: string, amount: bigint, sign: SignFn) =>
    getSponsorClient().withdraw(address, amount, sign),

  reconcile: (address: string, sign: SignFn) =>
    getSponsorClient().reconcile(address, sign),
};
