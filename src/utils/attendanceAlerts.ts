import { Member } from '../types';

export interface LowAttendanceParams {
  member: Member;
  pct: number;
  attended: number;
  total: number;
  threshold: number;
  senderName: string;
  senderRole: string;
}

export function buildLowAttendanceNoticeText(params: LowAttendanceParams): string {
  const { member, pct, attended, total, threshold, senderName, senderRole } = params;
  return `*Official Attendance Notice — E-Cell RSCOE*

Dear ${member.name},

This is an official notice regarding your attendance in *${member.department}*.
Your current attendance stands at *${pct}%* (${attended}/${total} sessions held), which is below the mandatory *${threshold}%* threshold.

As per E-Cell RSCOE regulations, maintaining at least ${threshold}% attendance is required for:
• Active club membership status
• Event leadership & team responsibilities
• Official Certificate & Letter of Recommendation (LOR) eligibility

Please attend upcoming scheduled meetings regularly. If you have genuine academic or medical constraints, please notify your Domain Lead immediately.

Regards,
*${senderName}*
${senderRole} | E-Cell RSCOE`;
}

export function buildMailtoAlertUrl(params: LowAttendanceParams): string | null {
  const { member, pct, attended, total, threshold, senderName, senderRole } = params;
  if (!member.email || !member.email.includes('@')) return null;

  const subject = `[E-Cell RSCOE] Low Attendance Warning (${pct}% — Below ${threshold}% Requirement)`;
  const body = `Dear ${member.name},

This is an official notice regarding your attendance in ${member.department} at E-Cell RSCOE.
Your current attendance stands at ${pct}% (${attended}/${total} sessions held), which is below the mandatory ${threshold}% threshold.

As per E-Cell RSCOE guidelines, maintaining at least ${threshold}% attendance is required for:
- Active club membership status
- Event leadership & team responsibilities
- Official Certificate & Letter of Recommendation (LOR) eligibility

Please ensure regular attendance in upcoming scheduled domain and general meetings. If you have genuine academic or medical reasons, kindly inform your Domain Lead in advance.

Regards,
${senderName}
${senderRole} | E-Cell RSCOE`;

  return `mailto:${encodeURIComponent(member.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildWhatsAppAlertUrl(params: LowAttendanceParams): string | null {
  let cleanPhone = (params.member.phone || '').replace(/[^0-9]/g, '');
  if (cleanPhone.length === 10) {
    cleanPhone = `91${cleanPhone}`;
  }
  if (cleanPhone.length < 10) return null;

  const text = buildLowAttendanceNoticeText(params);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}
