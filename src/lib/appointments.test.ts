import { describe, expect, it } from 'vitest';

import {
  loadAppointments,
  parseAppointments,
  saveAppointment,
  updateAppointmentStatus,
  type Appointment,
} from './appointments';

const booking: Appointment = {
  id: 'appointment-1',
  providerAddress: 'GCLINIC',
  providerName: 'Clinic One',
  serviceCode: 4,
  serviceLabel: 'Consultation',
  appointmentAt: '2026-12-23T09:00:00.000Z',
  createdAt: '2026-12-22T09:00:00.000Z',
  status: 'scheduled',
};

function memoryStorage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  };
}

describe('appointment prototype storage', () => {
  it('starts empty and rejects corrupt or incomplete records', () => {
    expect(parseAppointments(null)).toEqual([]);
    expect(() => parseAppointments('{')).toThrow('not valid JSON');
    expect(() => parseAppointments('[{}]')).toThrow('invalid format');
  });

  it('persists bookings and prevents local duplicate slot reservations', () => {
    const storage = memoryStorage();
    expect(saveAppointment(booking, storage)).toEqual([booking]);
    expect(loadAppointments(storage)).toEqual([booking]);
    expect(() =>
      saveAppointment({ ...booking, id: 'appointment-2' }, storage),
    ).toThrow('already taken');
  });

  it('makes a cancelled slot available again', () => {
    const storage = memoryStorage(
      JSON.stringify([{ ...booking, status: 'cancelled' }]),
    );
    expect(
      saveAppointment({ ...booking, id: 'appointment-2' }, storage),
    ).toHaveLength(2);
  });

  it('allows cancellation of a scheduled booking and rejects reopening it', () => {
    const storage = memoryStorage(JSON.stringify([booking]));
    expect(
      updateAppointmentStatus(booking.id, 'cancelled', storage)[0]?.status,
    ).toBe('cancelled');
    expect(() =>
      updateAppointmentStatus(booking.id, 'scheduled', storage),
    ).toThrow('Cannot change');
  });
});
