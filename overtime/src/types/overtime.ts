export type UserRole = 'admin' | 'employee';

export type DayType = 'working' | 'overtime';

export type AttendanceStatus = 'active' | 'completed' | 'missed';

export interface Employee {
  id: string;
  name: string;
  role: UserRole;
  active: boolean;
  regularHourlyRate: number;
  overtimeMultiplier: number;
  createdAt: number;
  hasPhoto?: boolean;
  photoUpdatedAt?: number;
}

export type SupportedPhotoMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface CroppedPhotoPayload {
  blob: Blob;
  mimeType: SupportedPhotoMimeType;
  width: number;
  height: number;
}

export interface AdminEditAudit {
  editedAtUtc: number;
  editedBy: string;
  previousPunchInUtc: number;
  previousPunchOutUtc: number | null;
  newPunchInUtc: number;
  newPunchOutUtc: number;
  note?: string;
}

export interface AttendanceLog {
  id: string;
  employee_id: string;
  date: string;
  punch_in_utc: number;
  punch_out_utc: number | null;
  status: AttendanceStatus;
  edited_by_admin: boolean;
  audit_trail: AdminEditAudit[];
  createdAt: number;
  updatedAt: number;
}

export interface CalendarOverride {
  date: string;
  day_type: DayType;
  updatedAt: number;
}

export interface AppSettings {
  hourlyRate: number;
  overtimeMultiplier: number;
  updatedAt: number;
}

export type DateFilter =
  | { mode: 'month'; month: string }
  | { mode: 'range'; startDate: string; endDate: string };

export interface EvaluatedAttendanceLog extends AttendanceLog {
  effectiveStatus: AttendanceStatus;
  dayType: DayType;
  totalMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  regularPay: number;
  overtimePay: number;
  totalPay: number;
}

export interface EmployeeAttendanceSummary {
  employee: Employee;
  hasMissedPunch: boolean;
  missedLogs: EvaluatedAttendanceLog[];
  activeLog: EvaluatedAttendanceLog | null;
  completedCount: number;
  regularMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  regularPay: number;
  overtimePay: number;
  totalPay: number;
}
