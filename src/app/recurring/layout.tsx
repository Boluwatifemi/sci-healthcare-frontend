import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Recurring funding — SCI Healthcare',
  description:
    'Set up recurring voucher funding with a configurable amount, interval and recipient criteria.',
};

/**
 * Metadata only. `page.tsx` is a client component, and a segment's metadata
 * must be exported from a server file in that segment.
 */
export default function RecurringLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
