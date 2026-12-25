/**
 * Protocol parameters (#582).
 *
 * Admin console model for fees, caps and timeouts. Values are validated
 * locally and saved as a reviewed configuration; the preview shows exactly
 * what changes before the admin confirms.
 */

import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

export type ProtocolParameters = {
  /** Protocol fee in basis points (1% = 100). */
  protocolFeeBps: number;
  /** Share of the fee that goes to the attester, in basis points. */
  attesterShareBps: number;
  /** Maximum open vouchers per clinic (0 means no cap). */
  maxOpenVouchers: number;
  /** Maximum USDC escrowed per clinic (0 means no cap). */
  maxEscrowUsdc: number;
  /** Dispute window after attestation, in hours. */
  disputeWindowHours: number;
  /** Grace period after expiry before a claimed voucher can be refunded, in hours. */
  claimGraceHours: number;
  /** Default voucher validity period, in days. */
  voucherExpiryDays: number;
};

export type ProtocolParameterKey = keyof ProtocolParameters;

export const DEFAULT_PROTOCOL_PARAMETERS: ProtocolParameters = {
  protocolFeeBps: 100,
  attesterShareBps: 50,
  maxOpenVouchers: 100,
  maxEscrowUsdc: 50_000,
  disputeWindowHours: 72,
  claimGraceHours: 24,
  voucherExpiryDays: 30,
};

export const PARAMETER_LIMITS: Record<
  ProtocolParameterKey,
  { min: number; max: number; step: number; unit: 'bps' | 'count' | 'usdc' | 'hours' | 'days' }
> = {
  protocolFeeBps: { min: 0, max: 1000, step: 1, unit: 'bps' },
  attesterShareBps: { min: 0, max: 1000, step: 1, unit: 'bps' },
  maxOpenVouchers: { min: 0, max: 100_000, step: 1, unit: 'count' },
  maxEscrowUsdc: { min: 0, max: 10_000_000, step: 1, unit: 'usdc' },
  disputeWindowHours: { min: 1, max: 720, step: 1, unit: 'hours' },
  claimGraceHours: { min: 1, max: 720, step: 1, unit: 'hours' },
  voucherExpiryDays: { min: 1, max: 365, step: 1, unit: 'days' },
};

export const PARAMETER_KEYS = Object.keys(
  DEFAULT_PROTOCOL_PARAMETERS,
) as ProtocolParameterKey[];

export function parameterErrorKey(key: ProtocolParameterKey): string {
  return `adminParams.error.${key}`;
}

export function parseParameterInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function validateProtocolParameters(
  params: ProtocolParameters,
): Partial<Record<ProtocolParameterKey, string>> {
  const errors: Partial<Record<ProtocolParameterKey, string>> = {};
  for (const key of PARAMETER_KEYS) {
    const value = params[key];
    const { min, max } = PARAMETER_LIMITS[key];
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      errors[key] = parameterErrorKey(key);
    } else if (value < min || value > max) {
      errors[key] = parameterErrorKey(key);
    }
  }
  if (
    errors.attesterShareBps === undefined &&
    params.attesterShareBps > params.protocolFeeBps
  ) {
    errors.attesterShareBps = 'adminParams.error.attesterShareAboveFee';
  }
  return errors;
}

export type ParameterChange = {
  key: ProtocolParameterKey;
  from: number;
  to: number;
};

export function diffProtocolParameters(
  current: ProtocolParameters,
  next: ProtocolParameters,
): ParameterChange[] {
  return PARAMETER_KEYS.filter((key) => current[key] !== next[key]).map((key) => ({
    key,
    from: current[key],
    to: next[key],
  }));
}

export function loadProtocolParameters(): ProtocolParameters {
  const raw = getStorageItem(STORAGE_KEYS.PROTOCOL_PARAMETERS);
  if (!raw) return { ...DEFAULT_PROTOCOL_PARAMETERS };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_PROTOCOL_PARAMETERS };
    }
    const candidate = { ...DEFAULT_PROTOCOL_PARAMETERS } as Record<string, number>;
    for (const key of PARAMETER_KEYS) {
      const value = (parsed as Record<string, unknown>)[key];
      if (typeof value === 'number' && Number.isFinite(value)) candidate[key] = value;
    }
    const merged = candidate as unknown as ProtocolParameters;
    return Object.keys(validateProtocolParameters(merged)).length === 0
      ? merged
      : { ...DEFAULT_PROTOCOL_PARAMETERS };
  } catch {
    return { ...DEFAULT_PROTOCOL_PARAMETERS };
  }
}

export function saveProtocolParameters(params: ProtocolParameters): boolean {
  if (Object.keys(validateProtocolParameters(params)).length > 0) return false;
  return setStorageItem(STORAGE_KEYS.PROTOCOL_PARAMETERS, JSON.stringify(params));
}
