import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  KeyRound,
  Link2,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DateFilterBar } from '../components/DateFilterBar';
import { EmployeeAvatar } from '../components/EmployeeAvatar';
import { EmployeeManager } from '../components/EmployeeManager';
import { IndividualReport } from '../components/IndividualReport';
import { ManualOverrideModal } from '../components/ManualOverrideModal';
import { OvertimeCalendar } from '../components/OvertimeCalendar';
import { SummaryReport } from '../components/SummaryReport';
import { ToastBanner, type ToastMessage } from '../components/ToastBanner';
import {
  buildAttendanceSummary,
  evaluateAttendanceLog,
} from '../lib/attendanceEngine';
import { computeEmployeeInitials } from '../lib/avatars';
import { getDateRangeFromFilter } from '../lib/dates';
import { buildEmployeeRecordUrl } from '../lib/routes';
import {
  evictEmployeePhotoCache,
  primeEmployeePhotoCache,
} from '../lib/photoCache';
import {
  DEFAULT_HOURLY_RATE,
  addEmployee,
  adminOverrideAttendanceLog,
  autoCloseEligibleMorningLogs,
  removeEmployee,
  removeEmployeePhoto,
  saveCalendarOverrides,
  setEmployeePhoto,
  subscribeAttendanceLogsByRange,
  subscribeCalendarOverrides,
  subscribeEmployees,
  subscribeOpenAttendanceLogs,
  subscribeSettings,
  updateAdminPin,
  updateEmployee,
  updateSettings,
  verifyAdminPin,
} from '../lib/repository';
import {
  formatSharjahDate,
  formatSharjahTime,
  getSharjahCurrentMonth,
  getSharjahTodayDate,
} from '../lib/sharjahTime';
import type {
  AttendanceLog,
  CroppedPhotoPayload,
  DateFilter,
  DayType,
  Employee,
  EvaluatedAttendanceLog,
} from '../types/overtime';

type AdminTab = 'summary' | 'individual' | 'employees' | 'calendar';

const SESSION_PIN_KEY = 'overtime_admin_pin_session';

export function AdminView() {
  const [adminPin, setAdminPin] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(SESSION_PIN_KEY);
    } catch {
      return null;
    }
  });
  const [pinInput, setPinInput] = useState('');
  const [pinVerifying, setPinVerifying] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [changingPin, setChangingPin] = useState(false);

  const [tab, setTab] = useState<AdminTab>('summary');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [rangeLogs, setRangeLogs] = useState<AttendanceLog[]>([]);
  const [openLogs, setOpenLogs] = useState<AttendanceLog[]>([]);
  const [overrides, setOverrides] = useState<Record<string, DayType>>({});
  const [rateInput, setRateInput] = useState(String(DEFAULT_HOURLY_RATE));

  const [filter, setFilter] = useState<DateFilter>(() => ({
    mode: 'month',
    month: getSharjahCurrentMonth(),
  }));
  const [calendarMonth, setCalendarMonth] = useState(() =>
    getSharjahCurrentMonth(),
  );
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [copied, setCopied] = useState(false);
  const [overrideTarget, setOverrideTarget] = useState<{
    log: EvaluatedAttendanceLog;
    employee: Employee;
  } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [nowUtc, setNowUtc] = useState(() => Date.now());

  const settingsTimer = useRef<number | null>(null);
  const isEditingSettingsRef = useRef(false);

  useEffect(() => {
    const interval = window.setInterval(() => setNowUtc(Date.now()), 30000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function showToast(
    type: 'success' | 'error',
    message: string,
    detail?: string,
  ) {
    setToast({ id: Date.now(), type, message, detail });
  }

  const dateRange = useMemo(() => getDateRangeFromFilter(filter), [filter]);

  useEffect(() => {
    if (filter.mode === 'month') {
      setCalendarMonth(filter.month);
    }
  }, [filter]);

  const liveHourlyRate = useMemo(() => {
    const parsed = Number(rateInput);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }, [rateInput]);

  useEffect(() => {
    if (!adminPin) return;

    const unsubEmployees = subscribeEmployees(setEmployees, (err) =>
      showToast('error', 'Sync Error', err.message),
    );
    const unsubOpen = subscribeOpenAttendanceLogs(setOpenLogs, (err) =>
      showToast('error', 'Sync Error', err.message),
    );
    const unsubCal = subscribeCalendarOverrides(setOverrides, (err) =>
      showToast('error', 'Sync Error', err.message),
    );
    const unsubSettings = subscribeSettings(
      (settings) => {
        if (!isEditingSettingsRef.current) {
          setRateInput(String(settings.hourlyRate));
        }
      },
      (err) => showToast('error', 'Sync Error', err.message),
    );

    return () => {
      unsubEmployees();
      unsubOpen();
      unsubCal();
      unsubSettings();
    };
  }, [adminPin]);

  useEffect(() => {
    if (!adminPin || !dateRange.startDate || !dateRange.endDate) return;
    return subscribeAttendanceLogsByRange(
      dateRange.startDate,
      dateRange.endDate,
      setRangeLogs,
      (err) => showToast('error', 'Sync Error', err.message),
    );
  }, [adminPin, dateRange.startDate, dateRange.endDate]);

  useEffect(() => {
    if (!adminPin) return;
    void autoCloseEligibleMorningLogs(openLogs, overrides, nowUtc);
  }, [adminPin, openLogs, overrides, nowUtc]);

  useEffect(() => {
    return () => {
      if (settingsTimer.current !== null) {
        window.clearTimeout(settingsTimer.current);
      }
    };
  }, []);

  const mergedLogs = useMemo(() => {
    const byId = new Map<string, AttendanceLog>();
    for (const log of rangeLogs) byId.set(log.id, log);
    for (const log of openLogs) {
      if (
        log.date >= dateRange.startDate &&
        log.date <= dateRange.endDate &&
        !byId.has(log.id)
      ) {
        byId.set(log.id, log);
      }
    }
    return Array.from(byId.values());
  }, [rangeLogs, openLogs, dateRange.startDate, dateRange.endDate]);

  const globalMissedLogs = useMemo(() => {
    const empMap = new Map(
      employees.filter((e) => e.active !== false).map((e) => [e.id, e]),
    );
    return openLogs
      .map((log) => ({
        log: evaluateAttendanceLog(
          log,
          empMap.get(log.employee_id),
          overrides,
          liveHourlyRate,
          1,
          nowUtc,
        ),
        employee: empMap.get(log.employee_id),
      }))
      .filter(
        (item): item is { log: EvaluatedAttendanceLog; employee: Employee } =>
          Boolean(item.employee) && item.log.effectiveStatus === 'missed',
      );
  }, [openLogs, employees, overrides, liveHourlyRate, nowUtc]);

  const activeEmployeeInitials = useMemo(
    () =>
      computeEmployeeInitials(employees.filter((emp) => emp.active !== false)),
    [employees],
  );

  const summary = useMemo(
    () =>
      buildAttendanceSummary(
        employees,
        mergedLogs,
        overrides,
        liveHourlyRate,
        1,
        nowUtc,
      ),
    [employees, mergedLogs, overrides, liveHourlyRate, nowUtc],
  );

  async function handlePinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pinInput.trim() || pinVerifying) return;
    setPinVerifying(true);
    setPinError(null);
    try {
      const ok = await verifyAdminPin(pinInput);
      if (!ok) {
        setPinError('Incorrect Admin PIN');
        return;
      }
      const clean = pinInput.trim();
      try {
        window.sessionStorage.setItem(SESSION_PIN_KEY, clean);
      } catch {
        // ignore storage restrictions on file://
      }
      setAdminPin(clean);
      setPinInput('');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setPinVerifying(false);
    }
  }

  function handleLock() {
    try {
      window.sessionStorage.removeItem(SESSION_PIN_KEY);
    } catch {
      // ignore storage restrictions on file://
    }
    setAdminPin(null);
  }

  async function handleChangePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adminPin || changingPin) return;
    setChangingPin(true);
    try {
      await updateAdminPin(adminPin, newPinInput);
      const updated = newPinInput.trim();
      try {
        window.sessionStorage.setItem(SESSION_PIN_KEY, updated);
      } catch {
        // ignore storage restrictions on file://
      }
      setAdminPin(updated);
      setNewPinInput('');
      setShowChangePinModal(false);
      showToast('success', 'Changes Saved', 'Admin PIN updated');
    } catch (err) {
      showToast(
        'error',
        'PIN Update Failed',
        err instanceof Error ? err.message : 'Unable to update PIN',
      );
    } finally {
      setChangingPin(false);
    }
  }

  function commitGlobalRate(nextRate: string) {
    if (!adminPin) return;
    const rate = Number(nextRate);
    if (!Number.isFinite(rate) || rate < 0 || nextRate.trim() === '') {
      return;
    }
    void updateSettings({
      hourlyRate: rate,
      overtimeMultiplier: 1,
      adminPin,
    }).catch((err) =>
      showToast(
        'error',
        'Settings Update Failed',
        err instanceof Error ? err.message : 'Failed to save settings',
      ),
    );
  }

  function scheduleRateSave(nextRate: string) {
    if (settingsTimer.current !== null) {
      window.clearTimeout(settingsTimer.current);
    }
    settingsTimer.current = window.setTimeout(() => {
      commitGlobalRate(nextRate);
    }, 300);
  }

  async function handleCopyEmployeeLink() {
    const url = buildEmployeeRecordUrl();
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  if (!adminPin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-sm space-y-3">
          <a
            href="../index.html"
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
          >
            <span>← Back</span>
          </a>
          <form
            onSubmit={handlePinSubmit}
            className="w-full space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-base font-semibold text-slate-900">
                Admin Access
              </h1>
              <p className="text-xs text-slate-500">Enter Admin PIN</p>
            </div>
          </div>

          <input
            type="password"
            inputMode="numeric"
            autoFocus
            required
            value={pinInput}
            onChange={(e) => {
              setPinInput(e.target.value);
              setPinError(null);
            }}
            placeholder="Admin PIN"
            className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-base tracking-widest text-slate-900 outline-none focus:border-slate-900"
          />

          {pinError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {pinError}
            </div>
          )}

          <button
            type="submit"
            disabled={pinVerifying}
            className="h-11 w-full rounded-xl bg-slate-900 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            {pinVerifying ? 'Verifying...' : 'Unlock Admin Panel'}
          </button>
          </form>
        </div>
      </div>
    );
  }

  const sharjahToday = getSharjahTodayDate(nowUtc);

  return (
    <div className="min-h-screen bg-slate-50">
      <ToastBanner toast={toast} onClose={() => setToast(null)} />

      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <a
              href="../index.html"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition hover:bg-red-700"
              title="Back to Reliable Jewellery Suite"
            >
              <span>← Back</span>
            </a>
            <h1 className="text-base font-semibold tracking-tight text-slate-900">
              Overtime Admin
            </h1>
            <span className="tabular-nums hidden items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 sm:inline-flex">
              <Clock className="h-3.5 w-3.5" />
              {formatSharjahDate(sharjahToday)} · {formatSharjahTime(nowUtc)}{' '}
              (Sharjah)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
              <span>Rate/hr</span>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                aria-label="Default Hourly Rate"
                value={rateInput}
                onFocus={() => {
                  isEditingSettingsRef.current = true;
                }}
                onChange={(e) => {
                  setRateInput(e.target.value);
                  scheduleRateSave(e.target.value);
                }}
                onBlur={() => {
                  isEditingSettingsRef.current = false;
                  commitGlobalRate(rateInput);
                }}
                className="tabular-nums w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-sm font-semibold text-slate-900 outline-none focus:border-slate-900"
              />
            </label>

            <button
              type="button"
              onClick={() => void handleCopyEmployeeLink()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Employee Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              aria-label="Change Admin PIN"
              onClick={() => setShowChangePinModal(true)}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden md:inline">PIN</span>
            </button>

            <button
              type="button"
              aria-label="Lock Admin Panel"
              onClick={handleLock}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-7xl flex-wrap gap-1 px-4">
          {(
            [
              { id: 'summary', label: 'Summary' },
              { id: 'individual', label: 'Individual Employees' },
              { id: 'employees', label: 'Manage Employees' },
              { id: 'calendar', label: 'Overtime Calendar' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`border-b-2 px-3 py-2.5 text-sm font-semibold transition ${
                tab === item.id
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-5">
        {globalMissedLogs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-950">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <span>
                {globalMissedLogs.length} Missed Punch-Out
                {globalMissedLogs.length > 1 ? 's' : ''} (Excluded from pay
                until resolved)
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {globalMissedLogs.map(({ log, employee }) => (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setOverrideTarget({ log, employee })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                >
                  <EmployeeAvatar
                    initials={activeEmployeeInitials.get(employee.id) ?? '?'}
                    seed={employee.id}
                    employeeId={employee.id}
                    hasPhoto={employee.hasPhoto}
                    photoUpdatedAt={employee.photoUpdatedAt}
                    alt={employee.name}
                    size="xs"
                  />
                  <span>
                    {employee.name} ({formatSharjahDate(log.date)}) · Not
                    Recorded
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {(tab === 'summary' || tab === 'individual') && (
          <DateFilterBar filter={filter} onChange={setFilter} />
        )}

        {tab === 'summary' && (
          <SummaryReport
            rows={summary.rows}
            grandTotal={summary.grandTotal}
            filter={filter}
            onSelectEmployee={(empId) => {
              setSelectedEmployeeId(empId);
              setTab('individual');
            }}
            onOpenOverride={(log, employee) =>
              setOverrideTarget({ log, employee })
            }
            onNotify={showToast}
          />
        )}

        {tab === 'individual' && (
          <IndividualReport
            employees={employees}
            logs={mergedLogs}
            overrides={overrides}
            defaultRate={liveHourlyRate}
            defaultMultiplier={1}
            selectedEmployeeId={selectedEmployeeId}
            filter={filter}
            onSelectEmployee={setSelectedEmployeeId}
            onOpenOverride={(log, employee) =>
              setOverrideTarget({ log, employee })
            }
            onNotify={showToast}
          />
        )}

        {tab === 'employees' && (
          <EmployeeManager
            employees={employees}
            defaultRate={liveHourlyRate}
            defaultMultiplier={1}
            onAdd={async (input) => {
              const created = await addEmployee({ ...input, adminPin });
              if (input.photo) {
                primeEmployeePhotoCache(
                  created.id,
                  created.photoUpdatedAt,
                  input.photo.blob,
                );
              }
              showToast('success', 'Changes Saved', `Added ${input.name}`);
            }}
            onUpdate={async (input) => {
              const result = await updateEmployee({ ...input, adminPin });
              if (
                input.photoAction?.type === 'replace' &&
                result.photoUpdatedAt !== undefined
              ) {
                primeEmployeePhotoCache(
                  input.id,
                  result.photoUpdatedAt,
                  input.photoAction.photo.blob,
                );
              } else if (input.photoAction?.type === 'remove') {
                evictEmployeePhotoCache(input.id);
              }
              showToast('success', 'Changes Saved', `Updated ${input.name}`);
            }}
            onSetPhoto={async (id: string, photo: CroppedPhotoPayload) => {
              const updatedAt = await setEmployeePhoto({ id, photo, adminPin });
              primeEmployeePhotoCache(id, updatedAt, photo.blob);
              showToast(
                'success',
                'Photo Updated',
                'Employee profile photo saved',
              );
            }}
            onRemovePhoto={async (id: string) => {
              await removeEmployeePhoto({ id, adminPin });
              evictEmployeePhotoCache(id);
              showToast(
                'success',
                'Photo Removed',
                'Employee profile photo removed',
              );
            }}
            onRemove={async (id) => {
              await removeEmployee(id, adminPin);
              evictEmployeePhotoCache(id);
              if (selectedEmployeeId === id) {
                setSelectedEmployeeId('');
              }
              if (overrideTarget?.employee.id === id) {
                setOverrideTarget(null);
              }
              showToast(
                'success',
                'Employee Deleted',
                'Employee and all historical records permanently removed',
              );
            }}
          />
        )}

        {tab === 'calendar' && (
          <div className="mx-auto max-w-xl">
            <OvertimeCalendar
              month={calendarMonth}
              onMonthChange={setCalendarMonth}
              overrides={overrides}
              onSave={async (changes) => {
                await saveCalendarOverrides(changes, adminPin);
                showToast(
                  'success',
                  'Changes Saved',
                  'Calendar updated and records recalculated',
                );
              }}
            />
          </div>
        )}
      </main>

      {overrideTarget && (
        <ManualOverrideModal
          log={overrideTarget.log}
          employee={overrideTarget.employee}
          overrides={overrides}
          defaultRate={liveHourlyRate}
          defaultMultiplier={1}
          onClose={() => setOverrideTarget(null)}
          onSave={async (input) => {
            await adminOverrideAttendanceLog({ ...input, adminPin });
            setOverrideTarget(null);
            showToast(
              'success',
              'Changes Saved',
              'Shift updated and pay recalculated',
            );
          }}
        />
      )}

      {showChangePinModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleChangePin}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Change Admin PIN
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowChangePinModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="password"
              inputMode="numeric"
              minLength={4}
              maxLength={20}
              required
              autoFocus
              value={newPinInput}
              onChange={(e) => setNewPinInput(e.target.value)}
              placeholder="New PIN (4-20 characters)"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowChangePinModal(false)}
                className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={changingPin}
                className="h-9 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {changingPin ? 'Saving...' : 'Save PIN'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
