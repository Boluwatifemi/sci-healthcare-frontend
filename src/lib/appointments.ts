import { getStorageItem, STORAGE_KEYS } from './storage';

export type AppointmentStatus =
  'scheduled' | 'checked-in' | 'completed' | 'cancelled';

export type Appointment = {
  id: string;
  providerAddress: string;
  providerName: string;
  serviceCode: number;
  serviceLabel: string;
  appointmentAt: string;
  createdAt: string;
  checkedInAt?: string;
  status: AppointmentStatus;
};

const STORAGE_KEY = STORAGE_KEYS.APPOINTMENTS;
/** Dispatched on the window when this tab changes a booking. */
export const APPOINTMENTS_CHANGE_EVENT = 'sci-appointments-change';
const STATUSES = new Set<AppointmentStatus>([
  'scheduled',
  'checked-in',
  'completed',
  'cancelled',
]);

type AppointmentStorage = Pick<Storage, 'getItem' | 'setItem'>;

function isAppointment(value: unknown): value is Appointment {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<Appointment>;
  return (
    typeof item.id === 'string' &&
    typeof item.providerAddress === 'string' &&
    typeof item.providerName === 'string' &&
    Number.isInteger(item.serviceCode) &&
    typeof item.serviceLabel === 'string' &&
    typeof item.appointmentAt === 'string' &&
    Number.isFinite(Date.parse(item.appointmentAt)) &&
    typeof item.createdAt === 'string' &&
    Number.isFinite(Date.parse(item.createdAt)) &&
    (item.checkedInAt === undefined ||
      (typeof item.checkedInAt === 'string' &&
        Number.isFinite(Date.parse(item.checkedInAt)))) &&
    typeof item.status === 'string' &&
    STATUSES.has(item.status as AppointmentStatus)
  );
}

export function parseAppointments(raw: string | null): Appointment[] {
  if (raw === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Saved appointment data is not valid JSON.');
  }
  if (!Array.isArray(value) || !value.every(isAppointment)) {
    throw new Error('Saved appointment data has an invalid format.');
  }
  return value;
}

/** The stored text, or null when there is none or storage is blocked. */
export function readStoredAppointments(): string | null {
  return getStorageItem(STORAGE_KEY);
}

function store(next: Appointment[], storage: AppointmentStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(APPOINTMENTS_CHANGE_EVENT));
  }
}

export function loadAppointments(
  storage: AppointmentStorage = window.localStorage,
): Appointment[] {
  return parseAppointments(storage.getItem(STORAGE_KEY));
}

export function saveAppointment(
  appointment: Appointment,
  storage: AppointmentStorage = window.localStorage,
): Appointment[] {
  const current = loadAppointments(storage);
  const slotTaken = current.some(
    (item) =>
      item.status !== 'cancelled' &&
      item.providerAddress === appointment.providerAddress &&
      item.appointmentAt === appointment.appointmentAt,
  );
  if (slotTaken) throw new Error('That prototype time slot is already taken.');
  const next = [...current, appointment];
  store(next, storage);
  return next;
}

export function updateAppointmentStatus(
  id: string,
  status: AppointmentStatus,
  storage: AppointmentStorage = window.localStorage,
): Appointment[] {
  const current = loadAppointments(storage);
  const appointment = current.find((item) => item.id === id);
  if (!appointment)
    throw new Error('Appointment was not found on this browser.');

  const allowed: Record<AppointmentStatus, AppointmentStatus[]> = {
    scheduled: ['checked-in', 'cancelled'],
    'checked-in': ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
  };
  if (!allowed[appointment.status].includes(status)) {
    throw new Error(
      `Cannot change an appointment from ${appointment.status} to ${status}.`,
    );
  }

  const next = current.map((item) =>
    item.id === id
      ? {
          ...item,
          status,
          ...(status === 'checked-in'
            ? { checkedInAt: new Date().toISOString() }
            : {}),
        }
      : item,
  );
  store(next, storage);
  return next;
}
