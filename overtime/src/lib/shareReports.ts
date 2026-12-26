import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatAmount } from './calculations';
import { getDateRangeFromFilter, getMonthLabel } from './dates';
import {
  formatDurationExact,
  formatSharjahDate,
  formatSharjahTime,
} from './sharjahTime';
import type {
  DateFilter,
  Employee,
  EmployeeAttendanceSummary,
  EvaluatedAttendanceLog,
} from '../types/overtime';

export interface SummaryGrandTotal {
  completedCount: number;
  regularMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  regularPay: number;
  overtimePay: number;
  totalPay: number;
}

export type DetailedPdfTableCell =
  | string
  | { content: string; styles?: Record<string, unknown> };

export function buildDetailedPdfBodyRows(
  rows: EvaluatedAttendanceLog[],
): DetailedPdfTableCell[][] {
  if (rows.length === 0) {
    return [
      [
        {
          content: 'No shifts recorded for this period',
          styles: { halign: 'center', textColor: [100, 116, 139] },
        },
        '',
        '',
        '',
        '',
        '',
      ],
    ];
  }

  return rows.map((row) => {
    const dateLabel = row.edited_by_admin
      ? `${formatSharjahDate(row.date)} (Edited)`
      : formatSharjahDate(row.date);
    const dayLabel = row.dayType === 'overtime' ? 'Overtime' : 'Working';
    const punchIn = formatSharjahTime(row.punch_in_utc);
    const punchOut =
      row.effectiveStatus === 'completed' && row.punch_out_utc !== null
        ? formatSharjahTime(row.punch_out_utc)
        : row.effectiveStatus === 'active'
          ? 'Active'
          : 'Not Recorded';
    const totalHours =
      row.effectiveStatus === 'completed'
        ? formatDurationExact(row.overtimeMinutes)
        : '—';
    const otPay =
      row.effectiveStatus === 'completed'
        ? formatAmount(row.overtimePay)
        : 'Excluded';

    return [dateLabel, dayLabel, punchIn, punchOut, totalHours, otPay];
  });
}

export function sanitizeFilenamePart(value: string): string {
  const cleaned = value
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Employee';
}

export function formatFilterPeriodLabel(filter: DateFilter): string {
  if (filter.mode === 'month') {
    return getMonthLabel(filter.month);
  }
  const { startDate, endDate } = getDateRangeFromFilter(filter);
  if (!startDate && !endDate) return 'Selected Period';
  if (startDate === endDate) return formatSharjahDate(startDate);
  return `${formatSharjahDate(startDate)} – ${formatSharjahDate(endDate)}`;
}

export function buildSummaryImageFilename(filter: DateFilter): string {
  if (filter.mode === 'month') {
    return `Overtime Summary ${sanitizeFilenamePart(getMonthLabel(filter.month))}.png`;
  }
  const { startDate, endDate } = getDateRangeFromFilter(filter);
  return `Overtime Summary ${sanitizeFilenamePart(`${startDate} to ${endDate}`)}.png`;
}

export function buildDetailedPdfFilename(
  employeeName: string,
  filter: DateFilter,
): string {
  const cleanName = sanitizeFilenamePart(employeeName);
  if (filter.mode === 'month') {
    const monthLabel = sanitizeFilenamePart(getMonthLabel(filter.month));
    return `${cleanName} ${monthLabel} Overtime.pdf`;
  }
  const { startDate, endDate } = getDateRangeFromFilter(filter);
  const rangeLabel = sanitizeFilenamePart(`${startDate} to ${endDate}`);
  return `${cleanName} ${rangeLabel} Overtime.pdf`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function shareFileOrDownload(
  file: File,
  shareTitle: string,
  shareText: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav && typeof nav.share === 'function') {
    const canShareFiles =
      typeof nav.canShare !== 'function' || nav.canShare({ files: [file] });
    if (canShareFiles) {
      try {
        await nav.share({
          files: [file],
          title: shareTitle,
          text: shareText,
        });
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall back to direct file download if Web Share rejects
      }
    }
  }

  downloadBlob(file, file.name);
  return 'downloaded';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = text.slice(0, mid) + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return text.slice(0, lo) + ellipsis;
}

export async function generateSummaryImageFile(params: {
  rows: EmployeeAttendanceSummary[];
  grandTotal: SummaryGrandTotal;
  filter: DateFilter;
  generatedAtMs?: number;
}): Promise<File> {
  const { rows, grandTotal, filter, generatedAtMs = Date.now() } = params;

  const scale = 2;
  const width = 1040;
  const padX = 36;
  const contentWidth = width - padX * 2; // 968
  const accentHeight = 6;
  const headerHeight = 96;
  const kpiTop = accentHeight + headerHeight + 20;
  const kpiHeight = 74;
  const tableTop = kpiTop + kpiHeight + 24;
  const tableHeaderHeight = 44;
  const rowHeight = 52;
  const grandTotalHeight = 54;
  const bottomPad = 32;

  const bodyRowsCount = Math.max(rows.length, 1);
  const height =
    tableTop +
    tableHeaderHeight +
    bodyRowsCount * rowHeight +
    grandTotalHeight +
    bottomPad;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available');
  }

  ctx.scale(scale, scale);

  const fontStack =
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  // Clean White Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Top Accent Bar
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, accentHeight);

  // Clean Executive Header
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 26px ${fontStack}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('Overtime Summary', padX, accentHeight + 44);

  const periodLabel = formatFilterPeriodLabel(filter);
  ctx.fillStyle = '#475569';
  ctx.font = `500 15px ${fontStack}`;
  ctx.fillText(periodLabel, padX, accentHeight + 70);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 13px ${fontStack}`;
  ctx.fillText(
    `Date: ${formatSharjahDate(generatedAtMs)}`,
    width - padX,
    accentHeight + 44,
  );
  ctx.fillStyle = '#94a3b8';
  ctx.font = `400 12px ${fontStack}`;
  ctx.fillText(
    `${rows.length} ${rows.length === 1 ? 'Employee' : 'Employees'}`,
    width - padX,
    accentHeight + 68,
  );

  // Header Divider
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(padX, accentHeight + headerHeight - 4, contentWidth, 1);

  // 4 Clean KPI Cards (Total Hours only, no duplicate Overtime Hours)
  const kpiCards = [
    {
      label: 'EMPLOYEES',
      value: String(rows.length),
      highlight: false,
    },
    {
      label: 'TOTAL SHIFTS',
      value: String(grandTotal.completedCount),
      highlight: false,
    },
    {
      label: 'TOTAL HOURS',
      value: formatDurationExact(grandTotal.totalMinutes),
      highlight: false,
    },
    {
      label: 'TOTAL OT PAY',
      value: formatAmount(grandTotal.overtimePay),
      highlight: true,
    },
  ];

  const kpiGap = 14;
  const kpiWidth =
    (contentWidth - kpiGap * (kpiCards.length - 1)) / kpiCards.length;

  kpiCards.forEach((card, index) => {
    const x = padX + index * (kpiWidth + kpiGap);
    drawRoundedRect(ctx, x, kpiTop, kpiWidth, kpiHeight, 8);
    ctx.fillStyle = card.highlight ? '#ecfdf5' : '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = card.highlight ? '#a7f3d0' : '#e2e8f0';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = card.highlight ? '#047857' : '#64748b';
    ctx.font = `700 11px ${fontStack}`;
    ctx.fillText(card.label, x + 16, kpiTop + 26);

    ctx.fillStyle = card.highlight ? '#065f46' : '#0f172a';
    ctx.font = `700 18px ${fontStack}`;
    ctx.fillText(
      fitText(ctx, card.value, kpiWidth - 32),
      x + 16,
      kpiTop + 54,
    );
  });

  // Table Container
  const tableHeight =
    tableHeaderHeight + bodyRowsCount * rowHeight + grandTotalHeight;
  drawRoundedRect(ctx, padX, tableTop, contentWidth, tableHeight, 10);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, padX, tableTop, contentWidth, tableHeight, 10);
  ctx.clip();

  // Table Header
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(padX, tableTop, contentWidth, tableHeaderHeight);

  const colIndexX = padX + 20;
  const colNameX = padX + 58;
  const colShiftsRightX = padX + 505;
  const colTotalHoursX = padX + 555;
  const colPayRightX = padX + contentWidth - 22;

  ctx.fillStyle = '#475569';
  ctx.font = `700 11.5px ${fontStack}`;
  ctx.textBaseline = 'middle';

  const headerMidY = tableTop + tableHeaderHeight / 2;
  ctx.textAlign = 'left';
  ctx.fillText('#', colIndexX, headerMidY);
  ctx.fillText('EMPLOYEE', colNameX, headerMidY);
  ctx.textAlign = 'right';
  ctx.fillText('SHIFTS', colShiftsRightX, headerMidY);
  ctx.textAlign = 'left';
  ctx.fillText('TOTAL HOURS', colTotalHoursX, headerMidY);
  ctx.textAlign = 'right';
  ctx.fillText('OT PAY', colPayRightX, headerMidY);

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(padX, tableTop + tableHeaderHeight - 1, contentWidth, 1);

  // Body Rows
  if (rows.length === 0) {
    const emptyY = tableTop + tableHeaderHeight + rowHeight / 2;
    ctx.fillStyle = '#64748b';
    ctx.font = `500 15px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.fillText('No employee records for this period', width / 2, emptyY);
  } else {
    rows.forEach((row, idx) => {
      const rowY = tableTop + tableHeaderHeight + idx * rowHeight;
      const midY = rowY + rowHeight / 2;

      ctx.fillStyle = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      ctx.fillRect(padX, rowY, contentWidth, rowHeight);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = `600 14px ${fontStack}`;
      ctx.fillText(String(idx + 1), colIndexX, midY);

      const statusNotes: string[] = [];
      if (row.activeLog) statusNotes.push('Active');
      if (row.hasMissedPunch) statusNotes.push('Missed Punch');
      const statusSuffix =
        statusNotes.length > 0 ? ` (${statusNotes.join(', ')})` : '';

      ctx.fillStyle = '#0f172a';
      ctx.font = `600 15px ${fontStack}`;
      const displayName = fitText(ctx, row.employee.name + statusSuffix, 380);
      ctx.fillText(displayName, colNameX, midY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = `500 15px ${fontStack}`;
      ctx.fillText(String(row.completedCount), colShiftsRightX, midY);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `500 14.5px ${fontStack}`;
      ctx.fillText(formatDurationExact(row.totalMinutes), colTotalHoursX, midY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 15px ${fontStack}`;
      ctx.fillText(formatAmount(row.overtimePay), colPayRightX, midY);

      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(padX, rowY + rowHeight - 1, contentWidth, 1);
    });
  }

  // Grand Total Row
  const totalRowY = tableTop + tableHeaderHeight + bodyRowsCount * rowHeight;
  const totalMidY = totalRowY + grandTotalHeight / 2;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(padX, totalRowY, contentWidth, grandTotalHeight);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(padX, totalRowY, contentWidth, 1.5);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 15px ${fontStack}`;
  ctx.textAlign = 'left';
  ctx.fillText('Grand Total', colNameX, totalMidY);

  ctx.textAlign = 'right';
  ctx.fillText(String(grandTotal.completedCount), colShiftsRightX, totalMidY);

  ctx.textAlign = 'left';
  ctx.fillText(
    formatDurationExact(grandTotal.totalMinutes),
    colTotalHoursX,
    totalMidY,
  );

  ctx.textAlign = 'right';
  ctx.font = `700 16px ${fontStack}`;
  ctx.fillText(formatAmount(grandTotal.overtimePay), colPayRightX, totalMidY);

  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Failed to encode summary image'));
      },
      'image/png',
      1.0,
    );
  });

  const filename = buildSummaryImageFilename(filter);
  return new File([blob], filename, { type: 'image/png' });
}

export function generateDetailedPdfFile(params: {
  employee: Employee;
  rows: EvaluatedAttendanceLog[];
  totals: {
    completed: number;
    overtimeMinutes: number;
    overtimePay: number;
  };
  filter: DateFilter;
  generatedAtMs?: number;
}): File {
  const {
    employee,
    rows,
    totals,
    filter,
    generatedAtMs = Date.now(),
  } = params;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 40;
  const contentWidth = pageWidth - marginX * 2;
  const periodLabel = formatFilterPeriodLabel(filter);

  // Top Accent Line
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 4, 'F');

  // Clean Standard Document Header
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(employee.name, marginX, 38);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(`Overtime Statement · ${periodLabel}`, marginX, 55);

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Rate: ${employee.regularHourlyRate}/hr`, pageWidth - marginX, 38, {
    align: 'right',
  });

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Date: ${formatSharjahDate(generatedAtMs)}`,
    pageWidth - marginX,
    55,
    { align: 'right' },
  );

  // Header Divider
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.75);
  doc.line(marginX, 68, pageWidth - marginX, 68);

  // 3 Clean Summary KPI Boxes (Completed Shifts, Total Hours, Total OT Pay)
  const kpiY = 82;
  const kpiH = 46;
  const kpiGap = 12;
  const kpiCards = [
    {
      label: 'COMPLETED SHIFTS',
      value: String(totals.completed),
      highlight: false,
    },
    {
      label: 'TOTAL HOURS',
      value: formatDurationExact(totals.overtimeMinutes),
      highlight: false,
    },
    {
      label: 'TOTAL OT PAY',
      value: formatAmount(totals.overtimePay),
      highlight: true,
    },
  ];
  const cardW =
    (contentWidth - kpiGap * (kpiCards.length - 1)) / kpiCards.length;

  kpiCards.forEach((card, idx) => {
    const x = marginX + idx * (cardW + kpiGap);
    if (card.highlight) {
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(167, 243, 208);
    } else {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
    }
    doc.roundedRect(x, kpiY, cardW, kpiH, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(
      card.highlight ? 4 : 100,
      card.highlight ? 120 : 116,
      card.highlight ? 87 : 139,
    );
    doc.text(card.label, x + 12, kpiY + 17);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(
      card.highlight ? 6 : 15,
      card.highlight ? 95 : 23,
      card.highlight ? 70 : 42,
    );
    doc.text(card.value, x + 12, kpiY + 35, { maxWidth: cardW - 24 });
  });

  // Build table rows (each shift/overtime entry as a standalone row)
  const bodyRows = buildDetailedPdfBodyRows(rows);

  autoTable(doc, {
    startY: kpiY + kpiH + 16,
    margin: { left: marginX, right: marginX, bottom: 38 },
    head: [['Date', 'Day Type', 'Punch In', 'Punch Out', 'Total Hours', 'OT Pay']],
    body: bodyRows,
    foot: [
      [
        `Completed Shifts: ${totals.completed}`,
        '',
        '',
        'Total',
        formatDurationExact(totals.overtimeMinutes),
        formatAmount(totals.overtimePay),
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [51, 65, 85],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: {
      fillColor: [252, 252, 253],
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 9,
    },
    columnStyles: {
      0: { cellWidth: 118 },
      1: { cellWidth: 58 },
      2: { cellWidth: 70 },
      3: { cellWidth: 74 },
      4: { cellWidth: 118 },
      5: { halign: 'right', cellWidth: 'auto' },
    },
  });

  // Add clean page numbers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 18,
      { align: 'right' },
    );
  }

  const pdfBlob = doc.output('blob');
  const filename = buildDetailedPdfFilename(employee.name, filter);
  return new File([pdfBlob], filename, { type: 'application/pdf' });
}
