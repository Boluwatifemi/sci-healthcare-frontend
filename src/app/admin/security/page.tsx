'use client';

import { useState } from 'react';

import { Alert, Button, Card } from '@/components/ui';
import { createTotpSecret, verifyTotpCode } from '@/lib/totp';

export default function SecuritySetupPage() {
  const [secret, setSecret] = useState('');
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function beginSetup() {
    setBusy(true);
    setError('');
    setVerified(false);
    try {
      const nextSecret = createTotpSecret();
      const label = 'SCI Healthcare:setup preview';
      const uri = `otpauth://totp/${encodeURIComponent(label)}?secret=${nextSecret}&issuer=SCI%20Healthcare&algorithm=SHA1&digits=6&period=30`;
      const QRCode = (await import('qrcode')).default;
      const image = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
      setSecret(nextSecret);
      setQr(image);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode() {
    setBusy(true);
    setError('');
    try {
      const matches = await verifyTotpCode(secret, code);
      setVerified(matches);
      if (!matches) {
        setError(
          'That code did not match. Check your authenticator app and try again.',
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase text-[var(--color-brand)]">
          Account security
        </p>
        <h1 className="mt-1 text-2xl font-semibold">
          Two-factor setup preview
        </h1>
      </header>

      <Alert kind="info">
        Preview only: this app has no account authentication service, so
        enabling TOTP here does not protect a wallet or restrict sign-in. The
        secret stays in this page&apos;s memory and is discarded when you leave.
        SMS delivery also requires a backend and is unavailable.
      </Alert>

      <Card className="space-y-5 p-5">
        <section aria-labelledby="totp-heading" className="space-y-3">
          <h2 id="totp-heading" className="text-lg font-semibold">
            Authenticator app (TOTP)
          </h2>
          <p className="text-sm text-[var(--color-ink-soft)]">
            Generate a temporary QR code, scan it with an authenticator app, and
            verify the six-digit code to preview enrollment.
          </p>
          {!secret ? (
            <Button disabled={busy} onClick={() => void beginSetup()}>
              {busy ? 'Preparing…' : 'Set up authenticator'}
            </Button>
          ) : (
            <div className="space-y-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- QR data URL is generated in-browser */}
              <img
                src={qr}
                alt="Temporary authenticator setup QR code"
                width="220"
                height="220"
              />
              <p className="text-sm">
                Manual setup key:{' '}
                <code className="break-all font-mono">{secret}</code>
              </p>
              <label className="block text-sm font-medium" htmlFor="totp-code">
                Six-digit verification code
              </label>
              <input
                id="totp-code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, ''))
                }
                className="block w-full max-w-xs rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 font-mono"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={busy || code.length !== 6}
                  onClick={() => void confirmCode()}
                >
                  Verify code
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setSecret('');
                    setQr('');
                    setCode('');
                    setVerified(false);
                    setError('');
                  }}
                >
                  Cancel setup
                </Button>
              </div>
              {verified && (
                <Alert kind="success">
                  Code verified. This is a local preview only; no account
                  security setting was changed.
                </Alert>
              )}
            </div>
          )}
        </section>

        <section
          aria-labelledby="sms-heading"
          className="space-y-2 border-t border-[var(--color-line)] pt-4"
        >
          <h2 id="sms-heading" className="font-semibold">
            SMS fallback
          </h2>
          <p className="text-sm text-[var(--color-ink-soft)]">
            Unavailable until a backend can verify phone ownership, send codes,
            and enforce them during sign-in. No phone number is collected here.
          </p>
          <Button disabled variant="ghost">
            SMS setup unavailable
          </Button>
        </section>
      </Card>

      {error && <Alert>{error}</Alert>}
    </div>
  );
}
