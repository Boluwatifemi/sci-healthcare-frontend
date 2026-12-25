import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Earnings — SCI Healthcare',
};

/** Metadata only; `page.tsx` is a client component. */
export default function ClinicEarningsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
