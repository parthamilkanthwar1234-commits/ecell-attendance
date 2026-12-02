import jsPDF from 'jspdf';
import { MeetingMinutes, AttendanceSession } from '../types';

async function loadImageAsDataUrl(url: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const format: 'PNG' | 'JPEG' = blob.type.includes('jpeg') || blob.type.includes('jpg') ? 'JPEG' : 'PNG';

    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve({ dataUrl: reader.result, format });
        } else {
          resolve(null);
        }
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function safePdfText(value?: string): string {
  if (!value) return '';
  // Normalize non-ASCII bullets/dashes/symbols cleanly for WinAnsi built-in Helvetica font
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .trim();
}

/**
 * Generates an official vector-crisp E-Cell RSCOE Minutes of Meeting A4 PDF using jsPDF.
 * Avoids html2canvas completely (preventing Tailwind v4 oklch parsing crashes and ensuring selectable text).
 */
export async function exportMoMToPdf(
  mom: MeetingMinutes,
  session: AttendanceSession
): Promise<boolean> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 18;

  // Load brand emblems in parallel
  const [rscoeLogo, ecellLogo] = await Promise.all([
    loadImageAsDataUrl('/rscoe-logo.png'),
    loadImageAsDataUrl('/ecell-logo-banner.png'),
  ]);

  let y = 14;

  const drawWatermark = () => {
    doc.saveGraphicsState();
    doc.setTextColor(235, 238, 244);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(46);
    doc.text('E-CELL RSCOE', pageWidth / 2 + 12, pageHeight / 2 + 20, {
      align: 'center',
      angle: 40,
    });
    doc.restoreGraphicsState();
  };

  const ensureSpace = (neededMm: number): boolean => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      drawWatermark();
      y = 16;
      return true;
    }
    return false;
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(180, 83, 9); // Rich official amber/brown
    doc.text(title, marginX, y);
    y += 1.8;
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.4);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 4;
  };

  // Start Page 1
  drawWatermark();

  // ─── OFFICIAL COLLEGE HEADER BOX ───
  const headerH = 26;
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.5);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(marginX, y, contentWidth, headerH, 2, 2, 'FD');

  if (rscoeLogo) {
    try {
      doc.addImage(rscoeLogo.dataUrl, rscoeLogo.format, marginX + 4, y + 3, 20, 20);
    } catch {
      // ignore invalid image
    }
  }

  if (ecellLogo) {
    try {
      doc.addImage(ecellLogo.dataUrl, ecellLogo.format, pageWidth - marginX - 25, y + 3, 21, 20);
    } catch {
      // ignore invalid image
    }
  }

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text("JSPM'S", pageWidth / 2, y + 6.5, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.text('Rajarshi Shahu College of Engineering', pageWidth / 2, y + 12, { align: 'center' });

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Tathawade, Pune', pageWidth / 2, y + 16.5, { align: 'center' });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.text('(An Autonomous Institute affiliated to SPPU, Pune)', pageWidth / 2, y + 21, {
    align: 'center',
  });

  y += headerH + 7;

  // ─── DOCUMENT TITLE ───
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('E-CELL RSCOE', pageWidth / 2, y, { align: 'center' });
  y += 5.5;

  doc.setTextColor(180, 83, 9);
  doc.setFontSize(10.5);
  doc.text(`MINUTES OF MEETING (v${mom.version || 1})`, pageWidth / 2, y, { align: 'center' });
  y += 8;

  // ─── 1. MEETING DETAILS ───
  drawSectionHeading('1. MEETING DETAILS');
  const detailsRows = [
    [
      { label: 'Domain:', value: safePdfText(mom.domain || session.domain) },
      { label: 'Date:', value: safePdfText(mom.date || session.date) },
    ],
    [
      { label: 'Time:', value: safePdfText(mom.time || `${session.start_time} - ${session.end_time}`) },
      { label: 'Venue:', value: safePdfText(mom.venue || session.location || 'Conference Room') },
    ],
    [
      { label: 'Conducted by:', value: safePdfText(mom.conducted_by || session.created_by_name) },
      { label: 'Prepared by:', value: safePdfText(mom.prepared_by || mom.uploaded_by_name) },
    ],
  ];

  const boxPad = 4;
  const colHalfW = contentWidth / 2;
  const detailLineH = 5.5;
  const detailBoxH = detailsRows.length * detailLineH + boxPad * 1.5;

  ensureSpace(detailBoxH + 4);
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(marginX, y, contentWidth, detailBoxH, 1.5, 1.5, 'FD');

  let dy = y + boxPad + 1.5;
  detailsRows.forEach((pair) => {
    pair.forEach((cell, cIdx) => {
      const xPos = marginX + 4 + cIdx * colHalfW;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(cell.label, xPos, dy);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      const valWrapped = doc.splitTextToSize(cell.value || '-', colHalfW - 30);
      doc.text(valWrapped[0] || '-', xPos + 24, dy);
    });
    dy += detailLineH;
  });
  y += detailBoxH + 6;

  // ─── 2. ATTENDANCE ───
  drawSectionHeading('2. ATTENDANCE');
  const presentNames = mom.attendance_present
    ? mom.attendance_present.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const absentNames = mom.attendance_absent
    ? mom.attendance_absent.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  const presentText = safePdfText(mom.attendance_present || 'No attendance records attached.');
  const absentText = safePdfText(mom.attendance_absent || 'None (100% Attendance)');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const presentLines = doc.splitTextToSize(presentText, contentWidth - 8);
  const absentLines = doc.splitTextToSize(absentText, contentWidth - 8);
  const attLineH = 4.2;
  const attBoxH = 6 + presentLines.length * attLineH + 6 + absentLines.length * attLineH + 5;

  if (attBoxH < bottomLimit - y) {
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(marginX, y, contentWidth, attBoxH, 1.5, 1.5, 'FD');

    let ay = y + 5;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(21, 128, 61);
    doc.text(`Present (${presentNames.length}):`, marginX + 4, ay);
    ay += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    presentLines.forEach((line: string) => {
      doc.text(line, marginX + 4, ay);
      ay += attLineH;
    });

    ay += 1.5;
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX + 4, ay, pageWidth - marginX - 4, ay);
    ay += 4.5;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(185, 28, 28);
    doc.text(`Absent (${absentNames.length}):`, marginX + 4, ay);
    ay += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    absentLines.forEach((line: string) => {
      doc.text(line, marginX + 4, ay);
      ay += attLineH;
    });

    y += attBoxH + 6;
  } else {
    // Long attendance fallback split cleanly across pages
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(21, 128, 61);
    doc.text(`Present (${presentNames.length}):`, marginX, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    presentLines.forEach((line: string) => {
      ensureSpace(5);
      doc.text(line, marginX + 2, y);
      y += attLineH;
    });
    y += 3;
    ensureSpace(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(185, 28, 28);
    doc.text(`Absent (${absentNames.length}):`, marginX, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    absentLines.forEach((line: string) => {
      ensureSpace(5);
      doc.text(line, marginX + 2, y);
      y += attLineH;
    });
    y += 6;
  }

  // Helper to render numbered/bulleted lists with page-break awareness
  const renderListSection = (heading: string, items: string[], fallbackText: string, numbered: boolean) => {
    drawSectionHeading(heading);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);

    if (items.length === 0) {
      const lines = doc.splitTextToSize(safePdfText(fallbackText), contentWidth - 4);
      lines.forEach((l: string) => {
        ensureSpace(5);
        doc.text(l, marginX + 2, y);
        y += 4.3;
      });
      y += 4;
      return;
    }

    items.forEach((raw, idx) => {
      const prefix = numbered ? `${idx + 1}. ` : '* ';
      const text = safePdfText(raw);
      const lines = doc.splitTextToSize(`${prefix}${text}`, contentWidth - 6);
      ensureSpace(lines.length * 4.3 + 2);
      lines.forEach((l: string, lIdx: number) => {
        doc.text(l, marginX + (lIdx === 0 ? 2 : 6), y);
        y += 4.3;
      });
      y += 1.2;
    });
    y += 4;
  };

  // ─── 3. AGENDA & DISCUSSION ───
  renderListSection(
    '3. AGENDA & DISCUSSION',
    (mom.agenda_discussion || []).filter(Boolean),
    mom.summary || 'Discussion items not recorded.',
    true
  );

  // ─── 4. KEY DECISIONS ───
  renderListSection(
    '4. KEY DECISIONS',
    (mom.key_decisions || []).filter(Boolean),
    'No specific key decisions recorded.',
    false
  );

  // ─── 5. ACTION ITEMS TABLE ───
  drawSectionHeading('5. ACTION ITEMS');
  const colWidths = [10, 82, 40, 26, 24]; // Sum = 182mm (= contentWidth)
  const headers = ['#', 'Task', 'Assigned To', 'Deadline', 'Status'];

  const drawActionTableHeader = () => {
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.rect(marginX, y, contentWidth, 7.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);

    let cx = marginX;
    headers.forEach((h, i) => {
      if (i > 0) doc.line(cx, y, cx, y + 7.5);
      const align = i === 0 || i === 4 ? 'center' : 'left';
      const tx = align === 'center' ? cx + colWidths[i] / 2 : cx + 2.5;
      doc.text(h, tx, y + 5, { align });
      cx += colWidths[i];
    });
    y += 7.5;
  };

  const actionItems = mom.action_items || [];
  ensureSpace(16);
  drawActionTableHeader();

  if (actionItems.length === 0) {
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, y, contentWidth, 9, 'S');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No actionable items assigned.', pageWidth / 2, y + 5.8, { align: 'center' });
    y += 14;
  } else {
    actionItems.forEach((item, idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const taskLines = doc.splitTextToSize(safePdfText(item.task || '-'), colWidths[1] - 4);
      const assigneeLines = doc.splitTextToSize(safePdfText(item.assigned_to_name || 'Unassigned'), colWidths[2] - 4);
      const deadlineLines = doc.splitTextToSize(safePdfText(item.due_date || '-'), colWidths[3] - 4);
      const maxLines = Math.max(taskLines.length, assigneeLines.length, deadlineLines.length, 1);
      const rowH = Math.max(7.5, maxLines * 4 + 3.5);

      if (ensureSpace(rowH)) {
        drawActionTableHeader();
      }

      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
      doc.rect(marginX, y, contentWidth, rowH, 'FD');

      let cx = marginX;
      for (let i = 1; i < colWidths.length; i++) {
        cx += colWidths[i - 1];
        doc.line(cx, y, cx, y + rowH);
      }

      // #
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'bold');
      doc.text(String(idx + 1), marginX + colWidths[0] / 2, y + 5, { align: 'center' });

      // Task
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(taskLines, marginX + colWidths[0] + 2, y + 4.8);

      // Assignee
      doc.text(assigneeLines, marginX + colWidths[0] + colWidths[1] + 2, y + 4.8);

      // Deadline
      doc.setTextColor(51, 65, 85);
      doc.text(deadlineLines, marginX + colWidths[0] + colWidths[1] + colWidths[2] + 2, y + 4.8);

      // Status
      const st = safePdfText(item.status || 'Pending').toUpperCase();
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      if (item.status === 'Completed') doc.setTextColor(21, 128, 61);
      else if (item.status === 'In Progress') doc.setTextColor(29, 78, 216);
      else doc.setTextColor(180, 83, 9);

      const statusX = marginX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + colWidths[4] / 2;
      doc.text(st, statusX, y + 5, { align: 'center' });

      y += rowH;
    });
    y += 7;
  }

  // ─── 6. UPDATES / REQUIREMENTS ───
  renderListSection(
    '6. UPDATES / REQUIREMENTS',
    (mom.updates_requirements || []).filter(Boolean),
    mom.notes || 'No specific domain requirements or updates noted.',
    false
  );

  // ─── 7. NEXT MEETING ───
  drawSectionHeading('7. NEXT MEETING');
  const nextDateText = safePdfText(mom.next_meeting_date || 'To be scheduled');
  const nextAgendaText = safePdfText(mom.next_meeting_agenda || 'Review progress on action items & event deliverables');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const nextAgendaLines = doc.splitTextToSize(nextAgendaText, colHalfW - 8);
  const nextBoxH = Math.max(14, nextAgendaLines.length * 4.2 + 9);

  ensureSpace(nextBoxH + 8);
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(marginX, y, contentWidth, nextBoxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Date:', marginX + 4, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(nextDateText, marginX + 4, y + 9.5);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Agenda:', marginX + colHalfW + 2, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(nextAgendaLines, marginX + colHalfW + 2, y + 9.5);

  y += nextBoxH + 12;

  // ─── SIGNATURES / VERIFICATION ───
  ensureSpace(24);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Prepared by:', marginX, y);
  doc.text('Verified by:', pageWidth - marginX - 60, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(
    safePdfText(mom.next_meeting_prepared_by || mom.prepared_by || mom.uploaded_by_name),
    marginX,
    y
  );
  doc.text(
    safePdfText(mom.verified_by || 'Parth Amilkanthwar (Master Admin)'),
    pageWidth - marginX - 60,
    y
  );
  y += 1.5;

  doc.setDrawColor(100, 116, 139);
  doc.line(marginX, y, marginX + 60, y);
  doc.line(pageWidth - marginX - 60, y, pageWidth - marginX, y);
  y += 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Domain Scribe / Lead', marginX, y);
  doc.text('Domain Lead / Master Admin', pageWidth - marginX - 60, y);

  // ─── PAGE FOOTERS ON ALL PAGES ───
  const totalPages = doc.getNumberOfPages();
  const generatedStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `E-Cell RSCOE Attendance & Governance Portal | Exported ${generatedStr}`,
      marginX,
      pageHeight - 8.5
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - marginX, pageHeight - 8.5, { align: 'right' });
  }

  const cleanDomain = (mom.domain || session.domain || 'General')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_');
  const cleanDate = (mom.date || session.date || 'Record').replace(/[^a-zA-Z0-9]/g, '-');
  doc.save(`MoM_E-Cell_${cleanDomain}_${cleanDate}.pdf`);
  return true;
}
