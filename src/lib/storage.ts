/**
 * Central storage registry and typed wrapper around browser localStorage.
 *
 * All client-side storage keys are declared and audited here (#331).
 * Modules must access storage via this module rather than invoking
 * `localStorage` directly, ensuring full visibility into stored data,
 * sensitivity, retention, and purpose.
 */

export const STORAGE_KEYS = {
  LOCALE: 'sci-locale',
  TESTNET_ACK: 'sci:testnet-notice-dismissed',
  LOW_BANDWIDTH: 'sci-low-bandwidth',
  DENSITY: 'sci-density',
  RECENT_FUNDED_CLINICS: 'sci-recent-funded-clinics',
  RECENT_VOUCHERS: 'sci-recent-voucher-ids',
  TOUR_DISMISSED: 'sci:demo-tour-done',
  PASSKEY_ID: 'sci:passkey:id',
  PASSKEY_ADDR: 'sci:passkey:address',
  PASSKEY_NAME: 'sci:passkey:name',
  SAVED_PATIENTS: 'sci:saved-patients',
  SELECTED_PATIENT: 'sci:selected-patient',
  LEGACY_KEY: 'sci:beneficiary-key',
  LEGACY_ID: 'sci:beneficiary-id',
  WALLET_CONNECTED: 'sci-wallet-connected',
  WALLET_ID: 'sci-wallet-id',
  WALLET_ACTIVITY: 'sci:wallet-activity',
  NOTIFICATIONS_READ: 'sci:notifications-read',
  THEME: 'sci-theme',
  ANALYTICS: 'sci-analytics',
  FAVOURITES: 'sci-favourite-clinics',
  OFFLINE_TX: 'sci-offline-tx-v1',
  STAFF_NOTES: 'sci:staff-notes',
  CLINIC_FORM_DRAFTS: 'sci:clinic-form-drafts',
  VOUCHER_FOLDERS: 'sci:voucher-folders',
  FILTER_PRESETS: 'sci-filter-presets',
  EXPIRY_REMINDERS: 'expiry-reminders-enabled',
  LOCAL_CURRENCY: 'sci-local-currency',
  FX_CACHE: 'sci-fx-rates',
  LAST_SCREEN: 'sci:last-screen',
  SCROLL_POSITIONS: 'sci:scroll-positions',
  CLIENT_ERRORS: 'sci:client-errors',
  CLINIC_DOCUMENTS: 'sci:clinic-documents',
  BENEFICIARY_FEEDBACK: 'sci:beneficiary-feedback',
  PROTOCOL_PARAMETERS: 'sci:protocol-parameters',
  RECURRING_PLANS: 'sci:recurring-plans',
  APPOINTMENTS: 'sci-healthcare:appointment-prototype:v1',
  FUNDER_IMPACT: 'sci:funder-impact-v1',
  WHATS_NEW_SEEN: 'sci:whats-new-seen',
  DEVICE_NAME: 'sci:device-name',
} as const;

/** Families of keys that end in a record id, one entry per record. */
export const STORAGE_KEY_PREFIXES = {
  PRESENCE_SECRET: 'sci-presence-secret:',
} as const;

type StorageKeyPrefix =
  (typeof STORAGE_KEY_PREFIXES)[keyof typeof STORAGE_KEY_PREFIXES];

export type StorageKey =
  | (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]
  | `${StorageKeyPrefix}${string}`;

export interface StorageEntry {
  key: StorageKey;
  purpose: string;
  duration: 'Session' | 'Persistent';
  sensitive: boolean;
}

export const STORAGE_REGISTRY: readonly StorageEntry[] = [
  {
    key: STORAGE_KEYS.SAVED_PATIENTS,
    purpose: 'Saved patient nicknames, pseudonymous identifiers and secret derivation keys for local voucher funding.',
    duration: 'Persistent',
    sensitive: true,
  },
  {
    key: STORAGE_KEYS.SELECTED_PATIENT,
    purpose: 'Nickname of the currently active patient profile in the funder form.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.LEGACY_ID,
    purpose: 'Legacy single-patient identifier awaiting migration to multi-patient store.',
    duration: 'Persistent',
    sensitive: true,
  },
  {
    key: STORAGE_KEYS.LEGACY_KEY,
    purpose: 'Legacy patient derivation key awaiting migration to multi-patient store.',
    duration: 'Persistent',
    sensitive: true,
  },
  {
    key: STORAGE_KEYS.FAVOURITES,
    purpose: 'Starred clinic Stellar addresses for quick lookup.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.ANALYTICS,
    purpose: 'Cookieless usage analytics opt-out preference flag.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.THEME,
    purpose: 'Color theme selection (light, dark, or system preference).',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.LOCALE,
    purpose: 'Selected user interface language code (e.g. en, fr, sw).',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.DENSITY,
    purpose: 'Compact or comfortable spacing for lists and tables.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.RECENT_FUNDED_CLINICS,
    purpose:
      'Public addresses of the clinics this browser most recently funded, offered as quick picks.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.LOW_BANDWIDTH,
    purpose: 'Low-bandwidth mode preference flag to reduce network transfers.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.TOUR_DISMISSED,
    purpose: 'Tracks whether the introductory tour has been completed or dismissed.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.TESTNET_ACK,
    purpose: 'Acknowledgement state of the testnet informational notice.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.RECENT_VOUCHERS,
    purpose: 'Recently viewed voucher IDs for convenient access.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.PASSKEY_ID,
    purpose: 'WebAuthn credential ID for passkey smart wallet authentication.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.PASSKEY_ADDR,
    purpose: 'Smart contract wallet address derived from the user passkey.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.PASSKEY_NAME,
    purpose: 'User-assigned label for the passkey smart wallet account.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.WALLET_CONNECTED,
    purpose: 'Session flag indicating whether a wallet was previously connected.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.WALLET_ID,
    purpose: 'Identifier of the last connected wallet module.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.WALLET_ACTIVITY,
    purpose: 'Recent wallet connection events for this browser; no wallet address or credentials.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.NOTIFICATIONS_READ,
    purpose: 'Read state for locally derived notification identifiers.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.OFFLINE_TX,
    purpose: 'Signed transaction envelopes queued locally during network outages.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.STAFF_NOTES,
    purpose: 'Local clinic staff annotations and triage notes per voucher.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.CLINIC_FORM_DRAFTS,
    purpose: 'Unsubmitted clinic registration and service form fields, keyed by public wallet address.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.VOUCHER_FOLDERS,
    purpose: 'Local funder-created folder names and voucher assignments, keyed by wallet address.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.FILTER_PRESETS,
    purpose: 'Named filter combinations for the clinic directory and voucher lists.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.EXPIRY_REMINDERS,
    purpose: 'Whether voucher expiry reminders are turned on for this browser.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.LOCAL_CURRENCY,
    purpose: 'Currency chosen for the local estimate shown beside USDC prices.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.FX_CACHE,
    purpose: 'Daily public exchange rates used for the local currency estimate.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.CLINIC_DOCUMENTS,
    purpose: 'Local metadata for clinic verification documents and licences.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.BENEFICIARY_FEEDBACK,
    purpose: 'Post-redemption beneficiary feedback ratings and comments.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.PROTOCOL_PARAMETERS,
    purpose: 'Locally saved protocol parameter drafts for admin review.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.RECURRING_PLANS,
    purpose: 'Funder recurring voucher funding plans with amount, interval, clinic, services and opaque patient reference.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.APPOINTMENTS,
    purpose: 'Clinic appointments booked in this browser: the clinic, service and time.',
    duration: 'Persistent',
    sensitive: true,
  },
  {
    // A prefix: one entry per voucher, ending in the voucher number.
    key: STORAGE_KEY_PREFIXES.PRESENCE_SECRET,
    purpose: 'Codes a patient must bring to the clinic, kept so the funder can print the pass again.',
    duration: 'Persistent',
    sensitive: true,
  },
  {
    key: STORAGE_KEYS.LAST_SCREEN,
    purpose:
      'Last screen visited (path and view filters only) and whether a transaction was in flight, so a relaunch can return to it (#499). Expires after 30 minutes.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.SCROLL_POSITIONS,
    purpose:
      'Scroll offset of recently visited screens in this tab, restored on back and forward navigation (#498).',
    duration: 'Session',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.CLIENT_ERRORS,
    purpose:
      'The last few client error messages in this tab, scrubbed of addresses and references, for the diagnostics support bundle (#500).',
    duration: 'Session',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.FUNDER_IMPACT,
    purpose: 'Cached aggregate counts and values for the connected funder dashboard.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.WHATS_NEW_SEEN,
    purpose: 'Date of the last release notes shown, so each is shown only once.',
    duration: 'Persistent',
    sensitive: false,
  },
  {
    key: STORAGE_KEYS.DEVICE_NAME,
    purpose: 'Name you gave this device on the settings page. Never sent anywhere.',
    duration: 'Persistent',
    sensitive: false,
  },
] as const;

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Reads a value from browser local storage by typed key.
 * Returns null if storage is unavailable or access is restricted.
 */
export function getStorageItem(key: string): string | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Writes a value to browser local storage. Fails silently if storage is blocked.
 */
export function setStorageItem(key: string, value: string): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes a key from browser local storage.
 */
export function removeStorageItem(key: string): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Reads a tab-scoped value (registry duration `Session`) from
 * sessionStorage. Returns null if storage is unavailable or blocked.
 */
export function getSessionItem(key: StorageKey): string | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes a tab-scoped value to sessionStorage. Fails silently if blocked. */
export function setSessionItem(key: StorageKey, value: string): boolean {
  const storage = getSessionStorage();
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Removes a tab-scoped value from sessionStorage. */
export function removeSessionItem(key: StorageKey): boolean {
  const storage = getSessionStorage();
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears all registered keys managed by this application, from
 * localStorage and, for `Session` entries, from sessionStorage too.
 */
export function clearAppStorage(): void {
  const storage = getStorage();
  if (storage) {
    try {
      for (const entry of STORAGE_REGISTRY) {
        storage.removeItem(entry.key);
      }
      // Collected first: removing while iterating shifts the indexes.
      const prefixes = Object.values(STORAGE_KEY_PREFIXES);
      const recordKeys: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && prefixes.some((prefix) => key.startsWith(prefix))) {
          recordKeys.push(key);
        }
      }
      for (const key of recordKeys) storage.removeItem(key);
    } catch {
      // Ignore restricted access
    }
  }
  for (const entry of STORAGE_REGISTRY) {
    if (entry.duration === 'Session') removeSessionItem(entry.key);
  }
}

export const appStorage = {
  get: getStorageItem,
  set: setStorageItem,
  remove: removeStorageItem,
  clear: clearAppStorage,
};
