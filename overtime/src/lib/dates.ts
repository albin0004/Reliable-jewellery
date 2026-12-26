import type { DateFilter } from '../types/overtime';
import {
  formatSharjahDate,
  getSharjahCurrentMonth,
  getSharjahDayOfWeek,
  getSharjahTodayDate,
} from './sharjahTime';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function getTodayLocalDate(nowMs: number = Date.now()): string {
  return getSharjahTodayDate(nowMs);
}

export function getCurrentLocalMonth(nowMs: number = Date.now()): string {
  return getSharjahCurrentMonth(nowMs);
}

export function getDateRangeFromFilter(filter: DateFilter): {
  startDate: string;
  endDate: string;
} {
  if (filter.mode === 'month') {
    const match = /^(\d{4})-(\d{2})$/.exec(filter.month);
    if (!match) {
      const today = getSharjahTodayDate();
      return { startDate: today, endDate: today };
    }
    const year = Number(match[1]);
    const monthNum = Number(match[2]);
    const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    return {
      startDate: `${match[1]}-${match[2]}-01`,
      endDate: `${match[1]}-${match[2]}-${pad2(lastDay)}`,
    };
  }

  if (filter.startDate && filter.endDate && filter.startDate > filter.endDate) {
    return { startDate: filter.endDate, endDate: filter.startDate };
  }

  return {
    startDate: filter.startDate,
    endDate: filter.endDate,
  };
}

export function shiftMonth(month: string, delta: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return getSharjahCurrentMonth();
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const shifted = new Date(Date.UTC(year, monthIndex + delta, 1));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}`;
}

export function formatDisplayDate(isoDate: string): string {
  return formatSharjahDate(isoDate);
}

export function getMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const names = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return `${names[monthIndex] ?? match[2]} ${year}`;
}

/**
 * Returns a Sunday-first 7-column calendar grid for the given YYYY-MM month.
 */
export function getMonthCalendarCells(month: string): Array<string | null> {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return [];
  const year = Number(match[1]);
  const monthNum = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const firstDateStr = `${match[1]}-${match[2]}-01`;
  const leadingEmpty = getSharjahDayOfWeek(firstDateStr);

  const cells: Array<string | null> = Array.from(
    { length: leadingEmpty },
    () => null,
  );

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${match[1]}-${match[2]}-${pad2(day)}`);
  }

  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  return cells;
}
