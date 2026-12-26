import type { Employee } from '../types/overtime';

const AVATAR_PALETTE = [
  'bg-indigo-600 text-white',
  'bg-blue-600 text-white',
  'bg-emerald-600 text-white',
  'bg-teal-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-violet-600 text-white',
  'bg-cyan-700 text-white',
  'bg-orange-600 text-white',
  'bg-slate-700 text-white',
] as const;

function splitNameParts(name: string): string[] {
  return name.trim().split(/\s+/).filter(Boolean);
}

/**
 * Generates circular avatar initials for a list of employees.
 * Uses the first initial when unique across the list; when two or more
 * employees share the same first initial, uses first + surname initial
 * (or first two characters for single-word names).
 */
export function computeEmployeeInitials(
  employees: Pick<Employee, 'id' | 'name'>[],
): Map<string, string> {
  const firstInitialCounts = new Map<string, number>();

  for (const emp of employees) {
    const parts = splitNameParts(emp.name);
    if (parts.length === 0) continue;
    const firstInitial = parts[0].charAt(0).toUpperCase();
    firstInitialCounts.set(
      firstInitial,
      (firstInitialCounts.get(firstInitial) ?? 0) + 1,
    );
  }

  const result = new Map<string, string>();
  for (const emp of employees) {
    const parts = splitNameParts(emp.name);
    if (parts.length === 0) {
      result.set(emp.id, '?');
      continue;
    }

    const first = parts[0];
    const firstInitial = first.charAt(0).toUpperCase();
    const count = firstInitialCounts.get(firstInitial) ?? 0;

    if (count > 1) {
      if (parts.length >= 2) {
        const last = parts[parts.length - 1];
        result.set(emp.id, `${firstInitial}${last.charAt(0).toUpperCase()}`);
      } else {
        result.set(emp.id, first.slice(0, 2).toUpperCase());
      }
    } else {
      result.set(emp.id, firstInitial);
    }
  }

  return result;
}

export function getAvatarColorClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}
