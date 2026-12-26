'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { CopyValue } from '@/components/CopyValue';
import { DetailLink } from '@/components/DetailLink';
import { GlossaryTerm } from '@/components/GlossaryTerm';
import { HelpLink } from '@/components/HelpLink';
import { SecretKeyInput } from '@/components/SecretKeyInput';
import { Alert, Button, Card } from '@/components/ui';
import { importMessages } from '@/i18n/import-messages';
import { useFeatureLocale } from '@/i18n/LocaleContext';
import { formatDate, formatUsdc } from '@/lib/amounts';
import { trackEvent } from '@/lib/analytics';
import { beneficiaryRef, generateKey } from '@/lib/beneficiary';
import { humaniseError, VOUCHER_ERRORS } from '@/lib/errors';
import {
  invalidateVouchers,
  useProviders,
  useUsdcTrustline,
} from '@/lib/hooks';
import { usdc, voucher } from '@/lib/protocol';
import { TransactionTimeoutError } from '@/lib/stellar';
import {
  importTotal,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  MIN_KEY_LENGTH,
  parseRecipients,
  recipientsTemplateCsv,
  type ImportedRecipient,
  type ImportIssue,
  type ImportResult,
} from '@/lib/recipient-import';
import { useWallet } from '@/lib/wallet';

type Outcome =
  | { line: number; state: 'funded'; voucherId: string | null; hash: string }
  | {
      line: number;
      state: 'failed';
      error: string;
      /** Sent, but not confirmed in time: it may still go through. */
      unconfirmed: boolean;
    };

/**
 * Bulk funding from a recipients file (#494).
 *
 * Load → review → sign. The file is read and validated in the browser
 * (`src/lib/recipient-import.ts`), every problem is listed with its line, and
 * only the rows that passed are offered for funding. Nothing is signed until
 * the funder presses Fund; each voucher is then its own transaction,
 * simulated before the wallet is asked (as every write is), funded in file
 * order. The first failure stops the run so a declined signature or an empty
 * balance is not repeated for every remaining row; what was funded stays
 * funded and the rest can be retried. A voucher that was sent but not confirmed
 * in time is unticked, so a retry cannot fund the same patient twice.
 *
 * Patient references and keys never leave the device: they are only hashed
 * into a beneficiary reference at signing time, exactly as in the single
 * checkout.
 */
export default function ImportRecipientsPage() {
  const { t, locale } = useFeatureLocale(importMessages);
  const { address, signTransaction, connect } = useWallet();
  const trustline = useUsdcTrustline();
  const {
    providers,
    isLoading: providersLoading,
    error: providersError,
  } = useProviders({
    status: 'Active',
  });

  const [source, setSource] = useState<{ text: string; name: string } | null>(
    null,
  );
  const [tooLarge, setTooLarge] = useState(false);
  const [pasted, setPasted] = useState('');
  const [batchKey, setBatchKey] = useState('');
  const [generatedKey, setGeneratedKey] = useState(false);
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [outcomes, setOutcomes] = useState<Map<number, Outcome>>(new Map());
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const hasBatchKey = batchKey.length >= MIN_KEY_LENGTH;
  // Validated against the live clinic directory; a missing key is not a
  // problem with the file, so it is raised at the funding step instead.
  const result: ImportResult | null = useMemo(
    () =>
      source && !providersLoading
        ? parseRecipients(source.text, { providers }, source.name)
        : null,
    [source, providers, providersLoading],
  );

  // Rows still to fund: validated, not removed by the funder, not funded yet.
  const pending = useMemo(
    () =>
      (result?.recipients ?? []).filter(
        (r) => !removed.has(r.line) && outcomes.get(r.line)?.state !== 'funded',
      ),
    [result, removed, outcomes],
  );
  const missingKey = pending.some((r) => r.key === null) && !hasBatchKey;
  const total = importTotal(pending);
  const funding = progress !== null;

  useEffect(() => {
    if (!address) return;
    let ignore = false;
    usdc
      .balance(address)
      .then((value) => !ignore && setBalance(value))
      .catch(() => !ignore && setBalance(null));
    return () => {
      ignore = true;
    };
  }, [address, outcomes]);

  function load(text: string, name: string) {
    setTooLarge(false);
    setSource({ text, name });
    setRemoved(new Set());
    setOutcomes(new Map());
  }

  async function onFile(file: File) {
    if (file.size > MAX_IMPORT_BYTES) {
      setSource(null);
      setTooLarge(true);
      return;
    }
    load(await file.text(), file.name);
  }

  function downloadTemplate() {
    const blob = new Blob([recipientsTemplateCsv(providers[0])], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'recipients-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function fundAll() {
    if (!address) return void connect();
    if (pending.length === 0 || missingKey || trustline.status === 'missing')
      return;
    const batch = [...pending];
    setProgress({ current: 0, total: batch.length });
    // A retry starts clean: an earlier failure is either retried now or was
    // left out of the batch, and either way its message no longer applies.
    // Except an unconfirmed one that is still left out: it needs checking.
    const next = new Map(
      [...outcomes].filter(
        ([line, outcome]) =>
          outcome.state === 'funded' ||
          (outcome.unconfirmed && removed.has(line)),
      ),
    );
    try {
      for (let i = 0; i < batch.length; i++) {
        const row = batch[i]!;
        setProgress({ current: i + 1, total: batch.length });
        try {
          const ref = await beneficiaryRef(row.patient, row.key ?? batchKey);
          const res = await voucher.create(
            {
              funder: address,
              beneficiaryRef: ref,
              provider: row.clinic,
              serviceCode: row.serviceCode,
              amount: row.amount,
              expiresAt: row.expiresAt,
            },
            signTransaction,
          );
          const id =
            typeof res.returnValue === 'bigint' ||
            typeof res.returnValue === 'number'
              ? String(res.returnValue)
              : null;
          next.set(row.line, {
            line: row.line,
            state: 'funded',
            voucherId: id,
            hash: res.hash,
          });
          trackEvent('voucher_funded');
        } catch (err) {
          const unconfirmed = err instanceof TransactionTimeoutError;
          next.set(row.line, {
            line: row.line,
            state: 'failed',
            error: humaniseError(err, VOUCHER_ERRORS, locale),
            unconfirmed,
          });
          if (unconfirmed)
            setRemoved((current) => new Set(current).add(row.line));
          break;
        } finally {
          setOutcomes(new Map(next));
        }
      }
    } finally {
      setProgress(null);
      void invalidateVouchers();
    }
  }

  const funded = [...outcomes.values()].filter(
    (o): o is Extract<Outcome, { state: 'funded' }> => o.state === 'funded',
  );
  const failure = [...outcomes.values()].find(
    (o): o is Extract<Outcome, { state: 'failed' }> => o.state === 'failed',
  );

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link
          href="/my"
          className="text-sm text-[var(--color-brand)] underline underline-offset-2"
        >
          {t('import.back')}
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">
          {t('import.title')}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--color-ink-soft)]">
          {t('import.intro', { max: MAX_IMPORT_ROWS })}
        </p>
        <p className="max-w-2xl text-xs leading-relaxed text-[var(--color-ink-soft)]">
          {t('import.privacy')} <GlossaryTerm term="beneficiaryRef" />.
        </p>
      </header>

      <Card className="space-y-4 p-4 sm:p-5">
        <h2 className="text-base font-semibold">{t('import.step1')}</h2>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            {t('import.formatTitle')}
          </summary>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-[var(--color-ink-soft)]">
            {(
              [
                'patient',
                'clinic',
                'service',
                'amount',
                'expires',
                'key',
              ] as const
            ).map((c) => (
              <li key={c}>{t(`import.columns.${c}`)}</li>
            ))}
          </ul>
          <p className="mt-2 text-[var(--color-ink-soft)]">
            {t('import.formatJson')}
          </p>
        </details>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,.txt,.json,text/csv,application/json"
            className="sr-only"
            aria-label={t('import.chooseFile')}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) await onFile(file);
              e.target.value = '';
            }}
          />
          <Button onClick={() => fileRef.current?.click()} disabled={funding}>
            {t('import.chooseFile')}
          </Button>
          <Button variant="ghost" onClick={downloadTemplate}>
            {t('import.template')}
          </Button>
          {source?.name && (
            <span className="text-xs text-[var(--color-ink-soft)]">
              {source.name}
            </span>
          )}
        </div>
        <label className="block text-sm">
          <span className="text-xs tracking-wide text-[var(--color-ink-soft)] uppercase">
            {t('import.pasteLabel')}
          </span>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={4}
            spellCheck={false}
            placeholder="patient,clinic,service,amount,expires_in_days"
            className="mono mt-1 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-xs"
          />
        </label>
        <Button
          variant="ghost"
          disabled={!pasted.trim() || funding}
          onClick={() => load(pasted, '')}
        >
          {t('import.check')}
        </Button>
      </Card>

      <Card className="space-y-3 p-4 sm:p-5">
        <h2 className="text-base font-semibold">{t('import.step2')}</h2>
        <p className="text-sm text-[var(--color-ink-soft)]">
          {t('import.keyHelp')}
        </p>
        <SecretKeyInput
          label={t('import.keyLabel')}
          value={batchKey}
          onChange={(value) => {
            setBatchKey(value);
            setGeneratedKey(false);
          }}
          action={
            <Button
              variant="ghost"
              onClick={() => {
                setBatchKey(generateKey());
                setGeneratedKey(true);
              }}
            >
              {t('import.generateKey')}
            </Button>
          }
        />
        {batchKey && !hasBatchKey && (
          <p className="text-xs text-[var(--color-danger)]">
            {t('import.keyShort', { min: MIN_KEY_LENGTH })}
          </p>
        )}
        {generatedKey && (
          <Alert kind="info">
            {t('import.keyKeep')}{' '}
            <CopyValue value={batchKey} label={t('import.copyKey')} />
          </Alert>
        )}
      </Card>

      {tooLarge && (
        <Alert>
          {t('import.issues.tooLarge', {
            max: `${MAX_IMPORT_BYTES / 1024} KB`,
          })}
        </Alert>
      )}
      {providersError && <Alert>{providersError}</Alert>}

      {result && (
        <section aria-labelledby="import-review" className="space-y-3">
          <h2 id="import-review" className="text-base font-semibold">
            {t('import.step3')}
          </h2>
          <p role="status" className="text-sm">
            {t('import.summary', {
              ready: result.recipients.length,
              rows: result.rowCount,
              issues: result.issues.length,
            })}
          </p>

          {result.issues.length > 0 && <IssueList issues={result.issues} />}

          {result.recipients.length > 0 && (
            <ReviewTable
              recipients={result.recipients}
              removed={removed}
              outcomes={outcomes}
              disabled={funding}
              onToggle={(line) =>
                setRemoved((current) => {
                  const next = new Set(current);
                  if (next.has(line)) next.delete(line);
                  else next.add(line);
                  return next;
                })
              }
            />
          )}
        </section>
      )}

      {result && result.recipients.length > 0 && (
        <Card className="space-y-3 p-4 sm:p-5">
          <h2 className="text-base font-semibold">{t('import.step4')}</h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[var(--color-ink-soft)] uppercase">
                {t('import.toFund')}
              </dt>
              <dd className="font-semibold">
                {t('import.vouchersCount', { count: pending.length })}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-ink-soft)] uppercase">
                <GlossaryTerm term="escrow">{t('import.total')}</GlossaryTerm>
              </dt>
              <dd className="mono font-semibold">
                ${formatUsdc(total, locale)}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-[var(--color-ink-soft)]">
            {t('import.signNote', { count: pending.length })}
          </p>

          {address && balance !== null && balance < total && (
            <Alert>
              {t('import.lowBalance', {
                balance: formatUsdc(balance, locale),
                total: formatUsdc(total, locale),
              })}{' '}
              <HelpLink topic="low-usdc" />
            </Alert>
          )}
          {address && trustline.status === 'missing' && (
            <Alert>
              {t('import.noTrustline')} <HelpLink topic="no-trustline" />
            </Alert>
          )}
          {missingKey && <Alert kind="info">{t('import.needKey')}</Alert>}

          {progress && (
            <p role="status" className="text-sm font-medium">
              {t('import.progress', {
                current: progress.current,
                total: progress.total,
              })}
            </p>
          )}

          <Button
            onClick={() => void fundAll()}
            disabled={
              funding ||
              pending.length === 0 ||
              (Boolean(address) &&
                (missingKey || trustline.status === 'missing'))
            }
          >
            {!address
              ? t('import.connect')
              : funding
                ? t('import.funding')
                : failure
                  ? t('import.retry', { count: pending.length })
                  : t('import.fund', { count: pending.length })}
          </Button>

          {funded.length > 0 && (
            <Alert kind="success">
              {t('import.fundedSummary', { count: funded.length })}{' '}
              <Link href="/my" className="underline underline-offset-2">
                {t('import.viewFunded')}
              </Link>
            </Alert>
          )}
          {failure && (
            <Alert>
              {t('import.failedRow', {
                line: failure.line,
                error: failure.error,
              })}{' '}
              <HelpLink error={failure.error} />
            </Alert>
          )}
        </Card>
      )}
    </div>
  );
}

function IssueList({ issues }: { issues: ImportIssue[] }) {
  const { t } = useFeatureLocale(importMessages);
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      <p className="font-medium">
        {t('import.issuesTitle', { count: issues.length })}
      </p>
      <ul className="mt-2 max-h-72 list-disc space-y-1 overflow-auto ps-5">
        {issues.map((issue, index) => (
          <li key={`${issue.line}-${issue.field ?? ''}-${issue.code}-${index}`}>
            {issue.line > 0 && (
              <span className="font-medium">
                {t('import.lineLabel', { line: issue.line })}{' '}
              </span>
            )}
            {issue.field && (
              <span className="mono text-xs">
                [{t(`import.fields.${issue.field}`)}]{' '}
              </span>
            )}
            {t(`import.issues.${issue.code}`, issue.params)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewTable({
  recipients,
  removed,
  outcomes,
  disabled,
  onToggle,
}: {
  recipients: ImportedRecipient[];
  removed: Set<number>;
  outcomes: Map<number, Outcome>;
  disabled: boolean;
  onToggle: (line: number) => void;
}) {
  const { t, locale } = useFeatureLocale(importMessages);
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)]">
      <table className="w-full text-start text-sm">
        <caption className="sr-only">{t('import.tableCaption')}</caption>
        <thead className="text-xs text-[var(--color-ink-soft)] uppercase">
          <tr className="border-b border-[var(--color-line)]">
            <th scope="col" className="px-3 py-2 text-start">
              {t('import.fields.line')}
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              {t('import.fields.patient')}
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              {t('import.fields.clinic')}
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              {t('import.fields.service')}
            </th>
            <th scope="col" className="px-3 py-2 text-end">
              {t('import.fields.amount')}
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              {t('import.fields.expiresOn')}
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              {t('import.fields.status')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-line)]">
          {recipients.map((r) => {
            const outcome = outcomes.get(r.line);
            const excluded = removed.has(r.line);
            return (
              <tr key={r.line} className={excluded ? 'opacity-50' : undefined}>
                <td className="mono px-3 py-2">{r.line}</td>
                <td className="px-3 py-2 break-all">{r.patient}</td>
                <td className="px-3 py-2">{r.clinicName}</td>
                <td className="px-3 py-2">{r.serviceLabel}</td>
                <td className="mono px-3 py-2 text-end">
                  ${formatUsdc(r.amount, locale)}
                </td>
                <td className="px-3 py-2">
                  {formatDate(new Date(r.expiresAt * 1000), locale)}
                </td>
                <td className="px-3 py-2">
                  {outcome?.state === 'funded' ? (
                    outcome.voucherId ? (
                      <DetailLink
                        detail={{ kind: 'voucher', id: outcome.voucherId }}
                        className="text-[var(--color-brand)] underline underline-offset-2"
                      >
                        {t('import.fundedAs', { id: outcome.voucherId })}
                      </DetailLink>
                    ) : (
                      t('import.funded')
                    )
                  ) : outcome?.state === 'failed' && !outcome.unconfirmed ? (
                    <span className="text-[var(--color-danger)]">
                      {t('import.failed')}
                    </span>
                  ) : (
                    <label className="inline-flex min-h-11 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={!excluded}
                        disabled={disabled}
                        onChange={() => onToggle(r.line)}
                        className="h-4 w-4"
                      />
                      <span>{t('import.include')}</span>
                      <span className="sr-only">
                        {t('import.lineLabel', { line: r.line })}
                      </span>
                    </label>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
