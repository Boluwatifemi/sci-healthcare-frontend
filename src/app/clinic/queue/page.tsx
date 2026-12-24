'use client';

import { useEffect, useMemo, useState } from 'react';

import { Alert, Button, Card, Empty } from '@/components/ui';
import {
  loadAppointments,
  updateAppointmentStatus,
  type Appointment,
} from '@/lib/appointments';
import { buildClinicQueue } from '@/lib/clinic-queue';
import { useWallet } from '@/lib/wallet';

export default function ClinicQueuePage() {
  const { address, connect } = useWallet();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    try {
      setAppointments(loadAppointments());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const queue = useMemo(
    () => (address ? buildClinicQueue(appointments, address, now) : []),
    [address, appointments, now],
  );

  function advance(appointment: Appointment) {
    setError('');
    const status =
      appointment.status === 'scheduled' ? 'checked-in' : 'completed';
    try {
      setAppointments(updateAppointmentStatus(appointment.id, status));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase text-[var(--color-brand)]">
          Clinic desk
        </p>
        <h1 className="mt-1 text-2xl font-semibold">Appointment queue</h1>
        {address && (
          <p className="mt-2 break-all text-sm text-[var(--color-ink-soft)]">
            Queue for <code>{address}</code>
          </p>
        )}
      </header>

      <Alert kind="info">
        Queue prototype: appointments are visible only in the browser where they
        were booked. The wait estimate assumes 20 minutes per patient and is not
        based on clinic capacity or live check-in data. Do not enter patient or
        health information.
      </Alert>

      {error && <Alert>{error}</Alert>}
      {!address ? (
        <Empty
          title="Connect the clinic wallet"
          description="The queue is filtered to the connected clinic address."
          action={
            <Button onClick={() => void connect()}>Connect wallet</Button>
          }
        />
      ) : queue.length === 0 ? (
        <Empty
          title="No appointments in today’s local queue"
          description="Same-browser prototype bookings for this clinic appear here."
        />
      ) : (
        <section aria-labelledby="queue-heading" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="queue-heading" className="text-lg font-semibold">
              Waiting patients
            </h2>
            <span className="text-sm text-[var(--color-ink-soft)]">
              {queue.length} in prototype queue
            </span>
          </div>
          <ol className="space-y-3">
            {queue.map(({ appointment, position, estimatedWaitMinutes }) => (
              <li key={appointment.id}>
                <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">
                        Queue position {position}
                      </h3>
                      <span className="rounded-full bg-[var(--color-canvas)] px-2.5 py-0.5 text-xs">
                        {appointment.status === 'checked-in'
                          ? 'Checked in'
                          : 'Scheduled'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
                      {appointment.serviceLabel} ·{' '}
                      {new Date(appointment.appointmentAt).toLocaleTimeString(
                        [],
                        { hour: '2-digit', minute: '2-digit' },
                      )}
                    </p>
                    <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
                      Estimated wait: {estimatedWaitMinutes} minutes
                    </p>
                  </div>
                  <Button onClick={() => advance(appointment)}>
                    {appointment.status === 'checked-in'
                      ? 'Mark served'
                      : 'Mark arrived'}
                  </Button>
                </Card>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
