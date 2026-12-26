import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { getEffectiveDayType } from '../lib/attendanceEngine';
import {
  getMonthCalendarCells,
  getMonthLabel,
  shiftMonth,
} from '../lib/dates';
import { getSharjahTodayDate } from '../lib/sharjahTime';
import type { DayType } from '../types/overtime';

interface OvertimeCalendarProps {
  month: string;
  onMonthChange: (nextMonth: string) => void;
  overrides: Record<string, DayType>;
  onSave: (changes: Record<string, DayType>) => Promise<void>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function OvertimeCalendar({
  month,
  onMonthChange,
  overrides,
  onSave,
}: OvertimeCalendarProps) {
  const [pending, setPending] = useState<Record<string, DayType>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPending({});
  }, [month]);

  const cells = useMemo(() => getMonthCalendarCells(month), [month]);
  const sharjahToday = getSharjahTodayDate();
  const pendingCount = Object.keys(pending).length;

  function getDisplayedDayType(dateStr: string): DayType {
    return pending[dateStr] ?? getEffectiveDayType(dateStr, overrides);
  }

  function handleToggleDate(dateStr: string) {
    const savedEffective = getEffectiveDayType(dateStr, overrides);
    const currentDisplayed = getDisplayedDayType(dateStr);
    const nextType: DayType =
      currentDisplayed === 'overtime' ? 'working' : 'overtime';

    setPending((prev) => {
      const next = { ...prev };
      if (nextType === savedEffective) {
        delete next[dateStr];
      } else {
        next[dateStr] = nextType;
      }
      return next;
    });
  }

  async function handleSave() {
    if (pendingCount === 0 || saving) return;
    setSaving(true);
    try {
      await onSave(pending);
      setPending({});
    } finally {
      setSaving(false);
    }
  }

  return (
    <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-slate-700" />
          <h2 className="text-sm font-semibold text-slate-900">
            Overtime Calendar
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous calendar month"
            onClick={() => onMonthChange(shiftMonth(month, -1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 transition hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[112px] text-center text-xs font-semibold text-slate-800">
            {getMonthLabel(month)}
          </span>
          <button
            type="button"
            aria-label="Next calendar month"
            onClick={() => onMonthChange(shiftMonth(month, 1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 transition hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500">
        {WEEKDAYS.map((day, idx) => (
          <div
            key={day}
            className={`py-1 ${idx === 0 ? 'text-rose-600' : 'text-slate-500'}`}
          >
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((dateStr, idx) => {
          if (!dateStr) {
            return <div key={`empty-${idx}`} className="h-9" />;
          }

          const dayType = getDisplayedDayType(dateStr);
          const isOvertime = dayType === 'overtime';
          const isToday = dateStr === sharjahToday;
          const isDirty = Boolean(pending[dateStr]);
          const dayNum = Number(dateStr.slice(8, 10));

          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => handleToggleDate(dateStr)}
              title={`${dateStr}: ${isOvertime ? 'Overtime Day' : 'Working Day'}`}
              className={`tabular-nums relative flex h-11 items-center justify-center rounded-lg border text-sm font-semibold transition active:scale-95 sm:h-12 ${
                isOvertime
                  ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              } ${isToday ? 'ring-2 ring-slate-900 ring-offset-1' : ''} ${
                isDirty ? 'outline-2 outline-amber-500 outline-offset-1' : ''
              }`}
            >
              {dayNum}
              {isDirty && (
                <span className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] font-medium text-slate-600">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-emerald-400 bg-emerald-100" />
            Working
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-rose-400 bg-rose-100" />
            Overtime
          </span>
        </div>
        {pendingCount > 0 && (
          <span className="font-semibold text-amber-700">
            {pendingCount} unsaved
          </span>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={pendingCount === 0 || saving}
          onClick={() => void handleSave()}
          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Check className="h-3.5 w-3.5" />
          <span>{saving ? 'Saving...' : 'Save Calendar'}</span>
        </button>

        {pendingCount > 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => setPending({})}
            aria-label="Reset unsaved calendar changes"
            className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </aside>
  );
}
