import type { Appointment } from './appointments';

export type ClinicQueueEntry = {
  appointment: Appointment;
  position: number;
  estimatedWaitMinutes: number;
};

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function buildClinicQueue(
  appointments: Appointment[],
  providerAddress: string,
  now = new Date(),
): ClinicQueueEntry[] {
  const today = localDateKey(now);
  return appointments
    .filter(
      (appointment) =>
        appointment.providerAddress === providerAddress &&
        localDateKey(new Date(appointment.appointmentAt)) === today &&
        (appointment.status === 'scheduled' ||
          appointment.status === 'checked-in'),
    )
    .sort((left, right) => {
      if (left.status !== right.status) {
        return left.status === 'checked-in' ? -1 : 1;
      }
      const leftTime =
        left.status === 'checked-in'
          ? (left.checkedInAt ?? left.appointmentAt)
          : left.appointmentAt;
      const rightTime =
        right.status === 'checked-in'
          ? (right.checkedInAt ?? right.appointmentAt)
          : right.appointmentAt;
      return (
        leftTime.localeCompare(rightTime) || left.id.localeCompare(right.id)
      );
    })
    .map((appointment, index) => ({
      appointment,
      position: index + 1,
      estimatedWaitMinutes: index * 20,
    }));
}
