import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Diagnostics — SCI Healthcare',
  // A support tool, not content: nothing here is worth a search result.
  robots: { index: false, follow: false },
};

/**
 * Metadata only. `page.tsx` is a client component, and a segment's metadata
 * must be exported from a server file in that segment — so it lives here,
 * passing straight through to the page.
 */
export default function DiagnosticsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
