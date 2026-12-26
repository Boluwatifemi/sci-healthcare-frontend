import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import Link from 'next/link';

import { Analytics } from '@/components/Analytics';
import { AnalyticsToggle } from '@/components/AnalyticsToggle';
import { DensityToggle } from '@/components/DensityToggle';
import { BootMarker } from '@/components/BootMarker';
import { BuildVersion } from '@/components/BuildVersion';
import { CommandPalette } from '@/components/CommandPalette';
import { ErrorReporter } from '@/components/ErrorReporter';
import { PendingTransactionGuard } from '@/components/PendingTransactionGuard';
import { PwaInstallPrompt } from '@/components/PwaInstallPrompt';
import { ScrollRestorer } from '@/components/ScrollRestorer';
import { ServiceWorkerRegistration } from '@/components/ServiceWorkerRegistration';
import { SessionRestore } from '@/components/SessionRestore';
import { SwrProvider } from '@/components/SwrProvider';
import { TestnetNotice } from '@/components/TestnetNotice';
import { MockModeNotice } from '@/components/MockModeNotice';
import { ToastProvider } from '@/components/Toast';
import { SiteHeader } from '@/components/SiteHeader';
import { SkipToContent } from '@/components/SkipToContent';
import { WhatsNew } from '@/components/WhatsNew';
import { WalletProvider } from '@/lib/wallet';
import { config, isTestnet } from '@/lib/config';

import { LocaleProvider } from '@/i18n/LocaleContext';
import { resolveLocale } from '@/i18n/detect';
import { directionForLocale } from '@/i18n/direction';
import { translateServer } from '@/i18n/server';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { LocalCurrencySelect } from '@/components/LocalCurrencySelect';

import './globals.css';

export const metadata: Metadata = {
  title: 'SCI Healthcare — care vouchers on Stellar',
  description:
    'Prepaid, purpose-bound care vouchers. Money committed to a named clinic and a named service, released when care is confirmed delivered.',
  // Installable app (#74). The manifest itself is served from
  // `src/app/manifest.ts`; declaring it here keeps the link explicit (and is
  // what makes the install prompt available at all).
  manifest: '/manifest.webmanifest',
  applicationName: 'SCI Healthcare',
  icons: {
    icon: [
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: {
    capable: true,
    title: 'SCI Healthcare',
    statusBarStyle: 'default',
  },
};

/** Same brand colour the app paints with, so the chrome does not flash. */
export const viewport: Viewport = {
  themeColor: '#0f766e',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The language is resolved before the first byte (#277): an explicit
  // choice from NEXT_LOCALE wins, otherwise the browser's Accept-Language.
  // Passing it to LocaleProvider keeps the server render and hydration in
  // agreement, so no English flashes before the switch.
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  const initialLocale = resolveLocale(
    cookieStore.get('NEXT_LOCALE')?.value,
    headerList.get('accept-language'),
  );

  // suppressHydrationWarning: the theme init script sets data-theme before
  // paint, which the server render cannot know (#10).
  //
  // Every layout rule below is a logical utility, so the whole tree follows
  // the `dir` attribute (#131).
  return (
    <html
      lang={initialLocale}
      dir={directionForLocale(initialLocale)}
      suppressHydrationWarning
    >
      <head>
        {/* Theme before paint (#10): stored override, else the OS setting.
            A same-origin script in the server HTML rather than an inline
            `dangerouslySetInnerHTML` script: React renders inline script
            content through `innerHTML`, a Trusted Types script sink (#147).
            Parser-inserted and synchronous, so it still runs before paint. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts -- runs before
            paint on purpose; deferring it would flash the wrong theme */}
        <script src="/theme-init.js" />
        {/* Explains a page whose scripts never ran (#511). Before the app's
            own scripts for the same reason: it has to be listening first. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts -- see above */}
        <script src="/boot-check.js" />
      </head>
      <body>
        {/* Both messages are in the server's HTML, in the visitor's language,
            because neither can depend on the app running (#511). */}
        <noscript>
          <div className="border-b border-amber-500 bg-amber-50 px-4 py-3 text-center text-sm text-amber-950">
            {translateServer(initialLocale, 'resilience.noScript')}
          </div>
        </noscript>
        <div
          id="boot-fallback"
          role="alert"
          hidden
          suppressHydrationWarning
          className="border-b border-amber-500 bg-amber-50 px-4 py-3 text-center text-sm text-amber-950"
        >
          {translateServer(initialLocale, 'resilience.bootFailed')}{' '}
          {/* An empty href is this page: a reload that needs no script. */}
          {/* eslint-disable-next-line jsx-a11y/anchor-is-valid -- see above;
              a button would need the script that did not load */}
          <a href="" className="font-semibold underline underline-offset-2">
            {translateServer(initialLocale, 'resilience.reload')}
          </a>
        </div>
        <BootMarker />
        {config.plausibleDomain ? (
          <Analytics domain={config.plausibleDomain} />
        ) : null}
        <ErrorReporter />
        <PendingTransactionGuard />
        <WalletProvider>
          {/* Application-wide SWR defaults, relaxed in low-bandwidth mode
              (#75). The setting is read once here so every page below sees
              the same behaviour. */}
          <SwrProvider>
            {/* Language for translated text (#5); starts from the locale the
                server resolved and remembers the visitor's choice. */}
            <LocaleProvider initialLocale={initialLocale}>
            <SkipToContent />
            <div className="print:hidden">
              <TestnetNotice />
            </div>
            <SiteHeader />
            <CommandPalette />

            <main
              id="main-content"
              tabIndex={-1}
              className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 print:max-w-none print:px-0 print:py-0"
            >
              {/* Toasts live here so transaction results from any page appear
                  wherever the user is looking (#80). */}
              <ToastProvider>
                <ServiceWorkerRegistration />
                <PwaInstallPrompt />
                {/* Back/Forward returns to the reader's place in a list
                    (#498); a reload or relaunch returns to the last screen,
                    never replaying a transaction (#499). */}
                <ScrollRestorer />
                <SessionRestore />
                <WhatsNew />
                {children}
              </ToastProvider>
            </main>

            <footer className="mx-auto max-w-6xl border-t border-[var(--color-line)] px-4 py-8 text-xs text-[var(--color-ink-soft)] sm:px-6 print:hidden">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-xl">
                  {isTestnet
                    ? 'Testnet deployment. No real funds, and no patient health information is stored on chain — vouchers reference a service category and an opaque beneficiary reference only.'
                    : 'No patient health information is stored on chain — vouchers reference a service category and an opaque beneficiary reference only.'}
                  <BuildVersion />
                </p>
                {/* Per-browser preferences, kept together so they wrap as
                    one group rather than squeezing the footer links. */}
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {/* Language choice for translated text (#5). */}
                  <LanguageSwitcher />
                  {/* Optional local-currency estimate beside USDC amounts
                      (#132); off by default. */}
                  <LocalCurrencySelect />
                  {/* List and table spacing (#502), remembered per browser. */}
                  <DensityToggle />
                  {/* Explicit analytics opt-out (#143); hidden when analytics
                      is not configured at build time. */}
                  <AnalyticsToggle />
                </div>
                <nav aria-label="Footer navigation" className="flex flex-wrap gap-4 font-medium text-[var(--color-ink)]">
                  <Link href="/notifications" className="hover:text-[var(--color-brand)]">
                    Notifications
                  </Link>
                  <Link href="/how-it-works" className="hover:text-[var(--color-brand)]">
                    How it works
                  </Link>
                  <Link href="/stats" className="hover:text-[var(--color-brand)]">
                    Stats
                  </Link>
                  <Link href="/attesters" className="hover:text-[var(--color-brand)]">
                    Attesters
                  </Link>
                  <Link href="/privacy" className="hover:text-[var(--color-brand)]">
                    Privacy
                  </Link>
                  <Link href="/settings" className="hover:text-[var(--color-brand)]">
                    Settings
                  </Link>
                  <Link href="/faq" className="hover:text-[var(--color-brand)]">
                    FAQ
                  </Link>
                  <Link href="/status" className="hover:text-[var(--color-brand)]">
                    Status
                  </Link>
                  <Link href="/help" className="hover:text-[var(--color-brand)]">
                    Help
                  </Link>
                  <Link
                    href="/inbox"
                    className="hover:text-[var(--color-brand)]"
                  >
                    Inbox
                  </Link>
                  {/* Support bundle in one click (#500). */}
                  <Link href="/diagnostics" className="hover:text-[var(--color-brand)]">
                    Diagnostics
                  </Link>
                  <a
                    href="https://godgift-care.github.io/sci-healthcare-contracts/"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--color-brand)]"
                  >
                    Docs
                  </a>
                </nav>
              </div>
            </footer>
            </LocaleProvider>
          </SwrProvider>
        </WalletProvider>
      </body>
    </html>
  );
}
