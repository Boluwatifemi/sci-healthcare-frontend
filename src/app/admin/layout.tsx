import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Admin console — SCI Healthcare',
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-5">
      <nav
        aria-label="Admin tools"
        className="flex flex-wrap gap-2 border-b border-[var(--color-line)] pb-3 text-sm"
      >
        <Link
          href="/admin"
          className="rounded-md px-3 py-2 font-medium hover:bg-[var(--color-canvas)]"
        >
          Admin console
        </Link>
        <Link
          href="/admin/security"
          className="rounded-md px-3 py-2 font-medium hover:bg-[var(--color-canvas)]"
        >
          Security setup preview
        </Link>
        <Link
          href="/admin/bulk-vouchers"
          className="rounded-md px-3 py-2 font-medium hover:bg-[var(--color-canvas)]"
        >
          Bulk vouchers
        </Link>
        <Link
          href="/admin/disputes"
          className="rounded-md px-3 py-2 font-medium hover:bg-[var(--color-canvas)]"
        >
          Dispute management
        </Link>
      </nav>
      {children}
    </div>
  );
}
