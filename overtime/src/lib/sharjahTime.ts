export const SHARJAH_TIMEZONE = 'Asia/Dubai';
export const SHARJAH_OFFSET_MINUTES = 240; // UTC+4, no DST
export const SHARJAH_OFFSET_MS = SHARJAH_OFFSET_MINUTES * 60 * 1000;

const MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export interface SharjahParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dayOfWeek: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  minutesFromMidnight: number;
}

export function toSharjahParts(utcMs: number): SharjahParts {
  const shifted = new Date(utcMs + SHARJAH_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const dayOfWeek = shifted.getUTCDay();

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dayOfWeek,
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
    timeStr: `${pad2(hour)}:${pad2(minute)}`,
    minutesFromMidnight: hour * 60 + minute,
  };
}

export function sharjahDateTimeToUtcMs(
  dateStr: string,
  timeStr: string,
): number {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr);
  if (!dateMatch || !timeMatch) {
    throw new Error('Invalid Sharjah date or time format.');
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]) - 1;
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  return Date.UTC(year, month, day, hour, minute, 0, 0) - SHARJAH_OFFSET_MS;
}

export function truncateToMinuteUtc(utcMs: number): number {
  return Math.floor(utcMs / 60000) * 60000;
}

export function getSharjahTodayDate(nowMs: number = Date.now()): string {
  return toSharjahParts(nowMs).dateStr;
}

export function getSharjahCurrentMonth(nowMs: number = Date.now()): string {
  const parts = toSharjahParts(nowMs);
  return `${parts.year}-${pad2(parts.month)}`;
}

export function getSharjahDayOfWeek(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return 0;
  return new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  ).getUTCDay();
}

export function addDaysSharjah(dateStr: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const next = new Date(
    Date.UTC(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]) + deltaDays,
    ),
  );
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

export function formatSharjahTime(utcMs: number): string {
  const parts = toSharjahParts(utcMs);
  const period = parts.hour >= 12 ? 'PM' : 'AM';
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  return `${pad2(hour12)}:${pad2(parts.minute)} ${period}`;
}

export function formatSharjahTime24(utcMs: number): string {
  return toSharjahParts(utcMs).timeStr;
}

export function formatSharjahDate(input: number | string): string {
  const dateStr =
    typeof input === 'number' ? toSharjahParts(input).dateStr : input;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const label = MONTH_ABBR[monthIndex];
  if (!label) return dateStr;
  return `${label} ${day}, ${year}`;
}

export function formatSharjahDateTime(utcMs: number): string {
  return `${formatSharjahDate(utcMs)}, ${formatSharjahTime(utcMs)}`;
}

export function formatDurationExact(totalMinutes: number): string {
  const safeMinutes = Math.max(0, Math.floor(totalMinutes));
  const hours = Math.floor(safeMinutes / 60);
  const minutes = safeMinutes % 60;
  const hourLabel = hours === 1 ? 'hour' : 'hours';
  const minuteLabel = minutes === 1 ? 'minute' : 'minutes';
  return `${hours} ${hourLabel} ${minutes} ${minuteLabel}`;
}
