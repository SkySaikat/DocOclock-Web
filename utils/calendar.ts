import { Appointment } from '../types';

/**
 * Chamber times are Bangladesh wall-clock times. Interpreting them in the
 * phone's timezone put calendar events hours off for anyone travelling or
 * with a mis-set device (PR 1 audit, smaller items). Asia/Dhaka is UTC+06:00
 * year-round (no DST), so anchor explicitly. appointment.time may be a
 * single "HH:MM" estimate or a legacy "HH:MM - HH:MM" session range; the
 * event starts at the first time.
 */
export function appointmentStart(appointment: Pick<Appointment, 'date' | 'time'>): Date {
  const match = /(\d{1,2}):(\d{2})/.exec(appointment.time || '');
  const hh = match ? match[1].padStart(2, '0') : '00';
  const mm = match ? match[2] : '00';
  return new Date(`${appointment.date}T${hh}:${mm}:00+06:00`);
}

const formatUtc = (date: Date) => date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

export const generateGoogleCalendarLink = (appointment: Appointment): string => {
  const startDate = appointmentStart(appointment);
  const endDate = new Date(startDate.getTime() + 30 * 60000); // Assume 30 min duration

  const urlObj = new URL('https://calendar.google.com/calendar/r/eventedit');
  urlObj.searchParams.append('text', `Medical Appointment with ${appointment.doctorName}`);
  urlObj.searchParams.append('dates', `${formatUtc(startDate)}/${formatUtc(endDate)}`);
  urlObj.searchParams.append('details', `Appointment at ${appointment.hospitalName}\nConsultation Fee: BDT ${appointment.fee}\nSerial: ${appointment.serialNumber}\nDiagnosis/Category: ${appointment.category}`);
  urlObj.searchParams.append('location', `${appointment.hospitalName}, ${appointment.chamberLocation || ''}`);

  return urlObj.toString();
};

export const downloadICS = (appointment: Appointment) => {
  const startDate = appointmentStart(appointment);
  const endDate = new Date(startDate.getTime() + 30 * 60000);

  const icsContent = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DocOclock//Medical Appointment//EN',
    'BEGIN:VEVENT',
    `UID:${appointment.id}@dococlock.com`,
    `DTSTAMP:${formatUtc(new Date())}`,
    `DTSTART:${formatUtc(startDate)}`,
    `DTEND:${formatUtc(endDate)}`,
    `SUMMARY:Appointment: ${appointment.doctorName}`,
    `DESCRIPTION:Medical Consultation at ${appointment.hospitalName}. Serial: ${appointment.serialNumber}`,
    `LOCATION:${appointment.hospitalName}, ${appointment.chamberLocation || ''}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Reminder for your medical appointment',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `appointment_${appointment.id}.ics`);
  document.body.appendChild(link);
  link.click();

  // Cleanup
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
