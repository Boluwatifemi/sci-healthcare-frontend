import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Clinic desk — SCI Healthcare',
};

/**
 * Metadata only. `page.tsx` is a client component, and a segment's metadata
 * must be exported from a server file in that segment — so it lives here,
 * passing straight through to the page.
 */
export default function ClinicDeskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-5">
      <nav
        aria-label="Clinic tools"
        className="flex flex-wrap gap-2 border-b border-[var(--color-line)] pb-3 text-sm"
      >
        <Link
          href="/clinic"
          className="rounded-md px-3 py-2 font-medium hover:bg-[var(--color-canvas)]"
        >
          Clinic desk
        </Link>
        <Link
          href="/clinic/queue"
          className="rounded-md px-3 py-2 font-medium hover:bg-[var(--color-canvas)]"
        >
          Appointment queue
        </Link>
      </nav>
      {children}
    </div>
  );
}
