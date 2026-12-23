'use client';

import { useState } from 'react';

import { Alert, Button, Card, Empty } from '@/components/ui';
import { useWallet } from '@/lib/wallet';
import { useWalletActivity } from '@/lib/wallet-sessions';
import { localeTag } from '@/i18n/translate';
import { useLocaleContext } from '@/i18n/LocaleContext';

export default function SecurityPage() {
  const { address, walletName, disconnect } = useWallet();
  const { locale } = useLocaleContext();
  const activity = useWalletActivity();
  const [revoking, setRevoking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revokeCurrentSession() {
    setRevoking(true);
    setError(null);
    setMessage(null);
    try {
      await disconnect();
      setMessage('This browser session has been disconnected.');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'This browser session could not be disconnected.',
      );
    } finally {
      setRevoking(false);
    }
  }

  const dateFormatter = new Intl.DateTimeFormat(localeTag(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          Activity and sessions
        </h1>
        <p className="text-sm text-[var(--color-ink-soft)]">
          Review recent wallet connection activity and disconnect this browser.
        </p>
      </header>

      <Alert kind="info">
        SCI Healthcare uses non-custodial wallets and has no central account
        server. It can show activity recorded on this browser, but cannot
        discover or remotely revoke sessions on other devices. Disconnect those
        through the wallet provider on each device.
      </Alert>

      {error && <Alert>{error}</Alert>}
      {message && <Alert kind="success">{message}</Alert>}

      <section aria-labelledby="active-sessions-heading" className="space-y-3">
        <h2 id="active-sessions-heading" className="text-lg font-semibold">
          Active sessions
        </h2>
        {address ? (
          <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">This browser</p>
              <p className="text-sm text-[var(--color-ink-soft)]">
                {walletName ?? 'Connected wallet'}
              </p>
            </div>
            <Button
              variant="danger"
              disabled={revoking}
              onClick={() => void revokeCurrentSession()}
            >
              {revoking ? 'Disconnecting…' : 'Revoke this session'}
            </Button>
          </Card>
        ) : (
          <Empty>No wallet session is active in this browser.</Empty>
        )}
      </section>

      <section aria-labelledby="login-activity-heading" className="space-y-3">
        <h2 id="login-activity-heading" className="text-lg font-semibold">
          Recent login activity
        </h2>
        {activity.length === 0 ? (
          <Empty>
            Wallet connections on this browser will appear here. No wallet
            address or credential is saved in this activity log.
          </Empty>
        ) : (
          <Card className="p-4 sm:p-5">
            <ol className="divide-y divide-[var(--color-line)]">
              {activity.map((event) => (
                <li
                  key={event.id}
                  className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <span className="text-sm">
                    Wallet {event.type} · {event.walletName}
                  </span>
                  <time
                    dateTime={event.at}
                    className="text-xs text-[var(--color-ink-soft)]"
                  >
                    {dateFormatter.format(new Date(event.at))}
                  </time>
                </li>
              ))}
            </ol>
          </Card>
        )}
      </section>
    </div>
  );
}
