import { useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Share2 } from 'lucide-react';
import { EmployeeAvatar } from './EmployeeAvatar';
import { computeEmployeeInitials } from '../lib/avatars';
import { formatAmount } from '../lib/calculations';
import {
  formatFilterPeriodLabel,
  generateSummaryImageFile,
  shareFileOrDownload,
} from '../lib/shareReports';
import { formatDurationExact } from '../lib/sharjahTime';
import type {
  DateFilter,
  Employee,
  EmployeeAttendanceSummary,
  EvaluatedAttendanceLog,
} from '../types/overtime';

interface SummaryReportProps {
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
  filter: DateFilter;
  onSelectEmployee: (employeeId: string) => void;
  onOpenOverride: (log: EvaluatedAttendanceLog, employee: Employee) => void;
  onNotify?: (type: 'success' | 'error', message: string, detail?: string) => void;
}

export function SummaryReport({
  rows,
  grandTotal,
  filter,
  onSelectEmployee,
  onOpenOverride,
  onNotify,
}: SummaryReportProps) {
  const [sharing, setSharing] = useState(false);

  const initialsMap = useMemo(
    () => computeEmployeeInitials(rows.map((r) => r.employee)),
    [rows],
  );

  const periodLabel = useMemo(() => formatFilterPeriodLabel(filter), [filter]);

  async function handleShareImage() {
    if (sharing || rows.length === 0) return;
    setSharing(true);
    try {
      const file = await generateSummaryImageFile({
        rows,
        grandTotal,
        filter,
      });
      const result = await shareFileOrDownload(
        file,
        `Overtime Summary - ${periodLabel}`,
        `Overtime Summary (${periodLabel}) · Total OT Pay: ${formatAmount(grandTotal.overtimePay)}`,
      );
      if (result === 'downloaded') {
        onNotify?.(
          'success',
          'Summary Image Ready',
          'Attach the downloaded image in WhatsApp to share.',
        );
      }
    } catch (err) {
      onNotify?.(
        'error',
        'Share Failed',
        err instanceof Error ? err.message : 'Unable to generate summary image',
      );
    } finally {
      setSharing(false);
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-medium text-slate-500">
        No employees
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Overtime Summary · {periodLabel}
          </h2>
          <p className="text-xs text-slate-500">
            {rows.length} {rows.length === 1 ? 'employee' : 'employees'} · Total
            OT Pay:{' '}
            <span className="font-semibold text-slate-800">
              {formatAmount(grandTotal.overtimePay)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleShareImage()}
          disabled={sharing}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
        >
          {sharing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Share2 className="h-3.5 w-3.5" />
          )}
          <span>{sharing ? 'Preparing...' : 'Share Summary'}</span>
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th scope="col" className="px-4 py-3 text-left">
                Employee
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Shifts
              </th>
              <th scope="col" className="px-3 py-3 text-left">
                Total Hours
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                OT Pay
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.map((row) => {
              const initials = initialsMap.get(row.employee.id) ?? '?';
              return (
                <tr
                  key={row.employee.id}
                  onClick={() => onSelectEmployee(row.employee.id)}
                  className="cursor-pointer transition hover:bg-slate-50"
                >
                  <td className="px-4 py-3 font-medium text-slate-900">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <EmployeeAvatar
                        initials={initials}
                        seed={row.employee.id}
                        employeeId={row.employee.id}
                        hasPhoto={row.employee.hasPhoto}
                        photoUpdatedAt={row.employee.photoUpdatedAt}
                        alt={row.employee.name}
                        size="sm"
                      />
                      <span className="truncate font-semibold">
                        {row.employee.name}
                      </span>
                      {row.activeLog && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                          Active
                        </span>
                      )}
                      {row.hasMissedPunch && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenOverride(row.missedLogs[0], row.employee);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>Not Recorded</span>
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right text-slate-700">
                    {row.completedCount}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-3 font-medium text-slate-900">
                    {formatDurationExact(row.totalMinutes)}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right font-semibold text-slate-900">
                    {formatAmount(row.overtimePay)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
            <tr>
              <td className="px-4 py-3.5 text-left">Grand Total</td>
              <td className="tabular-nums px-3 py-3.5 text-right">
                {grandTotal.completedCount}
              </td>
              <td className="tabular-nums whitespace-nowrap px-3 py-3.5">
                {formatDurationExact(grandTotal.totalMinutes)}
              </td>
              <td className="tabular-nums px-4 py-3.5 text-right">
                {formatAmount(grandTotal.overtimePay)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
    </div>
  );
}
