import { useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, Share2 } from 'lucide-react';
import { EmployeeAvatar } from './EmployeeAvatar';
import { evaluateAttendanceLog } from '../lib/attendanceEngine';
import { computeEmployeeInitials } from '../lib/avatars';
import { formatAmount, round2 } from '../lib/calculations';
import {
  formatFilterPeriodLabel,
  generateDetailedPdfFile,
  shareFileOrDownload,
} from '../lib/shareReports';
import {
  formatDurationExact,
  formatSharjahDate,
  formatSharjahTime,
} from '../lib/sharjahTime';
import type {
  AttendanceLog,
  DateFilter,
  DayType,
  Employee,
  EvaluatedAttendanceLog,
} from '../types/overtime';

interface IndividualReportProps {
  employees: Employee[];
  logs: AttendanceLog[];
  overrides: Record<string, DayType>;
  defaultRate: number;
  defaultMultiplier: number;
  selectedEmployeeId: string;
  filter: DateFilter;
  onSelectEmployee: (employeeId: string) => void;
  onOpenOverride: (log: EvaluatedAttendanceLog, employee: Employee) => void;
  onNotify?: (type: 'success' | 'error', message: string, detail?: string) => void;
}

export function IndividualReport({
  employees,
  logs,
  overrides,
  defaultRate,
  defaultMultiplier,
  selectedEmployeeId,
  filter,
  onSelectEmployee,
  onOpenOverride,
  onNotify,
}: IndividualReportProps) {
  const [sharingPdf, setSharingPdf] = useState(false);
  const selectableEmployees = useMemo(() => {
    return employees
      .filter((emp) => emp.active !== false)
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
      );
  }, [employees]);

  const activeEmployeeId = useMemo(() => {
    if (selectableEmployees.some((emp) => emp.id === selectedEmployeeId)) {
      return selectedEmployeeId;
    }
    return selectableEmployees[0]?.id ?? '';
  }, [selectableEmployees, selectedEmployeeId]);

  const selectedEmployee = useMemo(
    () =>
      selectableEmployees.find((emp) => emp.id === activeEmployeeId) ?? null,
    [selectableEmployees, activeEmployeeId],
  );

  const initialsMap = useMemo(
    () => computeEmployeeInitials(selectableEmployees),
    [selectableEmployees],
  );

  const evaluatedRows = useMemo(() => {
    if (!selectedEmployee) return [];
    return logs
      .filter((log) => log.employee_id === selectedEmployee.id)
      .sort((a, b) => b.punch_in_utc - a.punch_in_utc)
      .map((log) =>
        evaluateAttendanceLog(
          log,
          selectedEmployee,
          overrides,
          defaultRate,
          defaultMultiplier,
        ),
      );
  }, [logs, selectedEmployee, overrides, defaultRate, defaultMultiplier]);

  const totals = useMemo(() => {
    let completed = 0;
    let overtimeMinutes = 0;
    let overtimePay = 0;

    for (const row of evaluatedRows) {
      if (row.effectiveStatus !== 'completed') continue;
      completed += 1;
      overtimeMinutes += row.overtimeMinutes;
      overtimePay = round2(overtimePay + row.overtimePay);
    }
    return {
      completed,
      overtimeMinutes,
      overtimePay,
    };
  }, [evaluatedRows]);

  const periodLabel = useMemo(() => formatFilterPeriodLabel(filter), [filter]);

  async function handleSharePdf() {
    if (!selectedEmployee || sharingPdf) return;
    setSharingPdf(true);
    try {
      const file = generateDetailedPdfFile({
        employee: selectedEmployee,
        rows: evaluatedRows,
        totals,
        filter,
      });
      const result = await shareFileOrDownload(
        file,
        `${selectedEmployee.name} - ${periodLabel} Overtime`,
        `${selectedEmployee.name} · Overtime Details (${periodLabel}) · Total OT Pay: ${formatAmount(totals.overtimePay)}`,
      );
      if (result === 'downloaded') {
        onNotify?.(
          'success',
          'PDF Ready',
          `Saved "${file.name}". Attach it in WhatsApp to share.`,
        );
      }
    } catch (err) {
      onNotify?.(
        'error',
        'Share Failed',
        err instanceof Error ? err.message : 'Unable to generate PDF',
      );
    } finally {
      setSharingPdf(false);
    }
  }

  if (!selectedEmployee) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-medium text-slate-500">
        No employees
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center gap-3">
          <EmployeeAvatar
            initials={initialsMap.get(selectedEmployee.id) ?? '?'}
            seed={selectedEmployee.id}
            employeeId={selectedEmployee.id}
            hasPhoto={selectedEmployee.hasPhoto}
            photoUpdatedAt={selectedEmployee.photoUpdatedAt}
            alt={selectedEmployee.name}
            size="md"
          />
          <select
            aria-label="Select employee"
            value={activeEmployeeId}
            onChange={(e) => onSelectEmployee(e.target.value)}
            className="h-9 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-slate-900"
          >
            {selectableEmployees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="tabular-nums text-xs font-medium text-slate-600">
            Rate:{' '}
            <span className="font-semibold text-slate-900">
              {selectedEmployee.regularHourlyRate}/hr
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleSharePdf()}
            disabled={sharingPdf}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {sharingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
            <span>{sharingPdf ? 'Preparing...' : 'Share PDF'}</span>
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3 text-left">
                  Date (Sharjah)
                </th>
                <th scope="col" className="px-3 py-3 text-left">
                  Day Type
                </th>
                <th scope="col" className="px-3 py-3 text-left">
                  Punch In
                </th>
                <th scope="col" className="px-3 py-3 text-left">
                  Punch Out
                </th>
                <th scope="col" className="px-3 py-3 text-left">
                  Overtime
                </th>
                <th scope="col" className="px-3 py-3 text-right">
                  OT Pay
                </th>
                <th scope="col" className="w-16 px-3 py-3 text-right">
                  Edit
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {evaluatedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-sm text-slate-500"
                  >
                    No shifts recorded
                  </td>
                </tr>
              ) : (
                evaluatedRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                      <div>{formatSharjahDate(row.date)}</div>
                      {row.edited_by_admin && (
                        <span className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          Admin Edited
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                          row.dayType === 'overtime'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {row.dayType === 'overtime' ? 'Overtime' : 'Working'}
                      </span>
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-3 py-3 text-slate-700">
                      {formatSharjahTime(row.punch_in_utc)}
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-3 py-3">
                      {row.effectiveStatus === 'completed' &&
                      row.punch_out_utc !== null ? (
                        <span className="text-slate-700">
                          {formatSharjahTime(row.punch_out_utc)}
                        </span>
                      ) : row.effectiveStatus === 'active' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenOverride(row, selectedEmployee)}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>Not Recorded</span>
                        </button>
                      )}
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-3 py-3 text-slate-700">
                      {row.effectiveStatus === 'completed'
                        ? formatDurationExact(row.overtimeMinutes)
                        : '—'}
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right font-semibold text-slate-900">
                      {row.effectiveStatus === 'completed'
                        ? formatAmount(row.overtimePay)
                        : 'Excluded'}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        aria-label="Edit shift"
                        onClick={() => onOpenOverride(row, selectedEmployee)}
                        className="inline-flex rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
              <tr>
                <td className="px-4 py-3.5 text-left" colSpan={4}>
                  Completed Shifts:{' '}
                  <span className="tabular-nums">{totals.completed}</span>
                </td>
                <td className="tabular-nums whitespace-nowrap px-3 py-3.5">
                  {formatDurationExact(totals.overtimeMinutes)}
                </td>
                <td className="tabular-nums px-3 py-3.5 text-right">
                  {formatAmount(totals.overtimePay)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
