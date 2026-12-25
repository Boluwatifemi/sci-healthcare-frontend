'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';

import { Alert, Button, Card, Empty } from '@/components/ui';
import { useAppointments, useNow, useProviders } from '@/lib/hooks';
import {
  saveAppointment,
  updateAppointmentStatus,
  type Appointment,
} from '@/lib/appointments';

const TIME_SLOTS = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '13:00',
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
];

function localDateInputValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function isPastTime(date: Date): boolean {
  return date.getTime() <= Date.now();
}

/** The clinic a link asked for (`?provider=`), read once the page hydrates. */
function requestedProvider(): string {
  return new URLSearchParams(window.location.search).get('provider') ?? '';
}
const noSubscription = () => () => {};

export default function AppointmentsPage() {
  const {
    providers,
    error: providersError,
    isLoading,
  } = useProviders({
    status: 'Active',
  });
  const { appointments, error: storageError } = useAppointments();
  const now = useNow();
  const linkedProvider = useSyncExternalStore(
    noSubscription,
    requestedProvider,
    () => '',
  );
  const [chosenProvider, setChosenProvider] = useState<string | null>(null);
  const providerAddress = chosenProvider ?? linkedProvider;
  const [serviceCode, setServiceCode] = useState('');
  const [date, setDate] = useState(() => localDateInputValue(new Date()));
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selectedProvider = providers.find(
    (provider) => provider.address === providerAddress,
  );
  const services =
    selectedProvider?.services.filter((service) => service.active !== false) ??
    [];
  const selectedService = services.find(
    (service) => String(service.code) === serviceCode,
  );
  const occupiedSlots = useMemo(
    () =>
      new Set(
        appointments
          .filter(
            (appointment) =>
              appointment.providerAddress === providerAddress &&
              appointment.status !== 'cancelled' &&
              localDateInputValue(new Date(appointment.appointmentAt)) === date,
          )
          .map((appointment) =>
            new Date(appointment.appointmentAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }),
          ),
      ),
    [appointments, date, providerAddress],
  );

  function chooseProvider(address: string) {
    setChosenProvider(address);
    setServiceCode('');
    setTime('');
    setNotice('');
  }

  function book() {
    setError('');
    setNotice('');
    if (!selectedProvider || !selectedService || !date || !time) {
      setError('Choose a clinic, service, date, and available time.');
      return;
    }
    const appointmentAt = new Date(`${date}T${time}:00`);
    if (Number.isNaN(appointmentAt.getTime()) || isPastTime(appointmentAt)) {
      setError('Choose a future appointment time.');
      return;
    }
    const appointment: Appointment = {
      id: crypto.randomUUID(),
      providerAddress: selectedProvider.address,
      providerName: selectedProvider.name,
      serviceCode: selectedService.code,
      serviceLabel: selectedService.label,
      appointmentAt: appointmentAt.toISOString(),
      createdAt: new Date().toISOString(),
      status: 'scheduled',
    };
    try {
      saveAppointment(appointment);
      setNotice(
        `Prototype booking saved for ${selectedProvider.name} at ${time}. It is stored only in this browser.`,
      );
      setTime('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function cancel(appointment: Appointment) {
    setError('');
    setNotice('');
    try {
      updateAppointmentStatus(appointment.id, 'cancelled');
      setNotice('Prototype booking cancelled on this browser.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase text-[var(--color-brand)]">
          Clinic visits
        </p>
        <h1 className="mt-1 text-2xl font-semibold">Book an appointment</h1>
      </header>

      <Alert kind="info">
        Appointment prototype: bookings and slot conflicts are stored only in
        this browser. Clinics cannot see or confirm these bookings, and
        availability is not checked with a server. Do not enter patient or
        health information.
      </Alert>

      {providersError && (
        <Alert>Clinics could not be loaded: {providersError}</Alert>
      )}
      {storageError && <Alert>{storageError}</Alert>}
      {error && <Alert>{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <Card className="space-y-5 p-5">
        <label className="block space-y-1 text-sm font-medium" htmlFor="clinic">
          <span>Clinic</span>
          <select
            id="clinic"
            value={providerAddress}
            onChange={(event) => chooseProvider(event.target.value)}
            className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 font-normal"
          >
            <option value="">
              {isLoading ? 'Loading clinics…' : 'Choose an active clinic'}
            </option>
            {providers.map((provider) => (
              <option key={provider.address} value={provider.address}>
                {provider.name} — {provider.country}
              </option>
            ))}
          </select>
        </label>

        <label
          className="block space-y-1 text-sm font-medium"
          htmlFor="service"
        >
          <span>Service</span>
          <select
            id="service"
            value={serviceCode}
            onChange={(event) => setServiceCode(event.target.value)}
            disabled={!selectedProvider}
            className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 font-normal disabled:opacity-50"
          >
            <option value="">Choose a service</option>
            {services.map((service) => (
              <option key={service.code} value={service.code}>
                {service.label}
              </option>
            ))}
          </select>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1 text-sm font-medium" htmlFor="date">
            <span>Date</span>
            <input
              id="date"
              type="date"
              min={localDateInputValue(new Date())}
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setTime('');
              }}
              className="block min-h-11 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 font-normal"
            />
          </label>
          <p className="self-end pb-3 text-xs text-[var(--color-ink-soft)]">
            Times are prototype slots in your device&apos;s local time.
          </p>
        </div>

        <fieldset>
          <legend className="text-sm font-medium">Available time</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TIME_SLOTS.map((slot) => {
              const isTaken = occupiedSlots.has(slot);
              const isPast = new Date(`${date}T${slot}:00`).getTime() <= now;
              return (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={time === slot}
                  disabled={isTaken || isPast}
                  onClick={() => setTime(slot)}
                  className={`min-h-11 rounded-lg border px-3 text-sm ${
                    time === slot
                      ? 'border-[var(--color-brand)] bg-[var(--color-brand)] text-[var(--color-brand-text)]'
                      : 'border-[var(--color-line)] bg-[var(--color-surface)]'
                  } disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  {slot}
                  {isTaken ? ' — booked here' : isPast ? ' — past' : ''}
                </button>
              );
            })}
          </div>
        </fieldset>

        <Button
          disabled={!selectedProvider || !selectedService || !date || !time}
          onClick={book}
        >
          Save prototype booking
        </Button>
      </Card>

      <section aria-labelledby="bookings-heading" className="space-y-3">
        <h2 id="bookings-heading" className="text-lg font-semibold">
          Bookings on this browser
        </h2>
        {appointments.length === 0 ? (
          <Empty>No prototype bookings saved on this browser yet.</Empty>
        ) : (
          <ul className="divide-y divide-[var(--color-line)] border-y border-[var(--color-line)]">
            {appointments
              .filter((appointment) => appointment.status !== 'cancelled')
              .sort((left, right) =>
                left.appointmentAt.localeCompare(right.appointmentAt),
              )
              .map((appointment) => (
                <li
                  key={appointment.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-medium">{appointment.providerName}</p>
                    <p className="text-sm text-[var(--color-ink-soft)]">
                      {appointment.serviceLabel} ·{' '}
                      {new Date(appointment.appointmentAt).toLocaleString()}
                    </p>
                  </div>
                  {appointment.status === 'scheduled' && (
                    <Button variant="ghost" onClick={() => cancel(appointment)}>
                      Cancel prototype booking
                    </Button>
                  )}
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}
