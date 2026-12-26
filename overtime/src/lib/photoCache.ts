import { useEffect, useState } from 'react';
import { fetchEmployeePhotoBlob } from './repository';

interface CachedPhotoEntry {
  version: number;
  objectUrl: string;
}

const activePhotosByEmployee = new Map<string, CachedPhotoEntry>();
const pendingFetches = new Map<string, Promise<string | null>>();

function cacheKey(employeeId: string, photoUpdatedAt: number): string {
  return `${employeeId}:${photoUpdatedAt}`;
}

export function primeEmployeePhotoCache(
  employeeId: string,
  photoUpdatedAt: number,
  blob: Blob,
): string {
  const existing = activePhotosByEmployee.get(employeeId);
  const objectUrl = URL.createObjectURL(blob);
  activePhotosByEmployee.set(employeeId, {
    version: photoUpdatedAt,
    objectUrl,
  });
  if (existing && existing.objectUrl !== objectUrl) {
    URL.revokeObjectURL(existing.objectUrl);
  }
  return objectUrl;
}

export function evictEmployeePhotoCache(employeeId: string): void {
  const existing = activePhotosByEmployee.get(employeeId);
  if (existing) {
    URL.revokeObjectURL(existing.objectUrl);
    activePhotosByEmployee.delete(employeeId);
  }
}

async function loadPhotoUrl(
  employeeId: string,
  photoUpdatedAt: number,
): Promise<string | null> {
  const existing = activePhotosByEmployee.get(employeeId);
  if (existing && existing.version === photoUpdatedAt) {
    return existing.objectUrl;
  }

  const key = cacheKey(employeeId, photoUpdatedAt);
  const inFlight = pendingFetches.get(key);
  if (inFlight) {
    return inFlight;
  }

  const request = (async () => {
    try {
      const blob = await fetchEmployeePhotoBlob(employeeId);
      if (!blob) {
        return null;
      }
      const latest = activePhotosByEmployee.get(employeeId);
      if (latest && latest.version > photoUpdatedAt) {
        return latest.objectUrl;
      }
      return primeEmployeePhotoCache(employeeId, photoUpdatedAt, blob);
    } catch {
      return null;
    } finally {
      pendingFetches.delete(key);
    }
  })();

  pendingFetches.set(key, request);
  return request;
}

export function useEmployeePhoto(
  employeeId?: string,
  hasPhoto?: boolean,
  photoUpdatedAt = 0,
): string | null {
  const shouldLoad = Boolean(employeeId && hasPhoto);
  const [url, setUrl] = useState<string | null>(() => {
    if (!shouldLoad || !employeeId) return null;
    const cached = activePhotosByEmployee.get(employeeId);
    if (cached && cached.version === photoUpdatedAt) {
      return cached.objectUrl;
    }
    return null;
  });

  useEffect(() => {
    if (!shouldLoad || !employeeId) {
      setUrl(null);
      return;
    }

    const cached = activePhotosByEmployee.get(employeeId);
    if (cached && cached.version === photoUpdatedAt) {
      setUrl(cached.objectUrl);
      return;
    }

    let cancelled = false;
    void loadPhotoUrl(employeeId, photoUpdatedAt).then((resolved) => {
      if (!cancelled) {
        setUrl(resolved);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [shouldLoad, employeeId, photoUpdatedAt]);

  return url;
}
