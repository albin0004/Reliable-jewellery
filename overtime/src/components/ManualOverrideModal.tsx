import { useMemo, useState, type FormEvent } from 'react';
import { History, X } from 'lucide-react';
import { EmployeeAvatar } from './EmployeeAvatar';
import { computeEmployeeInitials } from '../lib/avatars';
import {
  calculateShiftMinutes,
  calculateShiftPay,
} from '../lib/attendanceEngine';
import { formatAmount } from '../lib/calculations';
import {
  addDaysSharjah,
  formatDurationExact,
  formatSharjahDateTime,
  sharjahDateTimeToUtcMs,
  toSharjahParts,
} from '../lib/sharjahTime';
import type {
  AttendanceLog,
  DayType,
  Employee,
} from '../types/overtime';

interface ManualOverrideModalProps {
  log: AttendanceLog;
  employee: Employee;
  overrides: Record<string, DayType>;
  defaultRate: number;
  defaultMultiplier: number;
  onClose: () => void;
  onSave: (input: {
    logId: string;
    punchInUtc: number;
    punchOutUtc: number;
    previousPunchInUtc: number;
    previousPunchOutUtc: number | null;
    existingAuditTrail: AttendanceLog['audit_trail'];
    note?: string;
  }) => Promise<void>;
}

export function ManualOverrideModal({
  log,
  employee,
  overrides,
  defaultRate,
  defaultMultiplier,
  onClose,
  onSave,
}: ManualOverrideModalProps) {
  const initialInParts = toSharjahParts(log.punch_in_utc);
  const initialOutParts = log.punch_out_utc
    ? toSharjahParts(log.punch_out_utc)
    : null;

  const [date, setDate] = useState(initialInParts.dateStr);
  const [inTime, setInTime] = useState(initialInParts.timeStr);
  const [outTime, setOutTime] = useState(initialOutParts?.timeStr ?? '18:00');
  const [nextDayOut, setNextDayOut] = useState(
    Boolean(initialOutParts && initialOutParts.dateStr > initialInParts.dateStr),
  );
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const employeeInitials = useMemo(
    () => computeEmployeeInitials([employee]).get(employee.id) ?? '?',
    [employee],
  );

  const preview = useMemo(() => {
    try {
      const punchInUtc = sharjahDateTimeToUtcMs(date, inTime);
      const outDate = nextDayOut ? addDaysSharjah(date, 1) : date;
      const punchOutUtc = sharjahDateTimeToUtcMs(outDate, outTime);
      if (punchOutUtc <= punchInUtc) {
        return { error: 'Punch Out must be after Punch In.' as string };
      }
      const mins = calculateShiftMinutes(punchInUtc, punchOutUtc, overrides);
      const rate = employee.regularHourlyRate ?? defaultRate;
      const pay = calculateShiftPay(
        mins.regularMinutes,
        mins.overtimeMinutes,
        rate,
        1,
      );
      return { punchInUtc, punchOutUtc, mins, pay, error: null };
    } catch {
      return { error: 'Enter valid Sharjah date and times.' as string };
    }
  }, [
    date,
    inTime,
    outTime,
    nextDayOut,
    overrides,
    employee.regularHourlyRate,
    employee.overtimeMultiplier,
    defaultRate,
    defaultMultiplier,
  ]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (preview.error || !preview.punchInUtc || !preview.punchOutUtc) {
      setError(preview.error ?? 'Invalid times.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        logId: log.id,
        punchInUtc: preview.punchInUtc,
        punchOutUtc: preview.punchOutUtc,
        previousPunchInUtc: log.punch_in_utc,
        previousPunchOutUtc: log.punch_out_utc,
        existingAuditTrail: log.audit_trail,
        note: note.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save override');
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex min-w-0 items-center gap-3">
            <EmployeeAvatar
              initials={employeeInitials}
              seed={employee.id}
              employeeId={employee.id}
              hasPhoto={employee.hasPhoto}
              photoUpdatedAt={employee.photoUpdatedAt}
              alt={employee.name}
              size="md"
            />
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-slate-900">
                Admin Override — {employee.name}
              </h2>
              <p className="text-xs text-slate-500">
                Sharjah Time (UTC+4, Asia/Dubai)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="override-date"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Shift Date (Sharjah)
            </label>
            <input
              id="override-date"
              type="date"
              required
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setError(null);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="override-in"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Punch In (Sharjah)
              </label>
              <input
                id="override-in"
                type="time"
                required
                value={inTime}
                onChange={(e) => {
                  setInTime(e.target.value);
                  setError(null);
                }}
                className="tabular-nums h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="override-out"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Punch Out (Sharjah)
              </label>
              <input
                id="override-out"
                type="time"
                required
                value={outTime}
                onChange={(e) => {
                  setOutTime(e.target.value);
                  setError(null);
                }}
                className="tabular-nums h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={nextDayOut}
              onChange={(e) => setNextDayOut(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-slate-900"
            />
            <span>Punch Out is on the next Sharjah day (overnight shift)</span>
          </label>

          <div>
            <label
              htmlFor="override-note"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Audit Note (optional)
            </label>
            <input
              id="override-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason for manual adjustment"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
            />
          </div>

          {!preview.error && preview.mins && preview.pay && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  Recalculated Preview
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    preview.mins.dayType === 'overtime'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {preview.mins.dayType === 'overtime'
                    ? 'Overtime Day'
                    : 'Working Day'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 text-slate-700">
                <span>Overtime Hours:</span>
                <span className="tabular-nums text-right font-semibold text-slate-900">
                  {formatDurationExact(preview.mins.overtimeMinutes)}
                </span>
                <span>OT Pay:</span>
                <span className="tabular-nums text-right font-semibold text-slate-900">
                  {formatAmount(preview.pay.overtimePay)}
                </span>
              </div>
            </div>
          )}

          {(error || preview.error) && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {error ?? preview.error}
            </div>
          )}

          {log.audit_trail.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <History className="h-3.5 w-3.5" />
                <span>Admin Edit Audit Trail</span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-slate-600">
                {log.audit_trail.map((item, idx) => (
                  <li
                    key={`${item.editedAtUtc}-${idx}`}
                    className="rounded-lg bg-slate-50 px-2.5 py-1.5"
                  >
                    <div className="font-semibold text-slate-800">
                      {item.editedBy} · {formatSharjahDateTime(item.editedAtUtc)}
                    </div>
                    <div>
                      In: {formatSharjahDateTime(item.newPunchInUtc)} → Out:{' '}
                      {formatSharjahDateTime(item.newPunchOutUtc)}
                    </div>
                    {item.note && (
                      <div className="text-slate-500">Note: {item.note}</div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(preview.error)}
              className="h-10 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
