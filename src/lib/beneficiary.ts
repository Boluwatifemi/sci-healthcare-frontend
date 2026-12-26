/**
 * Beneficiary references, computed in the browser.
 *
 * The chain must never see a patient identifier, so the identifier is
 * HMAC'd under a key the patient (or their clinic) holds and only the
 * 32-byte digest is submitted. The key never leaves this device: it is not
 * sent to the API and not written to the ledger.
 *
 * This is pseudonymity, not anonymity. Someone who already knows both the
 * identifier and the key can confirm a match; someone with only on-chain
 * data cannot enumerate patients, because HMAC without the key is not
 * searchable.
 */
import { isTransactionPending, subscribePendingTransactions } from './pending-tx';
import {
  STORAGE_KEYS,
  getStorageItem,
  removeStorageItem,
  setStorageItem,
} from './storage';
import { subtleCrypto } from './web-crypto';

export async function beneficiaryRef(identifier: string, key: string): Promise<string> {
  const id = identifier.trim().toLowerCase();
  if (!id) throw new Error('Enter a patient reference');
  if (key.length < 32)
    throw new Error('The secret key must be at least 32 characters');

  const enc = new TextEncoder();
  const cryptoKey = await subtleCrypto().importKey(
    'raw',
    enc.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await subtleCrypto().sign('HMAC', cryptoKey, enc.encode(id));
  return [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * A fresh random key for deriving beneficiary references: 32 bytes from
 * the browser's CSPRNG, base64url-encoded to 43 characters.
 *
 * Whoever funds care for a patient needs the same key again to look up
 * that patient's history, so the UI must tell them to keep it.
 */
export function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function isValidRef(ref: string): boolean {
  return /^[0-9a-f]{64}$/.test(ref);
}

/**
 * Whether a patient reference and key derive the voucher's beneficiary
 * reference.
 *
 * Used by the clinic's verify panel (#33). Everything stays in this
 * browser: the identifier and key are hashed locally with `beneficiaryRef`
 * and only this boolean is handed back. A malformed reference simply does
 * not match; invalid input (empty identifier, short key) rejects so the
 * panel can explain what to fix.
 */
export async function matchesBeneficiaryRef(
  expectedRef: string,
  identifier: string,
  key: string,
): Promise<boolean> {
  const derived = await beneficiaryRef(identifier, key);
  return derived === expectedRef.trim().toLowerCase();
}

export type SavedPatient = {
  nickname: string;
  identifier: string;
  key: string;
};

/**
 * Reads a patient backup: a file or text holding JSON (the app's own backup
 * format and a few common shapes), or "reference | key" on one line. The
 * result is a saved patient ready for `localIdentity.save`.
 */
function normalisePatientValue(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return '';
}

function parseMaybeJson(data: string): unknown {
  const trimmed = data.trim();
  if (!trimmed) throw new Error('The patient backup is empty.');
  try {
    return JSON.parse(trimmed);
  } catch {
    return data;
  }
}

function parseSavedPatientRecord(value: unknown): SavedPatient {
  if (typeof value === 'string') {
    const cleaned = value.trim();
    if (!cleaned) throw new Error('The patient backup is empty.');

    const parsed = parseMaybeJson(cleaned);
    if (parsed !== cleaned) return parseSavedPatientRecord(parsed);

    const [idPart, keyPart] = cleaned
      .split(/\s*\|\s*|\r?\n/)
      .map((part) => part.trim());
    if (idPart && keyPart) {
      return { nickname: idPart, identifier: idPart, key: keyPart };
    }

    throw new Error(
      'The backup must be a JSON object with an identifier and key.',
    );
  }

  if (Array.isArray(value)) {
    if (value.length === 0) throw new Error('This patient backup is empty.');
    return parseSavedPatientRecord(value[0]);
  }

  if (typeof value !== 'object' || value === null) {
    throw new Error('The backup must contain a patient identifier and key.');
  }

  const record = value as Record<string, unknown>;
  const nested =
    record.patient ??
    record.identity ??
    record.savedPatient ??
    record.data ??
    record.record ??
    record;

  const identifier = normalisePatientValue(
    (nested as Record<string, unknown>).identifier ??
      (nested as Record<string, unknown>).patientId ??
      (nested as Record<string, unknown>).patientIdentifier ??
      (nested as Record<string, unknown>).reference ??
      (nested as Record<string, unknown>).patient_ref ??
      record.identifier ??
      record.patientId ??
      record.patientIdentifier ??
      record.reference,
  );

  const key = normalisePatientValue(
    (nested as Record<string, unknown>).key ??
      (nested as Record<string, unknown>).secretKey ??
      (nested as Record<string, unknown>).patientKey ??
      (nested as Record<string, unknown>).secret ??
      record.key ??
      record.secretKey ??
      record.patientKey ??
      record.secret,
  );

  if (!identifier)
    throw new Error('This backup is missing a patient reference.');
  if (!key) throw new Error('This backup is missing a patient key.');
  if (key.length < 32)
    throw new Error('The patient key must be at least 32 characters long.');

  // Backups made by this app carry a nickname; anything else is listed under
  // its patient reference, which only ever lives on this device.
  const nickname =
    normalisePatientValue(
      (nested as Record<string, unknown>).nickname ??
        record.nickname ??
        record.name,
    ) || identifier;
  return { nickname, identifier, key };
}

export async function parsePatientBackup(
  input: string | File | unknown,
): Promise<SavedPatient> {
  if (input instanceof File) {
    return parseSavedPatientRecord(await input.text());
  }
  if (typeof input === 'string') {
    return parseSavedPatientRecord(parseMaybeJson(input));
  }
  return parseSavedPatientRecord(input);
}

/**
 * Turns a saved patient into the backup text that `parsePatientBackup`
 * reads back: JSON with the nickname (when there is one), reference and key.
 * Whoever holds it can look up the patient's care history.
 */
export function serialisePatientBackup(patient: {
  nickname?: string | undefined;
  identifier: string;
  key: string;
  createdAt?: string | undefined;
}): string {
  const identifier = patient.identifier.trim();
  const key = patient.key.trim();
  const nickname = patient.nickname?.trim();

  if (!identifier)
    throw new Error('This backup is missing a patient reference.');
  if (!key) throw new Error('This backup is missing a patient key.');
  if (key.length < 32)
    throw new Error('The patient key must be at least 32 characters long.');

  return JSON.stringify(
    {
      ...(nickname ? { nickname } : {}),
      identifier,
      key,
      ...(patient.createdAt ? { createdAt: patient.createdAt } : {}),
    },
    null,
    2,
  );
}

type SavedPatientStore = {
  patients: SavedPatient[];
  selectedNickname: string;
  encrypted: boolean;
  locked: boolean;
};

type EncryptedPatients = {
  version: 1;
  kdf: 'PBKDF2-SHA-256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
};

const PATIENTS_STORAGE = STORAGE_KEYS.SAVED_PATIENTS;
const SELECTED_STORAGE = STORAGE_KEYS.SELECTED_PATIENT;
const LEGACY_KEY_STORAGE = STORAGE_KEYS.LEGACY_KEY;
const LEGACY_ID_STORAGE = STORAGE_KEYS.LEGACY_ID;
const PATIENTS_CHANGED = 'sci:saved-patients-changed';
const PBKDF2_ITERATIONS = 310_000;

export const DEFAULT_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

let currentIdleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let lockDeferredUntilTxFinishes = false;
let pendingTxUnsubscribe: (() => void) | null = null;
let activityListenersRegistered = false;

function attemptAutoLock(): void {
  if (!unlockedKey) return;

  if (isTransactionPending()) {
    lockDeferredUntilTxFinishes = true;
    if (!pendingTxUnsubscribe) {
      pendingTxUnsubscribe = subscribePendingTransactions((pending) => {
        if (!pending && lockDeferredUntilTxFinishes) {
          lockDeferredUntilTxFinishes = false;
          if (pendingTxUnsubscribe) {
            pendingTxUnsubscribe();
            pendingTxUnsubscribe = null;
          }
          attemptAutoLock();
        }
      });
    }
    return;
  }

  localIdentity.lock();
}

function resetIdleTimer(): void {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (!unlockedKey || currentIdleTimeoutMs <= 0) return;
  idleTimer = setTimeout(() => {
    attemptAutoLock();
  }, currentIdleTimeoutMs);
}

function handleVisibilityChange(): void {
  if (typeof document === 'undefined') return;
  if (document.visibilityState === 'hidden') {
    attemptAutoLock();
  } else if (document.visibilityState === 'visible') {
    resetIdleTimer();
  }
}

/**
 * Keys forgotten in another tab must not stay decrypted in this one (#509).
 * `storage` fires only in the other tabs; `key` is null for a full clear.
 */
function handleStorageChange(event: StorageEvent): void {
  if (event.key !== null && event.key !== PATIENTS_STORAGE) return;
  if (getStorageItem(PATIENTS_STORAGE) === null) localIdentity.lock();
}

function ensureActivityListeners(): void {
  if (
    activityListenersRegistered ||
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function'
  ) {
    return;
  }
  activityListenersRegistered = true;
  const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
  for (const event of events) {
    window.addEventListener(event, resetIdleTimer, { passive: true });
  }
  window.addEventListener('storage', handleStorageChange);
  if (
    typeof document !== 'undefined' &&
    typeof document.addEventListener === 'function'
  ) {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
}

let unlockedKey: CryptoKey | null = null;
let unlockedPatients: SavedPatient[] | null = null;
let unlockedSelectedNickname = '';

function encodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function parseEncryptedPatients(
  value: string | null,
): EncryptedPatients | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      parsed.version === 1 &&
      'kdf' in parsed &&
      parsed.kdf === 'PBKDF2-SHA-256' &&
      'iterations' in parsed &&
      typeof parsed.iterations === 'number' &&
      Number.isInteger(parsed.iterations) &&
      parsed.iterations >= 100_000 &&
      parsed.iterations <= 1_000_000 &&
      'salt' in parsed &&
      typeof parsed.salt === 'string' &&
      'iv' in parsed &&
      typeof parsed.iv === 'string' &&
      'ciphertext' in parsed &&
      typeof parsed.ciphertext === 'string'
    ) {
      return parsed as EncryptedPatients;
    }
    return null;
  } catch {
    return null;
  }
}

async function deriveStorageKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
) {
  const material = await subtleCrypto().importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtleCrypto().deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encryptPatients(
  patients: SavedPatient[],
  selectedNickname: string,
  key: CryptoKey,
): Promise<EncryptedPatients> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtleCrypto().encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify({ patients, selectedNickname })),
  );
  return {
    version: 1,
    kdf: 'PBKDF2-SHA-256',
    iterations: PBKDF2_ITERATIONS,
    salt: '',
    iv: encodeBytes(iv),
    ciphertext: encodeBytes(new Uint8Array(ciphertext)),
  };
}

async function decryptPatients(
  envelope: EncryptedPatients,
  passphrase: string,
) {
  const key = await deriveStorageKey(
    passphrase,
    decodeBytes(envelope.salt),
    envelope.iterations,
  );
  const plaintext = await subtleCrypto().decrypt(
    { name: 'AES-GCM', iv: decodeBytes(envelope.iv) },
    key,
    decodeBytes(envelope.ciphertext),
  );
  const parsed: unknown = JSON.parse(new TextDecoder().decode(plaintext));
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('patients' in parsed)
  ) {
    throw new Error('The encrypted patient data is invalid.');
  }
  const patients = readPatients(JSON.stringify(parsed.patients));
  const selectedNickname =
    'selectedNickname' in parsed && typeof parsed.selectedNickname === 'string'
      ? parsed.selectedNickname
      : '';
  return { key, patients, selectedNickname };
}

function readPatients(value: string | null): SavedPatient[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (patient): patient is SavedPatient =>
        typeof patient?.nickname === 'string' &&
        typeof patient?.identifier === 'string' &&
        typeof patient?.key === 'string',
    );
  } catch {
    return [];
  }
}

function announcePatientsChanged(): void {
  window.dispatchEvent(new Event(PATIENTS_CHANGED));
}

async function persist(store: SavedPatientStore): Promise<boolean> {
  try {
    if (unlockedKey) {
      const envelope = await encryptPatients(
        store.patients,
        store.selectedNickname,
        unlockedKey,
      );
      const existing = parseEncryptedPatients(
        getStorageItem(PATIENTS_STORAGE),
      );
      if (!existing) return false;
      envelope.salt = existing.salt;
      setStorageItem(PATIENTS_STORAGE, JSON.stringify(envelope));
      removeStorageItem(SELECTED_STORAGE);
      unlockedPatients = store.patients;
      unlockedSelectedNickname = store.selectedNickname;
    } else {
      setStorageItem(PATIENTS_STORAGE, JSON.stringify(store.patients));
    }
    if (store.selectedNickname) {
      setStorageItem(SELECTED_STORAGE, store.selectedNickname);
    } else {
      removeStorageItem(SELECTED_STORAGE);
    }
    announcePatientsChanged();
    return true;
  } catch {
    return false;
  }
}

/** Patient references and keys are persisted only in this browser's storage. */
export const localIdentity = {
  load(): SavedPatientStore {
    if (typeof window === 'undefined') {
      return {
        patients: [],
        selectedNickname: '',
        encrypted: false,
        locked: false,
      };
    }
    try {
      const stored = getStorageItem(PATIENTS_STORAGE);
      const encrypted = parseEncryptedPatients(stored);
      if (encrypted) {
        const patients =
          unlockedKey && unlockedPatients ? unlockedPatients : [];
        const selectedNickname = patients.some(
          (patient) => patient.nickname === unlockedSelectedNickname,
        )
          ? unlockedSelectedNickname
          : (patients.at(-1)?.nickname ?? '');
        return {
          patients,
          selectedNickname,
          encrypted: true,
          locked: !unlockedKey,
        };
      }
      let patients = readPatients(stored);
      if (stored === null) {
        const identifier = getStorageItem(LEGACY_ID_STORAGE) ?? '';
        const key = getStorageItem(LEGACY_KEY_STORAGE) ?? '';
        if (identifier && key) {
          patients = [{ nickname: 'Saved patient', identifier, key }];
          setStorageItem(PATIENTS_STORAGE, JSON.stringify(patients));
          removeStorageItem(LEGACY_ID_STORAGE);
          removeStorageItem(LEGACY_KEY_STORAGE);
        }
      }
      const requested = getStorageItem(SELECTED_STORAGE) ?? '';
      const selectedNickname = patients.some(
        (patient) => patient.nickname === requested,
      )
        ? requested
        : (patients.at(-1)?.nickname ?? '');
      return { patients, selectedNickname, encrypted: false, locked: false };
    } catch {
      return {
        patients: [],
        selectedNickname: '',
        encrypted: false,
        locked: false,
      };
    }
  },
  async enableEncryption(passphrase: string): Promise<boolean> {
    if (typeof window === 'undefined' || passphrase.length < 12) return false;
    try {
      const stored = getStorageItem(PATIENTS_STORAGE);
      if (parseEncryptedPatients(stored)) return false;
      const { patients } = this.load();
      const selectedNickname = getStorageItem(SELECTED_STORAGE) ?? '';
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const storageKey = await deriveStorageKey(
        passphrase,
        salt,
        PBKDF2_ITERATIONS,
      );
      const envelope = await encryptPatients(
        patients,
        selectedNickname,
        storageKey,
      );
      envelope.salt = encodeBytes(salt);
      setStorageItem(PATIENTS_STORAGE, JSON.stringify(envelope));
      removeStorageItem(SELECTED_STORAGE);
      removeStorageItem(LEGACY_ID_STORAGE);
      removeStorageItem(LEGACY_KEY_STORAGE);
      unlockedKey = storageKey;
      unlockedPatients = patients;
      unlockedSelectedNickname = selectedNickname;
      ensureActivityListeners();
      resetIdleTimer();
      announcePatientsChanged();
      return true;
    } catch {
      return false;
    }
  },
  async unlock(passphrase: string): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    try {
      const envelope = parseEncryptedPatients(
        getStorageItem(PATIENTS_STORAGE),
      );
      if (!envelope) return false;
      const result = await decryptPatients(envelope, passphrase);
      unlockedKey = result.key;
      unlockedPatients = result.patients;
      unlockedSelectedNickname = result.selectedNickname;
      ensureActivityListeners();
      resetIdleTimer();
      announcePatientsChanged();
      return true;
    } catch {
      this.lock();
      return false;
    }
  },
  lock(): void {
    unlockedKey = null;
    unlockedPatients = null;
    unlockedSelectedNickname = '';
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    lockDeferredUntilTxFinishes = false;
    if (pendingTxUnsubscribe) {
      pendingTxUnsubscribe();
      pendingTxUnsubscribe = null;
    }
    if (typeof window !== 'undefined') announcePatientsChanged();
  },
  async save(
    nickname: string,
    identifier: string,
    key: string,
  ): Promise<boolean> {
    const cleanNickname = nickname.trim();
    if (!cleanNickname) return false;
    const store = this.load();
    if (store.locked) return false;
    const { patients } = store;
    const existing = patients.findIndex(
      (patient) =>
        patient.nickname.toLowerCase() === cleanNickname.toLowerCase(),
    );
    const patient = { nickname: cleanNickname, identifier, key };
    const next = [...patients];
    if (existing >= 0) next[existing] = patient;
    else next.push(patient);
    return persist({
      ...store,
      patients: next,
      selectedNickname: cleanNickname,
    });
  },
  async select(nickname: string): Promise<boolean> {
    const store = this.load();
    if (store.locked) return false;
    const { patients } = store;
    if (nickname && !patients.some((patient) => patient.nickname === nickname))
      return false;
    return persist({ ...store, patients, selectedNickname: nickname });
  },
  async rename(currentNickname: string, newNickname: string): Promise<boolean> {
    const cleanNickname = newNickname.trim();
    if (!cleanNickname) return false;
    const store = this.load();
    if (store.locked) return false;
    const { patients, selectedNickname } = store;
    if (
      patients.some(
        (patient) =>
          patient.nickname !== currentNickname &&
          patient.nickname.toLowerCase() === cleanNickname.toLowerCase(),
      )
    ) {
      return false;
    }
    const next = patients.map((patient) =>
      patient.nickname === currentNickname
        ? { ...patient, nickname: cleanNickname }
        : patient,
    );
    if (!next.some((patient) => patient.nickname === cleanNickname))
      return false;
    return persist({
      ...store,
      patients: next,
      selectedNickname:
        selectedNickname === currentNickname ? cleanNickname : selectedNickname,
    });
  },
  async remove(nickname: string): Promise<boolean> {
    const store = this.load();
    if (store.locked) return false;
    const { patients, selectedNickname } = store;
    const next = patients.filter((patient) => patient.nickname !== nickname);
    if (next.length === patients.length) return false;
    const nextSelected =
      selectedNickname === nickname
        ? (next.at(-1)?.nickname ?? '')
        : selectedNickname;
    resetIdleTimer();
    return persist({
      ...store,
      patients: next,
      selectedNickname: nextSelected,
    });
  },
  /**
   * Deletes every saved reference and key from this browser (#509). Works
   * while the keys are locked, so a forgotten passphrase is not a dead end.
   * Other devices keep their own copies; nothing here can reach them.
   */
  forgetAll(): boolean {
    const removed = [
      PATIENTS_STORAGE,
      SELECTED_STORAGE,
      LEGACY_ID_STORAGE,
      LEGACY_KEY_STORAGE,
    ].map((key) => removeStorageItem(key));
    // Drops the decrypted copy and tells the page, in that order.
    this.lock();
    return removed.every(Boolean);
  },
  setIdleTimeout(ms: number): void {
    currentIdleTimeoutMs = Math.max(0, ms);
    if (unlockedKey) {
      resetIdleTimer();
    }
  },
  getIdleTimeout(): number {
    return currentIdleTimeoutMs;
  },
  touchActivity(): void {
    resetIdleTimer();
  },
  isLocked(): boolean {
    return !unlockedKey;
  },
  _resetAutoLockForTesting(): void {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    lockDeferredUntilTxFinishes = false;
    if (pendingTxUnsubscribe) {
      pendingTxUnsubscribe();
      pendingTxUnsubscribe = null;
    }
    activityListenersRegistered = false;
    currentIdleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS;
  },
};
