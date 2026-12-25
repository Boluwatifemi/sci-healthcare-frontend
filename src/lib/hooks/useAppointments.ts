'use client';

import { useMemo, useSyncExternalStore } from 'react';

import {
  APPOINTMENTS_CHANGE_EVENT,
  parseAppointments,
  readStoredAppointments,
  type Appointment,
} from '../appointments';

function subscribe(onChange: () => void): () => void {
  window.addEventListener(APPOINTMENTS_CHANGE_EVENT, onChange);
  // Another tab booked, cancelled or checked someone in.
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(APPOINTMENTS_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** The bookings saved in this browser, and why they could not be read. */
export function useAppointments(): {
  appointments: Appointment[];
  error: string;
} {
  const stored = useSyncExternalStore(
    subscribe,
    readStoredAppointments,
    () => null,
  );
  return useMemo(() => {
    try {
      return { appointments: parseAppointments(stored), error: '' };
    } catch (cause) {
      return {
        appointments: [],
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
  }, [stored]);
}
