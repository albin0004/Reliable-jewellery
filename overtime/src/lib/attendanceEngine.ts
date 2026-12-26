import type {
  AttendanceLog,
  AttendanceStatus,
  DayType,
  Employee,
  EmployeeAttendanceSummary,
  EvaluatedAttendanceLog,
} from '../types/overtime';
import { round2 } from './calculations';
import {
  SHARJAH_OFFSET_MINUTES,
  getSharjahDayOfWeek,
  getSharjahTodayDate,
  sharjahDateTimeToUtcMs,
  toSharjahParts,
} from './sharjahTime';

export const NORMAL_WINDOW_START_MIN = 8 * 60; // 08:00 Sharjah
export const NORMAL_WINDOW_END_MIN = 20 * 60; // 20:00 Sharjah

export function getDefaultDayType(dateStr: string): DayType {
  // Sunday = 0 -> Overtime / Holiday by default; Mon-Sat -> Working Day
  return getSharjahDayOfWeek(dateStr) === 0 ? 'overtime' : 'working';
}

export function getEffectiveDayType(
  dateStr: string,
  overrides: Record<string, DayType>,
): DayType {
  return overrides[dateStr] ?? getDefaultDayType(dateStr);
}

export function getAutoPunchOutUtc(
  log: Pick<AttendanceLog, 'date' | 'punch_in_utc' | 'punch_out_utc'>,
  overrides: Record<string, DayType>,
  nowUtcMs: number = Date.now(),
): number | null {
  if (log.punch_out_utc !== null) {
    return null;
  }
  if (getEffectiveDayType(log.date, overrides) !== 'working') {
    return null;
  }
  let eightAmUtc: number;
  try {
    eightAmUtc = sharjahDateTimeToUtcMs(log.date, '08:00');
  } catch {
    return null;
  }
  if (log.punch_in_utc >= eightAmUtc || nowUtcMs < eightAmUtc) {
    return null;
  }
  return eightAmUtc;
}

export function deriveEffectiveStatus(
  log: AttendanceLog,
  nowUtcMs: number = Date.now(),
  overrides?: Record<string, DayType>,
): AttendanceStatus {
  if (log.punch_out_utc !== null) {
    return 'completed';
  }
  if (overrides && getAutoPunchOutUtc(log, overrides, nowUtcMs) !== null) {
    return 'completed';
  }
  const sharjahToday = getSharjahTodayDate(nowUtcMs);
  if (log.status === 'missed' || log.date < sharjahToday) {
    return 'missed';
  }
  return 'active';
}

function getSharjahDateFromDayIndex(dayIndex: number): string {
  const ms = dayIndex * 1440 * 60 * 1000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function calculateShiftMinutes(
  punchInUtc: number,
  punchOutUtc: number,
  overrides: Record<string, DayType>,
): {
  totalMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  dayType: DayType;
} {
  const startUtcMin = Math.floor(punchInUtc / 60000);
  const endUtcMin = Math.floor(punchOutUtc / 60000);
  const startDateStr = toSharjahParts(punchInUtc).dateStr;
  const primaryDayType = getEffectiveDayType(startDateStr, overrides);

  if (endUtcMin <= startUtcMin) {
    return {
      totalMinutes: 0,
      regularMinutes: 0,
      overtimeMinutes: 0,
      dayType: primaryDayType,
    };
  }

  const startSharjahMin = startUtcMin + SHARJAH_OFFSET_MINUTES;
  const endSharjahMin = endUtcMin + SHARJAH_OFFSET_MINUTES;

  const firstDayIndex = Math.floor(startSharjahMin / 1440);
  const lastDayIndex = Math.floor((endSharjahMin - 1) / 1440);

  let regularMinutes = 0;
  let overtimeMinutes = 0;

  for (let dayIdx = firstDayIndex; dayIdx <= lastDayIndex; dayIdx += 1) {
    const dayStartMin = dayIdx * 1440;
    const dayEndMin = dayStartMin + 1440;
    const sliceStart = Math.max(startSharjahMin, dayStartMin) - dayStartMin;
    const sliceEnd = Math.min(endSharjahMin, dayEndMin) - dayStartMin;
    const sliceDuration = sliceEnd - sliceStart;
    if (sliceDuration <= 0) continue;

    const sliceDate = getSharjahDateFromDayIndex(dayIdx);
    const dayType = getEffectiveDayType(sliceDate, overrides);

    if (dayType === 'overtime') {
      overtimeMinutes += sliceDuration;
    } else {
      const regOverlapStart = Math.max(sliceStart, NORMAL_WINDOW_START_MIN);
      const regOverlapEnd = Math.min(sliceEnd, NORMAL_WINDOW_END_MIN);
      const dayRegular = Math.max(0, regOverlapEnd - regOverlapStart);
      regularMinutes += dayRegular;
      overtimeMinutes += sliceDuration - dayRegular;
    }
  }

  return {
    totalMinutes: regularMinutes + overtimeMinutes,
    regularMinutes,
    overtimeMinutes,
    dayType: primaryDayType,
  };
}

export function calculateShiftPay(
  regularMinutes: number,
  overtimeMinutes: number,
  regularHourlyRate: number,
  overtimeMultiplier: number,
): {
  regularPay: number;
  overtimePay: number;
  totalPay: number;
} {
  const safeRate =
    Number.isFinite(regularHourlyRate) && regularHourlyRate >= 0
      ? regularHourlyRate
      : 0;
  const safeMultiplier =
    Number.isFinite(overtimeMultiplier) && overtimeMultiplier >= 0
      ? overtimeMultiplier
      : 1;

  const regularPay = round2((regularMinutes / 60) * safeRate);
  const overtimePay = round2(
    (overtimeMinutes / 60) * safeRate * safeMultiplier,
  );
  const totalPay = round2(regularPay + overtimePay);

  return { regularPay, overtimePay, totalPay };
}

export function evaluateAttendanceLog(
  log: AttendanceLog,
  employee: Employee | undefined,
  overrides: Record<string, DayType>,
  defaultRate: number,
  _defaultMultiplier: number,
  nowUtcMs: number = Date.now(),
): EvaluatedAttendanceLog {
  const autoPunchOutUtc = getAutoPunchOutUtc(log, overrides, nowUtcMs);
  const effectivePunchOutUtc = log.punch_out_utc ?? autoPunchOutUtc;
  const effectiveStatus = deriveEffectiveStatus(log, nowUtcMs, overrides);
  const dayType = getEffectiveDayType(log.date, overrides);

  if (effectiveStatus !== 'completed' || effectivePunchOutUtc === null) {
    return {
      ...log,
      effectiveStatus,
      dayType,
      totalMinutes: 0,
      regularMinutes: 0,
      overtimeMinutes: 0,
      regularPay: 0,
      overtimePay: 0,
      totalPay: 0,
    };
  }

  const minutes = calculateShiftMinutes(
    log.punch_in_utc,
    effectivePunchOutUtc,
    overrides,
  );
  const rate = employee?.regularHourlyRate ?? defaultRate;
  const pay = calculateShiftPay(
    minutes.regularMinutes,
    minutes.overtimeMinutes,
    rate,
    1,
  );

  return {
    ...log,
    punch_out_utc: effectivePunchOutUtc,
    status: 'completed',
    effectiveStatus,
    dayType: minutes.dayType,
    totalMinutes: minutes.totalMinutes,
    regularMinutes: minutes.regularMinutes,
    overtimeMinutes: minutes.overtimeMinutes,
    regularPay: pay.regularPay,
    overtimePay: pay.overtimePay,
    totalPay: pay.totalPay,
  };
}

export function buildAttendanceSummary(
  employees: Employee[],
  logs: AttendanceLog[],
  overrides: Record<string, DayType>,
  defaultRate: number,
  defaultMultiplier: number,
  nowUtcMs: number = Date.now(),
): {
  rows: EmployeeAttendanceSummary[];
  grandTotal: {
    completedCount: number;
    regularMinutes: number;
    overtimeMinutes: number;
    totalMinutes: number;
    regularPay: number;
    overtimePay: number;
    totalPay: number;
  };
} {
  const employeeMap = new Map(employees.map((e) => [e.id, e]));
  const logsByEmployee = new Map<string, EvaluatedAttendanceLog[]>();

  for (const log of logs) {
    const emp = employeeMap.get(log.employee_id);
    const evaluated = evaluateAttendanceLog(
      log,
      emp,
      overrides,
      defaultRate,
      defaultMultiplier,
      nowUtcMs,
    );
    const list = logsByEmployee.get(log.employee_id) ?? [];
    list.push(evaluated);
    logsByEmployee.set(log.employee_id, list);
  }

  const includedEmployees = employees
    .filter((emp) => emp.active !== false)
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );

  let grandCompleted = 0;
  let grandRegularMin = 0;
  let grandOvertimeMin = 0;
  let grandTotalMin = 0;
  let grandRegularPay = 0;
  let grandOvertimePay = 0;
  let grandTotalPay = 0;

  const rows: EmployeeAttendanceSummary[] = includedEmployees.map((emp) => {
    const empLogs = logsByEmployee.get(emp.id) ?? [];
    const missedLogs = empLogs
      .filter((l) => l.effectiveStatus === 'missed')
      .sort((a, b) => b.punch_in_utc - a.punch_in_utc);
    const activeLog =
      empLogs.find((l) => l.effectiveStatus === 'active') ?? null;

    let completedCount = 0;
    let regularMinutes = 0;
    let overtimeMinutes = 0;
    let totalMinutes = 0;
    let regularPay = 0;
    let overtimePay = 0;
    let totalPay = 0;

    for (const item of empLogs) {
      if (item.effectiveStatus !== 'completed') continue;
      completedCount += 1;
      regularMinutes += item.regularMinutes;
      overtimeMinutes += item.overtimeMinutes;
      totalMinutes += item.totalMinutes;
      regularPay = round2(regularPay + item.regularPay);
      overtimePay = round2(overtimePay + item.overtimePay);
      totalPay = round2(totalPay + item.totalPay);
    }

    grandCompleted += completedCount;
    grandRegularMin += regularMinutes;
    grandOvertimeMin += overtimeMinutes;
    grandTotalMin += totalMinutes;
    grandRegularPay = round2(grandRegularPay + regularPay);
    grandOvertimePay = round2(grandOvertimePay + overtimePay);
    grandTotalPay = round2(grandTotalPay + totalPay);

    return {
      employee: emp,
      hasMissedPunch: missedLogs.length > 0,
      missedLogs,
      activeLog,
      completedCount,
      regularMinutes,
      overtimeMinutes,
      totalMinutes,
      regularPay,
      overtimePay,
      totalPay,
    };
  });

  return {
    rows,
    grandTotal: {
      completedCount: grandCompleted,
      regularMinutes: grandRegularMin,
      overtimeMinutes: grandOvertimeMin,
      totalMinutes: grandTotalMin,
      regularPay: grandRegularPay,
      overtimePay: grandOvertimePay,
      totalPay: grandTotalPay,
    },
  };
}
