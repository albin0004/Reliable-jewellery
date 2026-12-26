import { describe, expect, it } from 'vitest';
import { computeEmployeeInitials } from './avatars';
import {
  buildAttendanceSummary,
  calculateShiftMinutes,
  calculateShiftPay,
  deriveEffectiveStatus,
  evaluateAttendanceLog,
  getAutoPunchOutUtc,
  getEffectiveDayType,
} from './attendanceEngine';
import { getDateRangeFromFilter, getMonthCalendarCells, shiftMonth } from './dates';
import {
  formatDurationExact,
  getSharjahTodayDate,
  sharjahDateTimeToUtcMs,
  toSharjahParts,
} from './sharjahTime';
import type { AttendanceLog, DayType, Employee } from '../types/overtime';

describe('Sharjah timezone & exact duration formatting', () => {
  it('converts UTC timestamps strictly to Sharjah time (UTC+4, no DST)', () => {
    // 2026-12-16 21:30 UTC is 2026-12-17 01:30 Sharjah
    const utcMs = Date.UTC(2026, 11, 16, 21, 30, 0);
    const parts = toSharjahParts(utcMs);

    expect(parts.dateStr).toBe('2026-12-17');
    expect(parts.timeStr).toBe('01:30');
    expect(getSharjahTodayDate(utcMs)).toBe('2026-12-17');

    // Round-trip Sharjah -> UTC -> Sharjah
    const roundTrip = sharjahDateTimeToUtcMs('2026-12-15', '07:30');
    expect(toSharjahParts(roundTrip).dateStr).toBe('2026-12-15');
    expect(toSharjahParts(roundTrip).timeStr).toBe('07:30');
  });

  it('formats durations as exact "X hours Y minutes" with singular/plural handling', () => {
    expect(formatDurationExact(0)).toBe('0 hours 0 minutes');
    expect(formatDurationExact(1)).toBe('0 hours 1 minute');
    expect(formatDurationExact(45)).toBe('0 hours 45 minutes');
    expect(formatDurationExact(60)).toBe('1 hour 0 minutes');
    expect(formatDurationExact(70)).toBe('1 hour 10 minutes');
    expect(formatDurationExact(100)).toBe('1 hour 40 minutes');
    expect(formatDurationExact(480)).toBe('8 hours 0 minutes');
  });
});

describe('Overtime & Regular Working Hours calculation engine', () => {
  it('calculates Tuesday 07:30 AM to 09:10 PM as 12h 0m Regular and 1h 40m Overtime', () => {
    // 2026-12-15 is a Tuesday
    const punchIn = sharjahDateTimeToUtcMs('2026-12-15', '07:30');
    const punchOut = sharjahDateTimeToUtcMs('2026-12-15', '21:10');

    const result = calculateShiftMinutes(punchIn, punchOut, {});
    expect(result.dayType).toBe('working');
    expect(result.regularMinutes).toBe(12 * 60);
    expect(result.overtimeMinutes).toBe(100);
    expect(result.totalMinutes).toBe(13 * 60 + 40);
    expect(formatDurationExact(result.regularMinutes)).toBe('12 hours 0 minutes');
    expect(formatDurationExact(result.overtimeMinutes)).toBe(
      '1 hour 40 minutes',
    );
  });

  it('handles exact 08:00-20:00 boundaries (07:59 to 20:01 -> 12h 0m regular, 0h 2m overtime)', () => {
    const punchIn = sharjahDateTimeToUtcMs('2026-12-16', '07:59'); // Wednesday
    const punchOut = sharjahDateTimeToUtcMs('2026-12-16', '20:01');

    const result = calculateShiftMinutes(punchIn, punchOut, {});
    expect(result.regularMinutes).toBe(720);
    expect(result.overtimeMinutes).toBe(2);
    expect(formatDurationExact(result.overtimeMinutes)).toBe(
      '0 hours 2 minutes',
    );
  });

  it('treats Sundays as Overtime Days by default (100% overtime, 0h 0m regular)', () => {
    // 2026-12-13 is a Sunday
    const punchIn = sharjahDateTimeToUtcMs('2026-12-13', '09:00');
    const punchOut = sharjahDateTimeToUtcMs('2026-12-13', '17:15');

    const result = calculateShiftMinutes(punchIn, punchOut, {});
    expect(result.dayType).toBe('overtime');
    expect(result.regularMinutes).toBe(0);
    expect(result.overtimeMinutes).toBe(8 * 60 + 15);
    expect(formatDurationExact(result.regularMinutes)).toBe('0 hours 0 minutes');
    expect(formatDurationExact(result.overtimeMinutes)).toBe(
      '8 hours 15 minutes',
    );
  });

  it('respects Admin calendar overrides (weekday holiday & Sunday converted to working)', () => {
    const overrides: Record<string, DayType> = {
      '2026-12-15': 'overtime', // Tuesday toggled to holiday/overtime
      '2026-12-13': 'working', // Sunday toggled to working day
    };

    expect(getEffectiveDayType('2026-12-15', overrides)).toBe('overtime');
    expect(getEffectiveDayType('2026-12-13', overrides)).toBe('working');

    const tuesdayHoliday = calculateShiftMinutes(
      sharjahDateTimeToUtcMs('2026-12-15', '09:00'),
      sharjahDateTimeToUtcMs('2026-12-15', '17:00'),
      overrides,
    );
    expect(tuesdayHoliday.regularMinutes).toBe(0);
    expect(tuesdayHoliday.overtimeMinutes).toBe(480);

    const sundayWorking = calculateShiftMinutes(
      sharjahDateTimeToUtcMs('2026-12-13', '09:00'),
      sharjahDateTimeToUtcMs('2026-12-13', '17:00'),
      overrides,
    );
    expect(sundayWorking.regularMinutes).toBe(480);
    expect(sundayWorking.overtimeMinutes).toBe(0);
  });

  it('splits overnight shifts spanning a working Saturday into an overtime Sunday', () => {
    // 2026-12-12 Saturday 19:00 -> 2026-12-13 Sunday 02:00
    const punchIn = sharjahDateTimeToUtcMs('2026-12-12', '19:00');
    const punchOut = sharjahDateTimeToUtcMs('2026-12-13', '02:00');

    const result = calculateShiftMinutes(punchIn, punchOut, {});
    // Saturday 19:00-20:00 = 60m regular; 20:00-24:00 = 240m OT; Sunday 00:00-02:00 = 120m OT
    expect(result.regularMinutes).toBe(60);
    expect(result.overtimeMinutes).toBe(360);
    expect(result.totalMinutes).toBe(420);
  });

  it('pro-rates regular and overtime pay to the exact minute without rounding hours', () => {
    // 70 mins regular at 10/hr = 11.67; 45 mins OT at 10/hr * 1.5 = 11.25; total = 22.92
    const pay = calculateShiftPay(70, 45, 10, 1.5);
    expect(pay.regularPay).toBe(11.67);
    expect(pay.overtimePay).toBe(11.25);
    expect(pay.totalPay).toBe(22.92);
  });
});

describe('Missed punch-out detection & summary aggregation', () => {
  const employees: Employee[] = [
    {
      id: 'e1',
      name: 'Alex Morgan',
      role: 'employee',
      active: true,
      regularHourlyRate: 10,
      overtimeMultiplier: 1.5,
      createdAt: 1,
    },
    {
      id: 'e2',
      name: 'Amber Lee',
      role: 'employee',
      active: true,
      regularHourlyRate: 12,
      overtimeMultiplier: 2,
      createdAt: 2,
    },
  ];

  it('detects unclosed shifts from prior Sharjah dates as missed and excludes them from pay', () => {
    const nowUtc = sharjahDateTimeToUtcMs('2026-12-16', '10:00');
    const logs: AttendanceLog[] = [
      {
        id: 'l1',
        employee_id: 'e1',
        date: '2026-12-15',
        punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:00'),
        punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '17:00'),
        status: 'completed',
        edited_by_admin: false,
        audit_trail: [],
        createdAt: 1,
        updatedAt: 2,
      },
      {
        id: 'l2',
        employee_id: 'e2',
        date: '2026-12-15',
        punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:30'),
        punch_out_utc: null,
        status: 'active',
        edited_by_admin: false,
        audit_trail: [],
        createdAt: 3,
        updatedAt: 3,
      },
    ];

    expect(deriveEffectiveStatus(logs[1], nowUtc)).toBe('missed');

    const summary = buildAttendanceSummary(employees, logs, {}, 10, 1.5, nowUtc);
    const e1Row = summary.rows.find((r) => r.employee.id === 'e1')!;
    const e2Row = summary.rows.find((r) => r.employee.id === 'e2')!;

    expect(e1Row.hasMissedPunch).toBe(false);
    expect(e1Row.totalMinutes).toBe(540);
    expect(e1Row.totalPay).toBe(90);

    expect(e2Row.hasMissedPunch).toBe(true);
    expect(e2Row.missedLogs).toHaveLength(1);
    expect(e2Row.completedCount).toBe(0);
    expect(e2Row.totalPay).toBe(0);
  });

  it('excludes inactive employees and orphaned logs from summary rows and grand totals', () => {
    const nowUtc = sharjahDateTimeToUtcMs('2026-12-16', '10:00');
    const mixedEmployees: Employee[] = [
      employees[0],
      {
        ...employees[1],
        active: false,
      },
    ];
    const logs: AttendanceLog[] = [
      {
        id: 'l-active',
        employee_id: 'e1',
        date: '2026-12-15',
        punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:00'),
        punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '21:00'),
        status: 'completed',
        edited_by_admin: false,
        audit_trail: [],
        createdAt: 1,
        updatedAt: 2,
      },
      {
        id: 'l-inactive',
        employee_id: 'e2',
        date: '2026-12-15',
        punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:00'),
        punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '22:00'),
        status: 'completed',
        edited_by_admin: false,
        audit_trail: [],
        createdAt: 3,
        updatedAt: 4,
      },
      {
        id: 'l-orphaned',
        employee_id: 'deleted-emp-id',
        date: '2026-12-15',
        punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:00'),
        punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '22:00'),
        status: 'completed',
        edited_by_admin: false,
        audit_trail: [],
        createdAt: 5,
        updatedAt: 6,
      },
    ];

    const summary = buildAttendanceSummary(
      mixedEmployees,
      logs,
      {},
      10,
      1.5,
      nowUtc,
    );

    expect(summary.rows).toHaveLength(1);
    expect(summary.rows[0].employee.id).toBe('e1');
    expect(summary.grandTotal.completedCount).toBe(1);
    expect(summary.grandTotal.overtimeMinutes).toBe(60);
    expect(summary.grandTotal.totalMinutes).toBe(13 * 60);
    expect(summary.grandTotal.totalPay).toBe(130);
  });

  it('computes employee initials and calendar grid cells accurately', () => {
    const initials = computeEmployeeInitials(employees);
    expect(initials.get('e1')).toBe('AM');
    expect(initials.get('e2')).toBe('AL');

    expect(getDateRangeFromFilter({ mode: 'month', month: '2024-02' })).toEqual(
      { startDate: '2024-02-01', endDate: '2024-02-29' },
    );
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');

    const dec2026Cells = getMonthCalendarCells('2026-12');
    // Dec 1, 2026 is Tuesday -> 2 leading nulls (Sun, Mon)
    expect(dec2026Cells[0]).toBeNull();
    expect(dec2026Cells[1]).toBeNull();
    expect(dec2026Cells[2]).toBe('2026-12-01');
  });

  it('auto punches out pre-8AM working-day shifts at 08:00 AM without admin override', () => {
    // 2026-12-15 is a Tuesday (working day)
    const morningLog: AttendanceLog = {
      id: 'm1',
      employee_id: 'e1',
      date: '2026-12-15',
      punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '07:00'),
      punch_out_utc: null,
      status: 'active',
      edited_by_admin: false,
      audit_trail: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const eightAmUtc = sharjahDateTimeToUtcMs('2026-12-15', '08:00');

    // Before 08:00 AM -> still active
    const before8Am = sharjahDateTimeToUtcMs('2026-12-15', '07:59');
    expect(getAutoPunchOutUtc(morningLog, {}, before8Am)).toBeNull();
    expect(deriveEffectiveStatus(morningLog, before8Am, {})).toBe('active');

    // At/after 08:00 AM -> automatically completed at 08:00 AM (60 min OT, 0 regular, not admin-edited)
    const at9Am = sharjahDateTimeToUtcMs('2026-12-15', '09:00');
    expect(getAutoPunchOutUtc(morningLog, {}, at9Am)).toBe(eightAmUtc);
    expect(deriveEffectiveStatus(morningLog, at9Am, {})).toBe('completed');

    const evaluated = evaluateAttendanceLog(
      morningLog,
      employees[0],
      {},
      10,
      1,
      at9Am,
    );
    expect(evaluated.effectiveStatus).toBe('completed');
    expect(evaluated.punch_out_utc).toBe(eightAmUtc);
    expect(evaluated.overtimeMinutes).toBe(60);
    expect(evaluated.regularMinutes).toBe(0);
    expect(evaluated.edited_by_admin).toBe(false);

    // Next day still evaluates as completed at 08:00 AM, not missed
    const nextDay = sharjahDateTimeToUtcMs('2026-12-16', '10:00');
    expect(deriveEffectiveStatus(morningLog, nextDay, {})).toBe('completed');

    // Does NOT auto punch-out on an Overtime Day (Sunday or calendar override)
    expect(
      getAutoPunchOutUtc(morningLog, { '2026-12-15': 'overtime' }, at9Am),
    ).toBeNull();
    expect(
      deriveEffectiveStatus(morningLog, at9Am, { '2026-12-15': 'overtime' }),
    ).toBe('active');

    // Does NOT auto punch-out if punched in at/after 08:00 AM
    const after8AmLog: AttendanceLog = {
      ...morningLog,
      id: 'm2',
      punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:00'),
    };
    expect(getAutoPunchOutUtc(after8AmLog, {}, at9Am)).toBeNull();
    expect(deriveEffectiveStatus(after8AmLog, at9Am, {})).toBe('active');
  });

  it('evaluates multiple shifts on the same calendar day independently', () => {
    const nowUtc = sharjahDateTimeToUtcMs('2026-12-16', '10:00');
    const morningShift: AttendanceLog = {
      id: 'same-day-morning',
      employee_id: 'e1',
      date: '2026-12-15',
      punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '06:30'),
      punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '08:00'),
      status: 'completed',
      edited_by_admin: false,
      audit_trail: [],
      createdAt: 1,
      updatedAt: 2,
    };
    const nightShift: AttendanceLog = {
      id: 'same-day-night',
      employee_id: 'e1',
      date: '2026-12-15',
      punch_in_utc: sharjahDateTimeToUtcMs('2026-12-15', '20:00'),
      punch_out_utc: sharjahDateTimeToUtcMs('2026-12-15', '21:45'),
      status: 'completed',
      edited_by_admin: false,
      audit_trail: [],
      createdAt: 3,
      updatedAt: 4,
    };

    const evalMorning = evaluateAttendanceLog(
      morningShift,
      employees[0],
      {},
      10,
      1,
      nowUtc,
    );
    const evalNight = evaluateAttendanceLog(
      nightShift,
      employees[0],
      {},
      10,
      1,
      nowUtc,
    );

    expect(evalMorning.overtimeMinutes).toBe(90);
    expect(formatDurationExact(evalMorning.overtimeMinutes)).toBe(
      '1 hour 30 minutes',
    );
    expect(evalNight.overtimeMinutes).toBe(105);
    expect(formatDurationExact(evalNight.overtimeMinutes)).toBe(
      '1 hour 45 minutes',
    );

    const summary = buildAttendanceSummary(
      [employees[0]],
      [morningShift, nightShift],
      {},
      10,
      1,
      nowUtc,
    );
    expect(summary.rows[0].completedCount).toBe(2);
  });
});
