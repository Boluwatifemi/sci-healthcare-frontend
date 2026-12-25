// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import {
  addDocument,
  formatFileSize,
  isExpiringSoon,
  loadDocuments,
  MAX_DOCUMENT_BYTES,
  removeDocument,
  validateDocument,
} from './clinic-documents';
import { STORAGE_KEYS } from './storage';

const CLINIC = 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U';

const validInput = {
  name: 'clinic-licence.pdf',
  kind: 'licence' as const,
  mimeType: 'application/pdf',
  size: 120_000,
  expiresAt: '2027-01-01',
  notes: 'Annual licence',
};

describe('clinic documents', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('validates name, type, size and expiry', () => {
    expect(validateDocument(validInput)).toEqual([]);
    expect(
      validateDocument({ ...validInput, name: ' ', mimeType: 'text/html', size: MAX_DOCUMENT_BYTES + 1 }),
    ).toEqual(
      expect.arrayContaining([
        'documents.errorName',
        'documents.errorType',
        'documents.errorTooLarge',
      ]),
    );
    expect(validateDocument({ ...validInput, size: 0 })).toContain('documents.errorSize');
  });

  it('adds, lists and removes documents per clinic', () => {
    const result = addDocument(CLINIC, validInput, new Date('2026-06-01T10:00:00Z'), 'doc-1');
    expect(result.ok).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEYS.CLINIC_DOCUMENTS)).toContain('doc-1');

    const other = addDocument('GOTHER', validInput, new Date('2026-06-02T10:00:00Z'), 'doc-2');
    expect(other.ok).toBe(true);

    expect(loadDocuments(CLINIC).map((doc) => doc.id)).toEqual(['doc-1']);
    expect(loadDocuments('GOTHER').map((doc) => doc.id)).toEqual(['doc-2']);

    expect(removeDocument(CLINIC, 'doc-1')).toBe(true);
    expect(loadDocuments(CLINIC)).toEqual([]);
    expect(removeDocument(CLINIC, 'missing')).toBe(false);
  });

  it('returns validation errors and stores nothing invalid', () => {
    const result = addDocument(CLINIC, { ...validInput, mimeType: 'application/zip' });
    expect(result.ok).toBe(false);
    expect(loadDocuments(CLINIC)).toEqual([]);
  });

  it('flags documents expiring within 30 days and formats sizes', () => {
    const doc = {
      id: 'doc-1',
      name: 'licence.pdf',
      kind: 'licence' as const,
      mimeType: 'application/pdf',
      size: 120_000,
      expiresAt: '2026-06-15',
      uploadedAt: '2026-06-01T10:00:00.000Z',
      notes: '',
    };
    expect(isExpiringSoon(doc, new Date('2026-06-01T00:00:00Z'))).toBe(true);
    expect(isExpiringSoon(doc, new Date('2026-04-01T00:00:00Z'))).toBe(false);
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.00 MB');
  });
});
