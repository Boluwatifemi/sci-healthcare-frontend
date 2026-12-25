import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Clinic map',
  description:
    'Search registered clinics by location, service, and service availability.',
};

export default function ClinicMapLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
