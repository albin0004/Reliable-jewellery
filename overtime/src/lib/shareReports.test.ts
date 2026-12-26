import { describe, expect, it } from 'vitest';
import {
  buildDetailedPdfBodyRows,
  buildDetailedPdfFilename,
  buildSummaryImageFilename,
  formatFilterPeriodLabel,
  generateDetailedPdfFile,
  sanitizeFilenamePart,
} from './shareReports';
import { sharjahDateTimeToUtcMs } from './sharjahTime';
import type { Employee, EvaluatedAttendanceLog } from '../types/overtime';

describe('shareReports helpers', () => {
  it('sanitizes invalid filename characters', () => {
    expect(sanitizeFilenamePart('  John / Doe : * ?  ')).toBe('John Doe');
    expect(sanitizeFilenamePart('   ')).toBe('Employee');
  });

  it('builds detailed PDF filename with employee name and month overtime', () => {
    const filename = buildDetailedPdfFilename('Rahul Kumar', {
      mode: 'month',
      month: '2026-12',
    });
    expect(filename).toBe('Rahul Kumar December 2026 Overtime.pdf');
  });

  it('builds detailed PDF filename for custom date range', () => {
    const filename = buildDetailedPdfFilename('Aisha Ali', {
      mode: 'range',
      startDate: '2026-12-01',
      endDate: '2026-12-15',
    });
    expect(filename).toBe('Aisha Ali 2026-12-01 to 2026-12-15 Overtime.pdf');
  });

  it('builds summary image filename', () => {
    expect(
      buildSummaryImageFilename({ mode: 'month', month: '2026-12' }),
    ).toBe('Overtime Summary December 2026.png');
  });

  it('formats filter period labels', () => {
    expect(
      formatFilterPeriodLabel({ mode: 'month', month: '2026-12' }),
    ).toBe('December 2026');
    expect(
      formatFilterPeriodLabel({
        mode: 'range',
        startDate: '2026-12-01',
        endDate: '2026-12-18',
      }),
    ).toBe('Dec 1, 2026 – Dec 18, 2026');
  });

  it('generates a valid PDF File object with employee name and month', () => {
    const employee: Employee = {
      id: 'emp-1',
      name: 'Rahul Kumar',
      role: 'employee',
      active: true,
      regularHourlyRate: 25,
      overtimeMultiplier: 1,
      createdAt: 1700000000000,
    };

    const file = generateDetailedPdfFile({
      employee,
      rows: [],
      totals: {
        completed: 0,
        overtimeMinutes: 0,
        overtimePay: 0,
      },
      filter: { mode: 'month', month: '2026-12' },
    });

    expect(file.name).toBe('Rahul Kumar December 2026 Overtime.pdf');
    expect(file.type).toBe('application/pdf');
    expect(file.size).toBeGreaterThan(500);
  });

  it('keeps multiple same-day shifts as standalone rows without Day Total merging', () => {
    const employee: Employee = {
      id: 'emp-1',
      name: 'Rahul Kumar',
      role: 'employee',
      active: true,
      regularHourlyRate: 20,
      overtimeMultiplier: 1,
      createdAt: 1700000000000,
    };

    const nightShift: EvaluatedAttendanceLog = {
      id: 'shift-night',
      employee_id: 'emp-1',
      date: '2026-12-15',
      punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '20:00'),
      punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '21:45'),
      status: 'completed',
      edited_by_admin: false,
      audit_trail: [],
      createdAt: 2,
      updatedAt: 2,
      effectiveStatus: 'completed',
      dayType: 'working',
      totalMinutes: 105,
      regularMinutes: 0,
      overtimeMinutes: 105,
      regularPay: 0,
      overtimePay: 35,
      totalPay: 35,
    };

    const morningShift: EvaluatedAttendanceLog = {
      id: 'shift-morning',
      employee_id: 'emp-1',
      date: '2026-12-15',
      punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '06:30'),
      punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:00'),
      status: 'completed',
      edited_by_admin: false,
      audit_trail: [],
      createdAt: 1,
      updatedAt: 1,
      effectiveStatus: 'completed',
      dayType: 'working',
      totalMinutes: 90,
      regularMinutes: 0,
      overtimeMinutes: 90,
      regularPay: 0,
      overtimePay: 30,
      totalPay: 30,
    };

    const bodyRows = buildDetailedPdfBodyRows([nightShift, morningShift]);
    expect(bodyRows).toHaveLength(2);

    const flattenedText = bodyRows
      .flat()
      .map((cell) => (typeof cell === 'string' ? cell : cell.content))
      .join(' | ');
    expect(flattenedText).not.toContain('Day Total');
    expect(flattenedText).not.toContain('shifts');
    expect(flattenedText).not.toContain('Shift 1');
    expect(flattenedText).not.toContain('Shift 2');
    expect(flattenedText).not.toContain('3 hours 15 minutes');

    expect(bodyRows[0]).toEqual([
      'Dec 15, 2026',
      'Working',
      '08:00 PM',
      '09:45 PM',
      '1 hour 45 minutes',
      '35.00',
    ]);
    expect(bodyRows[1]).toEqual([
      'Dec 15, 2026',
      'Working',
      '06:30 AM',
      '08:00 AM',
      '1 hour 30 minutes',
      '30.00',
    ]);

    const file = generateDetailedPdfFile({
      employee,
      rows: [nightShift, morningShift],
      totals: {
        completed: 2,
        overtimeMinutes: 195,
        overtimePay: 65,
      },
      filter: { mode: 'month', month: '2026-12' },
    });
    expect(file.type).toBe('application/pdf');
    expect(file.size).toBeGreaterThan(500);
  });
});
