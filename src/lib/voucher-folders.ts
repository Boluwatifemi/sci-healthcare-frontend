import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

export interface VoucherFolderData {
  folders: string[];
  assignments: Record<string, string>;
}

export const EMPTY_VOUCHER_FOLDERS: VoucherFolderData = {
  folders: [],
  assignments: {},
};

type WalletFolders = Record<string, VoucherFolderData>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseFolderData(value: unknown): VoucherFolderData {
  if (
    !isRecord(value) ||
    !Array.isArray(value.folders) ||
    !isRecord(value.assignments)
  ) {
    return EMPTY_VOUCHER_FOLDERS;
  }

  const folders = Array.from(
    new Set(
      value.folders.filter(
        (folder): folder is string =>
          typeof folder === 'string' &&
          folder.trim().length > 0 &&
          folder.length <= 40,
      ),
    ),
  );
  const assignments: Record<string, string> = {};
  for (const [voucherId, folder] of Object.entries(value.assignments)) {
    if (typeof folder === 'string' && folders.includes(folder)) {
      assignments[voucherId] = folder;
    }
  }
  return { folders, assignments };
}

function readAll(): WalletFolders {
  const value = getStorageItem(STORAGE_KEYS.VOUCHER_FOLDERS);
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed)) return {};
    const wallets: WalletFolders = {};
    for (const [funder, data] of Object.entries(parsed)) {
      if (isRecord(data)) wallets[funder] = parseFolderData(data);
    }
    return wallets;
  } catch {
    return {};
  }
}

export function readVoucherFolders(funder: string): VoucherFolderData {
  if (!funder) return EMPTY_VOUCHER_FOLDERS;
  return parseFolderData(readAll()[funder]);
}

export function writeVoucherFolders(
  funder: string,
  data: VoucherFolderData,
): boolean {
  if (!funder) return false;
  const all = readAll();
  all[funder] = parseFolderData(data);
  return setStorageItem(STORAGE_KEYS.VOUCHER_FOLDERS, JSON.stringify(all));
}
