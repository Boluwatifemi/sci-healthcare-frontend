/**
 * Clinic verification documents (#580).
 *
 * Providers upload licences, certifications and verification evidence. The
 * browser keeps the document metadata locally (name, kind, size, expiry) so
 * the desk can manage its checklist between sessions without sending file
 * contents to an indexer that has no upload route yet. Files never leave the
 * device here; a production deployment would stream them to an attested
 * document service.
 */

import { getStorageItem, setStorageItem, STORAGE_KEYS } from './storage';

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const DOCUMENT_KINDS = ['licence', 'certification', 'verification'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export type ClinicDocument = {
  id: string;
  name: string;
  kind: DocumentKind;
  mimeType: string;
  size: number;
  expiresAt: string | null;
  uploadedAt: string;
  notes: string;
};

export type NewClinicDocument = {
  name: string;
  kind: DocumentKind;
  mimeType: string;
  size: number;
  expiresAt?: string | null;
  notes?: string;
};

type DocumentStore = Record<string, ClinicDocument[]>;

function readStore(): DocumentStore {
  const raw = getStorageItem(STORAGE_KEYS.CLINIC_DOCUMENTS);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const store: DocumentStore = {};
    for (const [address, docs] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(docs)) {
        store[address] = docs.filter(
          (doc): doc is ClinicDocument =>
            !!doc &&
            typeof doc === 'object' &&
            typeof (doc as ClinicDocument).id === 'string' &&
            typeof (doc as ClinicDocument).name === 'string',
        );
      }
    }
    return store;
  } catch {
    return {};
  }
}

function writeStore(store: DocumentStore): boolean {
  return setStorageItem(STORAGE_KEYS.CLINIC_DOCUMENTS, JSON.stringify(store));
}

export function isDocumentKind(value: unknown): value is DocumentKind {
  return (
    typeof value === 'string' &&
    (DOCUMENT_KINDS as readonly string[]).includes(value)
  );
}

export function isAllowedMimeType(mimeType: string): boolean {
  return (DOCUMENT_MIME_TYPES as readonly string[]).includes(mimeType);
}

/** Validation error keys; the UI translates them. Empty means valid. */
export function validateDocument(input: NewClinicDocument): string[] {
  const errors: string[] = [];
  if (!input.name.trim()) errors.push('documents.errorName');
  if (!isDocumentKind(input.kind)) errors.push('documents.errorKind');
  if (!isAllowedMimeType(input.mimeType)) errors.push('documents.errorType');
  if (!Number.isFinite(input.size) || input.size <= 0) {
    errors.push('documents.errorSize');
  } else if (input.size > MAX_DOCUMENT_BYTES) {
    errors.push('documents.errorTooLarge');
  }
  if (input.expiresAt) {
    const expiry = new Date(`${input.expiresAt}T23:59:59Z`).getTime();
    if (!Number.isFinite(expiry)) errors.push('documents.errorExpiry');
  }
  return errors;
}

function nextId(now: number): string {
  return `doc-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadDocuments(clinicAddress: string): ClinicDocument[] {
  if (!clinicAddress) return [];
  const docs = readStore()[clinicAddress];
  return Array.isArray(docs) ? [...docs].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)) : [];
}

export function addDocument(
  clinicAddress: string,
  input: NewClinicDocument,
  now: number | Date = Date.now(),
  id?: string,
):
  | { ok: true; document: ClinicDocument }
  | { ok: false; errors: string[] } {
  if (!clinicAddress) return { ok: false, errors: ['documents.errorAddress'] };
  const errors = validateDocument(input);
  if (errors.length > 0) return { ok: false, errors };

  const uploadedAt = new Date(now instanceof Date ? now.getTime() : now).toISOString();
  const document: ClinicDocument = {
    id: id ?? nextId(new Date(uploadedAt).getTime()),
    name: input.name.trim(),
    kind: input.kind,
    mimeType: input.mimeType,
    size: input.size,
    expiresAt: input.expiresAt ?? null,
    uploadedAt,
    notes: (input.notes ?? '').trim(),
  };
  const store = readStore();
  store[clinicAddress] = [document, ...(store[clinicAddress] ?? [])];
  if (!writeStore(store)) return { ok: false, errors: ['documents.errorStorage'] };
  return { ok: true, document };
}

export function removeDocument(clinicAddress: string, documentId: string): boolean {
  if (!clinicAddress) return false;
  const store = readStore();
  const docs = store[clinicAddress] ?? [];
  const next = docs.filter((doc) => doc.id !== documentId);
  if (next.length === docs.length) return false;
  store[clinicAddress] = next;
  return writeStore(store);
}

/** A document expiring within `days` days (or already expired). */
export function isExpiringSoon(
  document: ClinicDocument,
  now: number | Date = Date.now(),
  days = 30,
): boolean {
  if (!document.expiresAt) return false;
  const expiry = new Date(`${document.expiresAt}T23:59:59Z`).getTime();
  if (!Number.isFinite(expiry)) return false;
  const nowMs = now instanceof Date ? now.getTime() : now;
  return expiry - nowMs <= days * 86_400_000;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
