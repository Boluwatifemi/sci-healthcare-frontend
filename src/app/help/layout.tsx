import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Help and troubleshooting — SCI Healthcare',
  description:
    'Fixes for common wallet and transaction problems: no wallet, not enough XLM, a missing USDC trustline, a declined signature, or the API being unavailable.',
};

/**
 * Metadata only. `page.tsx` is a client component, and a segment's metadata
 * must be exported from a server file in that segment — so it lives here,
 * passing straight through to the page.
 */
export default function HelpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
