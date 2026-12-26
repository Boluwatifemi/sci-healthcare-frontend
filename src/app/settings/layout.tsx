import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Settings — SCI Healthcare',
};

/**
 * Metadata only. `page.tsx` is a client component, and a segment's metadata
 * must be exported from a server file in that segment.
 */
export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
