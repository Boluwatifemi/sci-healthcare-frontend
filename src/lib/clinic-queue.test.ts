import { describe, expect, it } from 'vitest';

import type { Appointment } from './appointments';
import { buildClinicQueue } from './clinic-queue';

const appointment = (
  id: string,
  status: Appointment['status'],
  appointmentAt: string,
  checkedInAt?: string,
): Appointment => ({
  id,
  providerAddress: 'GCLINIC',
  providerName: 'Clinic One',
  serviceCode: 4,
  serviceLabel: 'Consultation',
  appointmentAt,
  createdAt: '2026-12-22T08:00:00.000Z',
  ...(checkedInAt ? { checkedInAt } : {}),
  status,
});

describe('clinic prototype queue', () => {
  it('orders checked-in patients first and assigns estimates in 20-minute steps', () => {
    const queue = buildClinicQueue(
      [
        appointment('later', 'scheduled', '2026-12-22T10:00:00.000Z'),
        appointment(
          'arrived',
          'checked-in',
          '2026-12-22T09:30:00.000Z',
          '2026-12-22T09:15:00.000Z',
        ),
        appointment('first', 'scheduled', '2026-12-22T09:00:00.000Z'),
      ],
      'GCLINIC',
      new Date('2026-12-22T09:20:00.000Z'),
    );

    expect(queue.map((entry) => entry.appointment.id)).toEqual([
      'arrived',
      'first',
      'later',
    ]);
    expect(queue.map((entry) => entry.estimatedWaitMinutes)).toEqual([
      0, 20, 40,
    ]);
  });

  it('excludes other clinics, other dates, and closed appointments', () => {
    const queue = buildClinicQueue(
      [
        appointment('other-clinic', 'scheduled', '2026-12-22T09:00:00.000Z'),
        {
          ...appointment('other-date', 'scheduled', '2026-12-23T09:00:00.000Z'),
          providerAddress: 'GCLINIC',
        },
        appointment('served', 'completed', '2026-12-22T09:30:00.000Z'),
      ].map((item) =>
        item.id === 'other-clinic'
          ? { ...item, providerAddress: 'GOTHER' }
          : item,
      ),
      'GCLINIC',
      new Date('2026-12-22T08:00:00.000Z'),
    );

    expect(queue).toEqual([]);
  });
});
