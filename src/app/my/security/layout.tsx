import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Activity and sessions — SCI Healthcare',
  description:
    'Review recent wallet activity and manage the session connected in this browser.',
};

export default function SecurityLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
