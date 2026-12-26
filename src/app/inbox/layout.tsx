import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Needs attention — SCI Healthcare',
  robots: { index: false },
};

/**
 * Metadata only. `page.tsx` is a client component, and a segment's metadata
 * must be exported from a server file in that segment — so it lives here,
 * passing straight through to the page. The inbox is per wallet, so it is
 * kept out of search results like /my.
 */
export default function InboxLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
