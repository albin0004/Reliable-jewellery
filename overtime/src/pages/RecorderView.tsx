import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, LogIn, LogOut } from 'lucide-react';
import { EmployeeAvatar } from '../components/EmployeeAvatar';
import { ToastBanner, type ToastMessage } from '../components/ToastBanner';
import {
  deriveEffectiveStatus,
  getEffectiveDayType,
} from '../lib/attendanceEngine';
import { computeEmployeeInitials } from '../lib/avatars';
import {
  autoCloseEligibleMorningLogs,
  punchIn,
  punchOut,
  subscribeCalendarOverrides,
  subscribeEmployeeAttendanceLogs,
  subscribeEmployees,
  subscribeOpenAttendanceLogs,
} from '../lib/repository';
import {
  formatDurationExact,
  formatSharjahDate,
  formatSharjahTime,
  getSharjahTodayDate,
} from '../lib/sharjahTime';
import type { AttendanceLog, DayType, Employee } from '../types/overtime';

export function RecorderView() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openLogs, setOpenLogs] = useState<AttendanceLog[]>([]);
  const [employeeLogs, setEmployeeLogs] = useState<AttendanceLog[]>([]);
  const [overrides, setOverrides] = useState<Record<string, DayType>>({});

  const [nowUtc, setNowUtc] = useState(() => Date.now());
  const [busyAction, setBusyAction] = useState<'in' | 'out' | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowUtc(Date.now());
    }, 15000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const unsubEmployees = subscribeEmployees(
      (list) => {
        setEmployees(list.filter((emp) => emp.active !== false));
        setLoading(false);
      },
      (err) => {
        showToast('error', 'Sync Error', err.message);
        setLoading(false);
      },
    );
    const unsubOpen = subscribeOpenAttendanceLogs(setOpenLogs, (err) =>
      showToast('error', 'Sync Error', err.message),
    );
    const unsubCal = subscribeCalendarOverrides(setOverrides);

    return () => {
      unsubEmployees();
      unsubOpen();
      unsubCal();
    };
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setEmployeeLogs([]);
      return;
    }
    return subscribeEmployeeAttendanceLogs(selectedId, setEmployeeLogs, (err) =>
      showToast('error', 'Failed to load logs', err.message),
    );
  }, [selectedId]);

  useEffect(() => {
    void autoCloseEligibleMorningLogs(openLogs, overrides, nowUtc);
  }, [openLogs, overrides, nowUtc]);

  function showToast(
    type: 'success' | 'error',
    message: string,
    detail?: string,
  ) {
    setToast({ id: Date.now(), type, message, detail });
  }

  const initialsMap = useMemo(
    () => computeEmployeeInitials(employees),
    [employees],
  );

  const sharjahToday = getSharjahTodayDate(nowUtc);

  const activeShiftByEmployee = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    for (const log of openLogs) {
      if (deriveEffectiveStatus(log, nowUtc, overrides) === 'active') {
        map.set(log.employee_id, log);
      }
    }
    return map;
  }, [openLogs, nowUtc, overrides]);

  const selectedEmployee = useMemo(
    () => employees.find((emp) => emp.id === selectedId) ?? null,
    [employees, selectedId],
  );

  const selectedActiveLog = useMemo(() => {
    if (!selectedEmployee) return null;
    return (
      employeeLogs.find(
        (log) => deriveEffectiveStatus(log, nowUtc, overrides) === 'active',
      ) ??
      activeShiftByEmployee.get(selectedEmployee.id) ??
      null
    );
  }, [selectedEmployee, employeeLogs, activeShiftByEmployee, nowUtc, overrides]);

  async function handlePunchIn() {
    if (!selectedEmployee || selectedActiveLog || busyAction) return;
    setBusyAction('in');
    try {
      const res = await punchIn(selectedEmployee.id, overrides);
      showToast(
        'success',
        'Punched In',
        `Started at ${formatSharjahTime(res.punchInUtc)} (Sharjah)`,
      );
    } catch (err) {
      showToast(
        'error',
        'Punch In Blocked',
        err instanceof Error ? err.message : 'Unable to punch in',
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePunchOut() {
    if (!selectedEmployee || !selectedActiveLog || busyAction) return;
    setBusyAction('out');
    try {
      const res = await punchOut(selectedActiveLog.id, selectedEmployee.id);
      showToast(
        'success',
        'Punched Out',
        `Recorded at ${formatSharjahTime(res.punchOutUtc)} (Sharjah)`,
      );
    } catch (err) {
      showToast(
        'error',
        'Punch Out Blocked',
        err instanceof Error ? err.message : 'Unable to punch out',
      );
    } finally {
      setBusyAction(null);
    }
  }

  const todayDayType = getEffectiveDayType(sharjahToday, overrides);

  if (selectedEmployee) {
    const initials = initialsMap.get(selectedEmployee.id) ?? '?';
    const activeElapsedMinutes = selectedActiveLog
      ? Math.max(
          0,
          Math.floor((nowUtc - selectedActiveLog.punch_in_utc) / 60000),
        )
      : 0;

    return (
      <div className="min-h-screen bg-slate-50">
        <ToastBanner toast={toast} onClose={() => setToast(null)} />

        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Employees</span>
            </button>

            <div className="flex items-center gap-2.5">
              <span className="hidden items-center gap-1.5 text-xs font-medium text-slate-500 sm:inline-flex">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {formatSharjahDate(sharjahToday)} ·{' '}
                  {formatSharjahTime(nowUtc)} (Sharjah)
                </span>
              </span>
              <EmployeeAvatar
                initials={initials}
                seed={selectedEmployee.id}
                employeeId={selectedEmployee.id}
                hasPhoto={selectedEmployee.hasPhoto}
                photoUpdatedAt={selectedEmployee.photoUpdatedAt}
                alt={selectedEmployee.name}
                size="sm"
              />
              <span className="max-w-[160px] truncate text-sm font-semibold text-slate-900">
                {selectedEmployee.name}
              </span>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-2xl space-y-5 px-4 py-6">
          {selectedActiveLog ? (
            <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-4 shadow-[0_0_24px_-6px_rgba(16,185,129,0.45)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="relative flex h-3.5 w-3.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                    <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-emerald-600" />
                  </span>
                  <div>
                    <div className="text-sm font-bold text-emerald-950">
                      ACTIVE SHIFT — PUNCHED IN
                    </div>
                    <div className="tabular-nums text-xs font-medium text-emerald-800">
                      Started {formatSharjahTime(selectedActiveLog.punch_in_utc)}{' '}
                      ({formatSharjahDate(selectedActiveLog.date)})
                    </div>
                  </div>
                </div>
                <div className="tabular-nums rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
                  {formatDurationExact(activeElapsedMinutes)}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600">
              <span>
                Sharjah Today: {formatSharjahDate(sharjahToday)} ·{' '}
                {formatSharjahTime(nowUtc)}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  todayDayType === 'overtime'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {todayDayType === 'overtime' ? 'Overtime Day' : 'Working Day'}
              </span>
            </div>
          )}

          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={Boolean(selectedActiveLog) || busyAction !== null}
              onClick={() => void handlePunchIn()}
              className="flex items-center justify-center gap-2.5 rounded-2xl bg-emerald-600 px-6 py-4 text-base font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-emerald-200 disabled:text-emerald-700"
            >
              <LogIn className="h-5 w-5" />
              <span>{busyAction === 'in' ? 'Punching In...' : 'Punch In'}</span>
            </button>

            <button
              type="button"
              disabled={!selectedActiveLog || busyAction !== null}
              onClick={() => void handlePunchOut()}
              className="flex items-center justify-center gap-2.5 rounded-2xl bg-rose-600 px-6 py-4 text-base font-bold text-white shadow-sm transition hover:bg-rose-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-rose-200 disabled:text-rose-700"
            >
              <LogOut className="h-5 w-5" />
              <span>
                {busyAction === 'out' ? 'Punching Out...' : 'Punch Out'}
              </span>
            </button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <ToastBanner toast={toast} onClose={() => setToast(null)} />

      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4">
          <h1 className="text-base font-semibold tracking-tight text-slate-900">
            Attendance Punch
          </h1>
          <div className="tabular-nums flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Clock className="h-3.5 w-3.5" />
            <span>
              {formatSharjahDate(sharjahToday)} · {formatSharjahTime(nowUtc)}{' '}
              (Sharjah)
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-3 py-3.5 sm:px-4 sm:py-5">
        {loading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : employees.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-medium text-slate-500">
            No employees
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4">
            {employees.map((emp) => {
              const initials = initialsMap.get(emp.id) ?? '?';
              const activeShift = activeShiftByEmployee.get(emp.id);
              return (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => setSelectedId(emp.id)}
                  className={`relative flex flex-col items-center justify-center gap-2 rounded-2xl border bg-white px-3 py-3 text-center shadow-xs transition hover:shadow-sm active:scale-[0.98] sm:p-4 ${
                    activeShift
                      ? 'border-emerald-400 ring-2 ring-emerald-400/30'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {activeShift && (
                    <span className="absolute top-3 right-3 flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-600" />
                    </span>
                  )}
                  <EmployeeAvatar
                    initials={initials}
                    seed={emp.id}
                    employeeId={emp.id}
                    hasPhoto={emp.hasPhoto}
                    photoUpdatedAt={emp.photoUpdatedAt}
                    alt={emp.name}
                    size="2xl"
                  />
                  <span className="line-clamp-2 text-sm font-semibold text-slate-900">
                    {emp.name}
                  </span>
                  {activeShift && (
                    <span className="tabular-nums rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      In {formatSharjahTime(activeShift.punch_in_utc)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
