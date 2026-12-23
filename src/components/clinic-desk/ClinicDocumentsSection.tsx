'use client';

import { useState } from 'react';

import {
  addDocument,
  DOCUMENT_KINDS,
  DOCUMENT_MIME_TYPES,
  formatFileSize,
  isDocumentKind,
  isExpiringSoon,
  loadDocuments,
  MAX_DOCUMENT_BYTES,
  removeDocument,
  type DocumentKind,
} from '@/lib/clinic-documents';
import { Alert, Button, Card } from '@/components/ui';

export interface ClinicDocumentsSectionProps {
  clinicAddress: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export function ClinicDocumentsSection({
  clinicAddress,
  t,
}: ClinicDocumentsSectionProps) {
  const [documents, setDocuments] = useState(() => loadDocuments(clinicAddress));
  const [kind, setKind] = useState<DocumentKind>('licence');
  const [expiresAt, setExpiresAt] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  function handleUpload() {
    if (!selectedFile) {
      setErrors(['documents.errorFile']);
      return;
    }
    const result = addDocument(clinicAddress, {
      name: selectedFile.name,
      kind,
      mimeType: selectedFile.type,
      size: selectedFile.size,
      expiresAt: expiresAt || null,
      notes,
    });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setDocuments(loadDocuments(clinicAddress));
    setErrors([]);
    setSelectedFile(null);
    setExpiresAt('');
    setNotes('');
    setFileInputKey((value) => value + 1);
  }

  function handleRemove(id: string) {
    if (removeDocument(clinicAddress, id)) {
      setDocuments(loadDocuments(clinicAddress));
    }
  }

  return (
    <section aria-labelledby="clinic-documents" className="space-y-5">
      <div>
        <h2 id="clinic-documents" className="text-lg font-semibold">
          {t('documents.title')}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          {t('documents.note')}
        </p>
      </div>

      <Card className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="block text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              {t('documents.kind')}
            </span>
            <select
              value={kind}
              onChange={(event) => {
                if (isDocumentKind(event.target.value)) setKind(event.target.value);
              }}
              className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            >
              {DOCUMENT_KINDS.map((option) => (
                <option key={option} value={option}>
                  {t(`documents.kinds.${option}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
              {t('documents.expiry')}
            </span>
            <input
              type="date"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            />
          </label>
        </div>

        <label className="block">
          <span className="block text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            {t('documents.chooseFile')}
          </span>
          <input
            key={fileInputKey}
            type="file"
            accept={DOCUMENT_MIME_TYPES.join(',')}
            onChange={(event) => {
              setSelectedFile(event.target.files?.[0] ?? null);
              setErrors([]);
            }}
            className="mt-1 block w-full text-sm"
          />
          <span className="mt-1 block text-xs text-[var(--color-ink-soft)]">
            {t('documents.maxSize', { size: formatFileSize(MAX_DOCUMENT_BYTES) })}
          </span>
        </label>

        <label className="block">
          <span className="block text-xs uppercase tracking-wide text-[var(--color-ink-soft)]">
            {t('documents.notes')}
          </span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder={t('documents.notesPlaceholder')}
            rows={2}
            className="mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
        </label>

        {errors.length > 0 && (
          <Alert>
            <ul className="list-inside list-disc space-y-0.5">
              {errors.map((error) => (
                <li key={error}>{t(error)}</li>
              ))}
            </ul>
          </Alert>
        )}

        <Button onClick={handleUpload}>{t('documents.upload')}</Button>
      </Card>

      {documents.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--color-line)] px-6 py-8 text-center text-sm text-[var(--color-ink-soft)]">
          {t('documents.empty')}
        </p>
      ) : (
        <ul className="space-y-2">
          {documents.map((doc) => (
            <li key={doc.id}>
              <Card className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium break-all">{doc.name}</div>
                  <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
                    {t(`documents.kinds.${doc.kind}`)} · {formatFileSize(doc.size)} ·{' '}
                    {t('documents.uploaded', { date: doc.uploadedAt.slice(0, 10) })}
                  </div>
                  {doc.expiresAt && (
                    <div className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
                      {t('documents.expires', { date: doc.expiresAt })}
                      {isExpiringSoon(doc) && (
                        <span className="ms-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-900">
                          {t('documents.expirySoon')}
                        </span>
                      )}
                    </div>
                  )}
                  {doc.notes && (
                    <p className="mt-1 text-xs text-[var(--color-ink-soft)]">{doc.notes}</p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  className="px-3 py-1.5 text-xs"
                  onClick={() => handleRemove(doc.id)}
                >
                  {t('documents.remove')}
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
