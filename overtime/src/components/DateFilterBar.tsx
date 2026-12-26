import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getCurrentLocalMonth, getTodayLocalDate, shiftMonth } from '../lib/dates';
import type { DateFilter } from '../types/overtime';

interface DateFilterBarProps {
  filter: DateFilter;
  onChange: (next: DateFilter) => void;
}

export function DateFilterBar({ filter, onChange }: DateFilterBarProps) {
  function switchMode(mode: 'month' | 'range') {
    if (mode === filter.mode) return;
    if (mode === 'month') {
      onChange({ mode: 'month', month: getCurrentLocalMonth() });
    } else {
      const month =
        filter.mode === 'month' ? filter.month : getCurrentLocalMonth();
      const today = getTodayLocalDate();
      onChange({
        mode: 'range',
        startDate: `${month}-01`,
        endDate: today,
      });
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="inline-flex rounded-lg bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => switchMode('month')}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            filter.mode === 'month'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Month
        </button>
        <button
          type="button"
          onClick={() => switchMode('range')}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            filter.mode === 'range'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Custom Range
        </button>
      </div>

      {filter.mode === 'month' ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() =>
              onChange({ mode: 'month', month: shiftMonth(filter.month, -1) })
            }
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="month"
            aria-label="Filter month"
            value={filter.month}
            onChange={(e) => {
              if (e.target.value) {
                onChange({ mode: 'month', month: e.target.value });
              }
            }}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-900 outline-none focus:border-slate-900"
          />
          <button
            type="button"
            aria-label="Next month"
            onClick={() =>
              onChange({ mode: 'month', month: shiftMonth(filter.month, 1) })
            }
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <span>From</span>
            <input
              type="date"
              value={filter.startDate}
              onChange={(e) =>
                onChange({
                  mode: 'range',
                  startDate: e.target.value,
                  endDate: filter.endDate,
                })
              }
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-slate-900"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <span>To</span>
            <input
              type="date"
              value={filter.endDate}
              onChange={(e) =>
                onChange({
                  mode: 'range',
                  startDate: filter.startDate,
                  endDate: e.target.value,
                })
              }
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-slate-900"
            />
          </label>
        </div>
      )}
    </div>
  );
}
