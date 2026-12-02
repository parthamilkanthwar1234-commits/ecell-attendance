import { AttendanceSession } from '../types';

/**
 * Parse a YYYY-MM-DD date string and 24h ("18:30") or 12h ("06:30 PM") time string
 * into a local Date object without UTC midnight date shifts.
 */
function parseLocalDateTime(dateStr: string, timeStr?: string): Date {
  let year = new Date().getFullYear();
  let month = new Date().getMonth();
  let day = new Date().getDate();

  const dateMatch = (dateStr || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (dateMatch) {
    year = parseInt(dateMatch[1], 10);
    month = parseInt(dateMatch[2], 10) - 1;
    day = parseInt(dateMatch[3], 10);
  } else {
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) {
      year = parsed.getFullYear();
      month = parsed.getMonth();
      day = parsed.getDate();
    }
  }

  let hours = 10;
  let minutes = 0;

  if (timeStr && timeStr.trim()) {
    const timeMatch = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i);
    if (timeMatch) {
      hours = parseInt(timeMatch[1], 10);
      minutes = parseInt(timeMatch[2], 10);
      const meridiem = timeMatch[3]?.toUpperCase();
      if (meridiem === 'PM' && hours < 12) hours += 12;
      if (meridiem === 'AM' && hours === 12) hours = 0;
    }
  }

  return new Date(year, month, day, hours, minutes, 0, 0);
}

function toIcsUtcString(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

function getSessionStartEndDates(session: AttendanceSession): { start: Date; end: Date } {
  const start = parseLocalDateTime(session.date, session.start_time || '10:00');
  let end = session.end_time
    ? parseLocalDateTime(session.date, session.end_time)
    : new Date(start.getTime() + 90 * 60 * 1000);

  if (isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
    end = new Date(start.getTime() + 90 * 60 * 1000);
  }

  return { start, end };
}

function escapeIcsText(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function getCleanSessionDescription(session: AttendanceSession): string {
  return session.description && session.description.includes('__ECELL_MOM__:')
    ? session.description.split('__ECELL_MOM__:')[0].trim()
    : (session.description || '').trim();
}

/**
 * Creates Google Calendar direct "Add Event" URL
 */
export function createGoogleCalendarUrl(session: AttendanceSession): string {
  const { start, end } = getSessionStartEndDates(session);
  const startIso = toIcsUtcString(start);
  const endIso = toIcsUtcString(end);

  const cleanDescription = getCleanSessionDescription(session);
  const details = `${cleanDescription ? cleanDescription + '\n\n' : ''}Domain: ${session.domain}\nMeeting Coordinator: ${session.created_by_name || 'E-Cell Team'}\nOrganized by E-Cell RSCOE.`;

  const baseUrl = 'https://calendar.google.com/calendar/render';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[E-Cell RSCOE] ${session.name} (${session.domain})`,
    dates: `${startIso}/${endIso}`,
    details,
    location: session.location || 'JSPM RSCOE Campus, Tathawade',
  });

  return `${baseUrl}?${params.toString()}`;
}

/**
 * Generates an RFC 5545 iCalendar (.ics) file and triggers download
 * Compatible with Apple Calendar, Microsoft Outlook, and Google Calendar
 */
export function downloadIcsFile(session: AttendanceSession): void {
  const { start, end } = getSessionStartEndDates(session);
  const startIso = toIcsUtcString(start);
  const endIso = toIcsUtcString(end);
  const nowIso = toIcsUtcString(new Date());

  const cleanDescription = getCleanSessionDescription(session);
  const descriptionRaw = `${cleanDescription ? cleanDescription + '\n\n' : ''}Domain: ${session.domain}\nCoordinator: ${session.created_by_name || 'E-Cell RSCOE'}`;

  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//E-Cell RSCOE//Attendance System//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:ecell-session-${session.id}@ecell-rscoe.org`,
    `DTSTAMP:${nowIso}`,
    `DTSTART:${startIso}`,
    `DTEND:${endIso}`,
    `SUMMARY:${escapeIcsText(`[E-Cell RSCOE] ${session.name}`)}`,
    `DESCRIPTION:${escapeIcsText(descriptionRaw)}`,
    `LOCATION:${escapeIcsText(session.location || 'JSPM RSCOE, Pune')}`,
    'STATUS:CONFIRMED',
    'BEGIN:VALARM',
    'TRIGGER:-PT30M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Reminder: ${session.name} begins in 30 minutes.`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const icsContent = icsLines.join('\r\n');
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const cleanName = session.name.replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_');
  const a = document.createElement('a');
  a.href = url;
  a.download = `E-Cell_Meeting_${cleanName}_${session.date}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
