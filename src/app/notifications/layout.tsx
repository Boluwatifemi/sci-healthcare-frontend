import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Notifications — SCI Healthcare',
  description:
    'Review voucher updates, dispute alerts, and current system status.',
};

export default function NotificationsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
