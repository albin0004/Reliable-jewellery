import {
  Bytes,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';
import { getAutoPunchOutUtc } from './attendanceEngine';
import {
  PHOTO_CHUNK_BYTES,
  concatByteChunks,
  splitBytesIntoChunks,
} from './imageCrop';
import {
  getSharjahTodayDate,
  toSharjahParts,
  truncateToMinuteUtc,
} from './sharjahTime';
import type {
  AdminEditAudit,
  AppSettings,
  AttendanceLog,
  CroppedPhotoPayload,
  DayType,
  Employee,
} from '../types/overtime';

const EMPLOYEES_COLLECTION = 'employees';
const EMPLOYEE_PHOTOS_COLLECTION = 'employee_photos';
const PHOTO_CHUNKS_SUBCOLLECTION = 'chunks';
const ATTENDANCE_COLLECTION = 'attendance_logs';
const CALENDAR_COLLECTION = 'calendar_overrides';
const SETTINGS_COLLECTION = 'settings';
const SETTINGS_CONFIG_ID = 'config';
const SETTINGS_ADMIN_AUTH_ID = 'admin_auth';

export const DEFAULT_HOURLY_RATE = 10;
export const DEFAULT_OVERTIME_MULTIPLIER = 1.5;
export const DEFAULT_ADMIN_PIN = '7722';

// Local storage & BroadcastChannel fallback when Firebase is unconfigured.
const LS_EMPLOYEES_KEY = 'overtime_app_employees_v2';
const LS_LOGS_KEY = 'overtime_app_attendance_logs_v2';
const LS_CALENDAR_KEY = 'overtime_app_calendar_overrides_v2';
const LS_SETTINGS_KEY = 'overtime_app_settings_v2';
const LS_ADMIN_PIN_KEY = 'overtime_app_admin_pin_v2';
const CHANNEL_NAME = 'overtime_realtime_sync_v2';

type SyncScope = 'employees' | 'logs' | 'calendar' | 'settings';

const localListeners: Record<SyncScope, Set<() => void>> = {
  employees: new Set(),
  logs: new Set(),
  calendar: new Set(),
  settings: new Set(),
};

let syncChannel: BroadcastChannel | null = null;
let storageListenerAttached = false;

function getSyncChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!syncChannel) {
    try {
      syncChannel = new BroadcastChannel(CHANNEL_NAME);
      syncChannel.addEventListener('message', (event) => {
        const scope = event.data as SyncScope | undefined;
        if (scope && localListeners[scope]) {
          notifyInTab(scope);
        }
      });
    } catch {
      return null;
    }
  }
  return syncChannel;
}

function ensureLocalSyncListeners() {
  if (typeof window === 'undefined') return;
  getSyncChannel();
  if (!storageListenerAttached) {
    storageListenerAttached = true;
    window.addEventListener('storage', (event) => {
      if (event.key === LS_EMPLOYEES_KEY) notifyInTab('employees');
      if (event.key === LS_LOGS_KEY) notifyInTab('logs');
      if (event.key === LS_CALENDAR_KEY) notifyInTab('calendar');
      if (event.key === LS_SETTINGS_KEY) notifyInTab('settings');
    });
  }
}

function notifyInTab(scope: SyncScope) {
  for (const listener of localListeners[scope]) {
    listener();
  }
}

function emitLocalChange(scope: SyncScope) {
  notifyInTab(scope);
  getSyncChannel()?.postMessage(scope);
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, value: T) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota/security errors
  }
}

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function mapEmployeeDoc(id: string, data: Record<string, unknown>): Employee {
  const rate = Number(data.regularHourlyRate);
  const mult = Number(data.overtimeMultiplier);
  const rawPhotoUpdatedAt = Number(data.photoUpdatedAt);
  return {
    id,
    name: String(data.name ?? ''),
    role: data.role === 'admin' ? 'admin' : 'employee',
    active: data.active !== false,
    regularHourlyRate:
      Number.isFinite(rate) && rate >= 0 ? rate : DEFAULT_HOURLY_RATE,
    overtimeMultiplier:
      Number.isFinite(mult) && mult >= 0 ? mult : DEFAULT_OVERTIME_MULTIPLIER,
    createdAt: Number(data.createdAt ?? 0),
    hasPhoto: data.hasPhoto === true,
    photoUpdatedAt:
      Number.isFinite(rawPhotoUpdatedAt) && rawPhotoUpdatedAt >= 0
        ? rawPhotoUpdatedAt
        : 0,
  };
}

function mapAuditTrail(raw: unknown): AdminEditAudit[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const entry = (item ?? {}) as Record<string, unknown>;
    const mapped: AdminEditAudit = {
      editedAtUtc: Number(entry.editedAtUtc ?? 0),
      editedBy: String(entry.editedBy ?? 'Admin'),
      previousPunchInUtc: Number(entry.previousPunchInUtc ?? 0),
      previousPunchOutUtc:
        entry.previousPunchOutUtc === null ||
        entry.previousPunchOutUtc === undefined
          ? null
          : Number(entry.previousPunchOutUtc),
      newPunchInUtc: Number(entry.newPunchInUtc ?? 0),
      newPunchOutUtc: Number(entry.newPunchOutUtc ?? 0),
    };
    if (typeof entry.note === 'string' && entry.note.trim()) {
      mapped.note = entry.note.trim();
    }
    return mapped;
  });
}

function mapAttendanceDoc(
  id: string,
  data: Record<string, unknown>,
): AttendanceLog {
  const punchOutRaw = data.punch_out_utc;
  const punchOut =
    punchOutRaw === null || punchOutRaw === undefined
      ? null
      : Number(punchOutRaw);
  const rawStatus = data.status;
  const status =
    rawStatus === 'completed' || rawStatus === 'missed' ? rawStatus : 'active';

  return {
    id,
    employee_id: String(data.employee_id ?? ''),
    date: String(data.date ?? ''),
    punch_in_utc: Number(data.punch_in_utc ?? 0),
    punch_out_utc: punchOut,
    status,
    edited_by_admin: Boolean(data.edited_by_admin),
    audit_trail: mapAuditTrail(data.audit_trail),
    createdAt: Number(data.createdAt ?? 0),
    updatedAt: Number(data.updatedAt ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Admin PIN Auth (no Firebase Auth required)
// ---------------------------------------------------------------------------

export async function verifyAdminPin(pin: string): Promise<boolean> {
  const trimmed = pin.trim();
  if (!trimmed) return false;

  if (isFirebaseConfigured && db) {
    const snap = await getDoc(
      doc(db, SETTINGS_COLLECTION, SETTINGS_ADMIN_AUTH_ID),
    );
    if (!snap.exists()) {
      return trimmed === DEFAULT_ADMIN_PIN;
    }
    const storedPin = String(snap.data().pin ?? DEFAULT_ADMIN_PIN);
    return trimmed === storedPin;
  }

  const stored = readLocalJson<string>(LS_ADMIN_PIN_KEY, DEFAULT_ADMIN_PIN);
  return trimmed === stored;
}

export async function updateAdminPin(
  currentPin: string,
  newPin: string,
): Promise<void> {
  const trimmedNew = newPin.trim();
  if (trimmedNew.length < 4 || trimmedNew.length > 20) {
    throw new Error('Admin PIN must be 4 to 20 characters.');
  }

  if (isFirebaseConfigured && db) {
    await setDoc(
      doc(db, SETTINGS_COLLECTION, SETTINGS_ADMIN_AUTH_ID),
      {
        pin: trimmedNew,
        currentPin: currentPin.trim(),
        updatedAt: Date.now(),
      },
      { merge: true },
    );
    return;
  }

  const currentStored = readLocalJson<string>(
    LS_ADMIN_PIN_KEY,
    DEFAULT_ADMIN_PIN,
  );
  if (currentPin.trim() !== currentStored) {
    throw new Error('Current PIN is incorrect.');
  }
  writeLocalJson(LS_ADMIN_PIN_KEY, trimmedNew);
}

// ---------------------------------------------------------------------------
// Employees
// ---------------------------------------------------------------------------

export function subscribeEmployees(
  onData: (employees: Employee[]) => void,
  onError?: (error: Error) => void,
): () => void {
  if (isFirebaseConfigured && db) {
    const q = query(
      collection(db, EMPLOYEES_COLLECTION),
      orderBy('name', 'asc'),
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) =>
          mapEmployeeDoc(docSnap.id, docSnap.data()),
        );
        list.sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
        );
        onData(list);
      },
      (err) => onError?.(err),
    );
  }

  ensureLocalSyncListeners();
  const emit = () => {
    const list = readLocalJson<Employee[]>(LS_EMPLOYEES_KEY, []);
    list.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
    onData(list);
  };
  localListeners.employees.add(emit);
  emit();
  return () => {
    localListeners.employees.delete(emit);
  };
}

// ---------------------------------------------------------------------------
// Employee Profile Photos (Firestore Chunked Bytes + IndexedDB local fallback)
// ---------------------------------------------------------------------------

const IDB_MEDIA_DB_NAME = 'overtime_app_media_v1';
const IDB_PHOTO_STORE = 'employee_photos';

function openLocalMediaDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_MEDIA_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const dbInst = req.result;
        if (!dbInst.objectStoreNames.contains(IDB_PHOTO_STORE)) {
          dbInst.createObjectStore(IDB_PHOTO_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putLocalPhoto(employeeId: string, blob: Blob): Promise<void> {
  const mediaDb = await openLocalMediaDb();
  if (!mediaDb) return;
  await new Promise<void>((resolve, reject) => {
    const tx = mediaDb.transaction(IDB_PHOTO_STORE, 'readwrite');
    tx.objectStore(IDB_PHOTO_STORE).put(blob, employeeId);
    tx.oncomplete = () => {
      mediaDb.close();
      resolve();
    };
    tx.onerror = () => {
      mediaDb.close();
      reject(tx.error ?? new Error('Failed to store photo locally.'));
    };
  });
}

async function getLocalPhoto(employeeId: string): Promise<Blob | null> {
  const mediaDb = await openLocalMediaDb();
  if (!mediaDb) return null;
  return new Promise<Blob | null>((resolve) => {
    const tx = mediaDb.transaction(IDB_PHOTO_STORE, 'readonly');
    const req = tx.objectStore(IDB_PHOTO_STORE).get(employeeId);
    req.onsuccess = () => {
      mediaDb.close();
      resolve(req.result instanceof Blob ? req.result : null);
    };
    req.onerror = () => {
      mediaDb.close();
      resolve(null);
    };
  });
}

async function deleteLocalPhoto(employeeId: string): Promise<void> {
  const mediaDb = await openLocalMediaDb();
  if (!mediaDb) return;
  await new Promise<void>((resolve) => {
    const tx = mediaDb.transaction(IDB_PHOTO_STORE, 'readwrite');
    tx.objectStore(IDB_PHOTO_STORE).delete(employeeId);
    tx.oncomplete = () => {
      mediaDb.close();
      resolve();
    };
    tx.onerror = () => {
      mediaDb.close();
      resolve();
    };
  });
}

async function saveEmployeePhotoData(
  employeeId: string,
  photo: CroppedPhotoPayload,
  adminPin: string,
  updatedAt: number,
): Promise<void> {
  if (isFirebaseConfigured && db) {
    const bytes = new Uint8Array(await photo.blob.arrayBuffer());
    const photoRef = doc(db, EMPLOYEE_PHOTOS_COLLECTION, employeeId);
    const chunksCol = collection(
      db,
      EMPLOYEE_PHOTOS_COLLECTION,
      employeeId,
      PHOTO_CHUNKS_SUBCOLLECTION,
    );

    if (bytes.byteLength <= PHOTO_CHUNK_BYTES) {
      await setDoc(photoRef, {
        employeeId,
        mimeType: photo.mimeType,
        width: photo.width,
        height: photo.height,
        byteLength: bytes.byteLength,
        chunkCount: 0,
        data: Bytes.fromUint8Array(bytes),
        updatedAt,
        adminPin,
      });
      const existingChunks = await getDocs(chunksCol);
      for (const chunkDoc of existingChunks.docs) {
        await deleteDoc(chunkDoc.ref);
      }
      return;
    }

    const chunks = splitBytesIntoChunks(bytes, PHOTO_CHUNK_BYTES);
    for (let i = 0; i < chunks.length; i += 1) {
      await setDoc(doc(chunksCol, String(i)), {
        employeeId,
        index: i,
        data: Bytes.fromUint8Array(chunks[i]),
        updatedAt,
        adminPin,
      });
    }

    await setDoc(photoRef, {
      employeeId,
      mimeType: photo.mimeType,
      width: photo.width,
      height: photo.height,
      byteLength: bytes.byteLength,
      chunkCount: chunks.length,
      data: null,
      updatedAt,
      adminPin,
    });

    const existingChunks = await getDocs(chunksCol);
    for (const chunkDoc of existingChunks.docs) {
      const idx = Number(chunkDoc.data().index ?? -1);
      if (!Number.isFinite(idx) || idx >= chunks.length) {
        await deleteDoc(chunkDoc.ref);
      }
    }
    return;
  }

  await putLocalPhoto(employeeId, photo.blob);
}

async function deleteEmployeePhotoData(
  employeeId: string,
  adminPin: string,
  employeeAlreadyMarkedForDeletion = false,
): Promise<void> {
  if (isFirebaseConfigured && db) {
    const photoRef = doc(db, EMPLOYEE_PHOTOS_COLLECTION, employeeId);
    const snap = await getDoc(photoRef);
    if (snap.exists() && !employeeAlreadyMarkedForDeletion) {
      await updateDoc(photoRef, {
        markedForDeletion: true,
        adminPin,
      });
    }

    const chunksCol = collection(
      db,
      EMPLOYEE_PHOTOS_COLLECTION,
      employeeId,
      PHOTO_CHUNKS_SUBCOLLECTION,
    );
    const chunksSnap = await getDocs(chunksCol);
    for (const chunkDoc of chunksSnap.docs) {
      await deleteDoc(chunkDoc.ref);
    }

    if (snap.exists()) {
      await deleteDoc(photoRef);
    }
    return;
  }

  await deleteLocalPhoto(employeeId);
}

export async function fetchEmployeePhotoBlob(
  employeeId: string,
): Promise<Blob | null> {
  if (!employeeId.trim()) return null;

  if (isFirebaseConfigured && db) {
    const photoRef = doc(db, EMPLOYEE_PHOTOS_COLLECTION, employeeId);
    const chunksCol = collection(
      db,
      EMPLOYEE_PHOTOS_COLLECTION,
      employeeId,
      PHOTO_CHUNKS_SUBCOLLECTION,
    );

    // Fetch metadata and chunks in parallel to eliminate sequential roundtrip lag
    const [snap, chunksSnap] = await Promise.all([
      getDoc(photoRef),
      getDocs(chunksCol),
    ]);
    if (!snap.exists()) return null;

    const data = snap.data();
    if (data.markedForDeletion === true) return null;

    const mimeType =
      typeof data.mimeType === 'string' && data.mimeType
        ? data.mimeType
        : 'image/jpeg';
    const chunkCount = Number(data.chunkCount ?? 0);

    if (chunkCount === 0) {
      const rawBytes = data.data as { toUint8Array?: () => Uint8Array } | null;
      if (rawBytes && typeof rawBytes.toUint8Array === 'function') {
        const bytes = new Uint8Array(rawBytes.toUint8Array());
        return new Blob([bytes], { type: mimeType });
      }
      return null;
    }

    const orderedDocs = chunksSnap.docs
      .map((d) => ({
        index: Number(d.data().index ?? -1),
        data: d.data().data as { toUint8Array?: () => Uint8Array } | undefined,
      }))
      .filter((item) => item.index >= 0 && item.data?.toUint8Array)
      .sort((a, b) => a.index - b.index);

    if (orderedDocs.length < chunkCount) {
      return null;
    }

    const chunkArrays = orderedDocs
      .slice(0, chunkCount)
      .map((item) => item.data!.toUint8Array!());
    const merged = new Uint8Array(concatByteChunks(chunkArrays));
    return new Blob([merged], { type: mimeType });
  }

  return getLocalPhoto(employeeId);
}

export async function setEmployeePhoto(input: {
  id: string;
  photo: CroppedPhotoPayload;
  adminPin: string;
}): Promise<number> {
  if (!input.id.trim()) {
    throw new Error('Employee ID is required.');
  }
  const updatedAt = Date.now();
  await saveEmployeePhotoData(input.id, input.photo, input.adminPin, updatedAt);

  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, EMPLOYEES_COLLECTION, input.id), {
      hasPhoto: true,
      photoUpdatedAt: updatedAt,
      adminPin: input.adminPin,
    });
    return updatedAt;
  }

  const list = readLocalJson<Employee[]>(LS_EMPLOYEES_KEY, []);
  const updated = list.map((emp) =>
    emp.id === input.id
      ? { ...emp, hasPhoto: true, photoUpdatedAt: updatedAt }
      : emp,
  );
  writeLocalJson(LS_EMPLOYEES_KEY, updated);
  emitLocalChange('employees');
  return updatedAt;
}

export async function removeEmployeePhoto(input: {
  id: string;
  adminPin: string;
}): Promise<number> {
  if (!input.id.trim()) {
    throw new Error('Employee ID is required.');
  }
  const updatedAt = Date.now();

  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, EMPLOYEES_COLLECTION, input.id), {
      hasPhoto: false,
      photoUpdatedAt: updatedAt,
      adminPin: input.adminPin,
    });
    await deleteEmployeePhotoData(input.id, input.adminPin, false);
    return updatedAt;
  }

  const list = readLocalJson<Employee[]>(LS_EMPLOYEES_KEY, []);
  const updated = list.map((emp) =>
    emp.id === input.id
      ? { ...emp, hasPhoto: false, photoUpdatedAt: updatedAt }
      : emp,
  );
  writeLocalJson(LS_EMPLOYEES_KEY, updated);
  emitLocalChange('employees');
  await deleteEmployeePhotoData(input.id, input.adminPin, false);
  return updatedAt;
}

export async function addEmployee(input: {
  name: string;
  regularHourlyRate?: number;
  overtimeMultiplier?: number;
  photo?: CroppedPhotoPayload;
  adminPin: string;
}): Promise<{ id: string; photoUpdatedAt: number }> {
  const trimmed = input.name.trim();
  if (!trimmed) {
    throw new Error('Employee name is required.');
  }
  const rate = input.regularHourlyRate ?? DEFAULT_HOURLY_RATE;
  const mult = input.overtimeMultiplier ?? DEFAULT_OVERTIME_MULTIPLIER;
  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error('Hourly rate must be 0 or greater.');
  }
  if (!Number.isFinite(mult) || mult < 0) {
    throw new Error('Overtime multiplier must be 0 or greater.');
  }

  const createdAt = Date.now();
  const role = 'employee' as const;
  const hasPhoto = Boolean(input.photo);
  const photoUpdatedAt = hasPhoto ? createdAt : 0;

  if (isFirebaseConfigured && db) {
    const empRef = doc(collection(db, EMPLOYEES_COLLECTION));
    if (input.photo) {
      await saveEmployeePhotoData(
        empRef.id,
        input.photo,
        input.adminPin,
        createdAt,
      );
    }
    await setDoc(empRef, {
      name: trimmed,
      role,
      active: true,
      regularHourlyRate: rate,
      overtimeMultiplier: mult,
      createdAt,
      hasPhoto,
      photoUpdatedAt,
      adminPin: input.adminPin,
    });
    return { id: empRef.id, photoUpdatedAt };
  }

  const list = readLocalJson<Employee[]>(LS_EMPLOYEES_KEY, []);
  const id = generateLocalId();
  if (input.photo) {
    await saveEmployeePhotoData(id, input.photo, input.adminPin, createdAt);
  }
  list.push({
    id,
    name: trimmed,
    role,
    active: true,
    regularHourlyRate: rate,
    overtimeMultiplier: mult,
    createdAt,
    hasPhoto,
    photoUpdatedAt,
  });
  writeLocalJson(LS_EMPLOYEES_KEY, list);
  emitLocalChange('employees');
  return { id, photoUpdatedAt };
}

export async function updateEmployee(input: {
  id: string;
  name: string;
  regularHourlyRate: number;
  overtimeMultiplier: number;
  photoAction?:
    | { type: 'replace'; photo: CroppedPhotoPayload }
    | { type: 'remove' };
  adminPin: string;
}): Promise<{ photoUpdatedAt?: number }> {
  const trimmed = input.name.trim();
  if (!trimmed) {
    throw new Error('Employee name is required.');
  }
  if (!Number.isFinite(input.regularHourlyRate) || input.regularHourlyRate < 0) {
    throw new Error('Hourly rate must be 0 or greater.');
  }
  if (!Number.isFinite(input.overtimeMultiplier) || input.overtimeMultiplier < 0) {
    throw new Error('Overtime multiplier must be 0 or greater.');
  }

  const role = 'employee' as const;
  let nextPhotoUpdatedAt: number | undefined;

  if (input.photoAction?.type === 'replace') {
    nextPhotoUpdatedAt = Date.now();
    await saveEmployeePhotoData(
      input.id,
      input.photoAction.photo,
      input.adminPin,
      nextPhotoUpdatedAt,
    );
  } else if (input.photoAction?.type === 'remove') {
    nextPhotoUpdatedAt = Date.now();
  }

  if (isFirebaseConfigured && db) {
    const payload: {
      name: string;
      role: 'employee';
      regularHourlyRate: number;
      overtimeMultiplier: number;
      adminPin: string;
      hasPhoto?: boolean;
      photoUpdatedAt?: number;
    } = {
      name: trimmed,
      role,
      regularHourlyRate: input.regularHourlyRate,
      overtimeMultiplier: input.overtimeMultiplier,
      adminPin: input.adminPin,
    };
    if (input.photoAction?.type === 'replace' && nextPhotoUpdatedAt !== undefined) {
      payload.hasPhoto = true;
      payload.photoUpdatedAt = nextPhotoUpdatedAt;
    } else if (
      input.photoAction?.type === 'remove' &&
      nextPhotoUpdatedAt !== undefined
    ) {
      payload.hasPhoto = false;
      payload.photoUpdatedAt = nextPhotoUpdatedAt;
    }

    await updateDoc(doc(db, EMPLOYEES_COLLECTION, input.id), payload);

    if (input.photoAction?.type === 'remove') {
      await deleteEmployeePhotoData(input.id, input.adminPin, false);
    }
    return { photoUpdatedAt: nextPhotoUpdatedAt };
  }

  const list = readLocalJson<Employee[]>(LS_EMPLOYEES_KEY, []);
  const updated = list.map((emp) => {
    if (emp.id !== input.id) return emp;
    const next: Employee = {
      ...emp,
      name: trimmed,
      role,
      regularHourlyRate: input.regularHourlyRate,
      overtimeMultiplier: input.overtimeMultiplier,
    };
    if (input.photoAction?.type === 'replace' && nextPhotoUpdatedAt !== undefined) {
      next.hasPhoto = true;
      next.photoUpdatedAt = nextPhotoUpdatedAt;
    } else if (
      input.photoAction?.type === 'remove' &&
      nextPhotoUpdatedAt !== undefined
    ) {
      next.hasPhoto = false;
      next.photoUpdatedAt = nextPhotoUpdatedAt;
    }
    return next;
  });
  writeLocalJson(LS_EMPLOYEES_KEY, updated);
  emitLocalChange('employees');

  if (input.photoAction?.type === 'remove') {
    await deleteEmployeePhotoData(input.id, input.adminPin, false);
  }
  return { photoUpdatedAt: nextPhotoUpdatedAt };
}

export async function removeEmployee(
  id: string,
  adminPin: string,
): Promise<void> {
  if (!id.trim()) {
    throw new Error('Employee ID is required.');
  }
  if (!adminPin.trim()) {
    throw new Error('Admin PIN is required.');
  }

  if (isFirebaseConfigured && db) {
    const empRef = doc(db, EMPLOYEES_COLLECTION, id);
    await updateDoc(empRef, {
      active: false,
      markedForDeletion: true,
      adminPin,
    });

    const logsSnap = await getDocs(
      query(
        collection(db, ATTENDANCE_COLLECTION),
        where('employee_id', '==', id),
      ),
    );
    for (let i = 0; i < logsSnap.docs.length; i += 450) {
      const batch = writeBatch(db);
      const chunk = logsSnap.docs.slice(i, i + 450);
      for (const logDoc of chunk) {
        batch.delete(logDoc.ref);
      }
      await batch.commit();
    }

    await deleteEmployeePhotoData(id, adminPin, true);
    await deleteDoc(empRef);
    return;
  }

  const employees = readLocalJson<Employee[]>(LS_EMPLOYEES_KEY, []);
  const remainingEmployees = employees.filter((emp) => emp.id !== id);
  writeLocalJson(LS_EMPLOYEES_KEY, remainingEmployees);
  emitLocalChange('employees');
  await deleteEmployeePhotoData(id, adminPin, true);

  const logs = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
  const remainingLogs = logs.filter((log) => log.employee_id !== id);
  writeLocalJson(LS_LOGS_KEY, remainingLogs);
  emitLocalChange('logs');
}

// ---------------------------------------------------------------------------
// Attendance Logs (Punch In / Punch Out / Missed / Admin Override)
// ---------------------------------------------------------------------------

export function subscribeAttendanceLogsByRange(
  startDate: string,
  endDate: string,
  onData: (logs: AttendanceLog[]) => void,
  onError?: (error: Error) => void,
): () => void {
  if (isFirebaseConfigured && db) {
    const q = query(
      collection(db, ATTENDANCE_COLLECTION),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) =>
          mapAttendanceDoc(docSnap.id, docSnap.data()),
        );
        list.sort((a, b) => b.punch_in_utc - a.punch_in_utc);
        onData(list);
      },
      (err) => onError?.(err),
    );
  }

  ensureLocalSyncListeners();
  const emit = () => {
    const list = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
    const filtered = list
      .filter((log) => log.date >= startDate && log.date <= endDate)
      .sort((a, b) => b.punch_in_utc - a.punch_in_utc);
    onData(filtered);
  };
  localListeners.logs.add(emit);
  emit();
  return () => {
    localListeners.logs.delete(emit);
  };
}

export function subscribeEmployeeAttendanceLogs(
  employeeId: string,
  onData: (logs: AttendanceLog[]) => void,
  onError?: (error: Error) => void,
): () => void {
  if (isFirebaseConfigured && db) {
    const q = query(
      collection(db, ATTENDANCE_COLLECTION),
      where('employee_id', '==', employeeId),
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) =>
          mapAttendanceDoc(docSnap.id, docSnap.data()),
        );
        list.sort((a, b) => b.punch_in_utc - a.punch_in_utc);
        onData(list);
      },
      (err) => onError?.(err),
    );
  }

  ensureLocalSyncListeners();
  const emit = () => {
    const list = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
    const filtered = list
      .filter((log) => log.employee_id === employeeId)
      .sort((a, b) => b.punch_in_utc - a.punch_in_utc);
    onData(filtered);
  };
  localListeners.logs.add(emit);
  emit();
  return () => {
    localListeners.logs.delete(emit);
  };
}

export function subscribeOpenAttendanceLogs(
  onData: (logs: AttendanceLog[]) => void,
  onError?: (error: Error) => void,
): () => void {
  if (isFirebaseConfigured && db) {
    const q = query(
      collection(db, ATTENDANCE_COLLECTION),
      where('punch_out_utc', '==', null),
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) =>
          mapAttendanceDoc(docSnap.id, docSnap.data()),
        );
        list.sort((a, b) => b.punch_in_utc - a.punch_in_utc);
        onData(list);
      },
      (err) => onError?.(err),
    );
  }

  ensureLocalSyncListeners();
  const emit = () => {
    const list = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
    const filtered = list
      .filter((log) => log.punch_out_utc === null)
      .sort((a, b) => b.punch_in_utc - a.punch_in_utc);
    onData(filtered);
  };
  localListeners.logs.add(emit);
  emit();
  return () => {
    localListeners.logs.delete(emit);
  };
}

const autoClosingLogIds = new Set<string>();

export async function autoCloseEligibleMorningLogs(
  logs: AttendanceLog[],
  overrides: Record<string, DayType>,
  nowUtc: number = Date.now(),
): Promise<void> {
  const candidates = logs
    .map((log) => ({
      log,
      autoOutUtc: getAutoPunchOutUtc(log, overrides, nowUtc),
    }))
    .filter(
      (item): item is { log: AttendanceLog; autoOutUtc: number } =>
        item.autoOutUtc !== null && !autoClosingLogIds.has(item.log.id),
    );

  if (candidates.length === 0) return;

  if (isFirebaseConfigured && db) {
    const firestore = db;
    await Promise.all(
      candidates.map(async ({ log, autoOutUtc }) => {
        autoClosingLogIds.add(log.id);
        try {
          await updateDoc(doc(firestore, ATTENDANCE_COLLECTION, log.id), {
            punch_out_utc: autoOutUtc,
            status: 'completed',
            edited_by_admin: false,
            updatedAt: nowUtc,
          });
        } catch {
          // Ignore transient conflicts (e.g. if employee just punched out manually)
        } finally {
          autoClosingLogIds.delete(log.id);
        }
      }),
    );
    return;
  }

  const list = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
  const updatesById = new Map(
    candidates.map(({ log, autoOutUtc }) => [log.id, autoOutUtc]),
  );
  let changed = false;
  const next = list.map((log) => {
    const autoOutUtc = updatesById.get(log.id);
    if (autoOutUtc === undefined || log.punch_out_utc !== null) return log;
    changed = true;
    return {
      ...log,
      punch_out_utc: autoOutUtc,
      status: 'completed' as const,
      edited_by_admin: false,
      updatedAt: nowUtc,
    };
  });
  if (changed) {
    writeLocalJson(LS_LOGS_KEY, next);
    emitLocalChange('logs');
  }
}

async function resolveOverridesForDate(
  dateStr: string,
  providedOverrides?: Record<string, DayType>,
): Promise<Record<string, DayType>> {
  if (providedOverrides) {
    return providedOverrides;
  }
  if (isFirebaseConfigured && db) {
    const snap = await getDoc(doc(db, CALENDAR_COLLECTION, dateStr));
    if (!snap.exists()) return {};
    const dayType =
      snap.data().day_type === 'overtime' ? 'overtime' : 'working';
    return { [dateStr]: dayType };
  }
  return readLocalJson<Record<string, DayType>>(LS_CALENDAR_KEY, {});
}

export async function punchIn(
  employeeId: string,
  overrides?: Record<string, DayType>,
): Promise<{ id: string; punchInUtc: number; date: string }> {
  if (!employeeId) {
    throw new Error('Employee is required.');
  }

  const nowUtc = Date.now();
  const punchInUtc = truncateToMinuteUtc(nowUtc);
  const sharjahToday = getSharjahTodayDate(nowUtc);

  if (isFirebaseConfigured && db) {
    const openSnap = await getDocs(
      query(
        collection(db, ATTENDANCE_COLLECTION),
        where('employee_id', '==', employeeId),
      ),
    );
    const openTodayLogs = openSnap.docs
      .map((docSnap) => mapAttendanceDoc(docSnap.id, docSnap.data()))
      .filter(
        (log) => log.punch_out_utc === null && log.date === sharjahToday,
      );

    if (openTodayLogs.length > 0) {
      const effectiveOverrides = await resolveOverridesForDate(
        sharjahToday,
        overrides,
      );
      await autoCloseEligibleMorningLogs(
        openTodayLogs,
        effectiveOverrides,
        nowUtc,
      );
      const stillActive = openTodayLogs.some(
        (log) =>
          getAutoPunchOutUtc(log, effectiveOverrides, nowUtc) === null,
      );
      if (stillActive) {
        throw new Error('Already punched in for an active shift.');
      }
    }

    const ref = await addDoc(collection(db, ATTENDANCE_COLLECTION), {
      employee_id: employeeId,
      date: sharjahToday,
      punch_in_utc: punchInUtc,
      punch_out_utc: null,
      status: 'active',
      edited_by_admin: false,
      audit_trail: [],
      createdAt: nowUtc,
      updatedAt: nowUtc,
    });
    return { id: ref.id, punchInUtc, date: sharjahToday };
  }

  const list = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
  const openTodayLogs = list.filter(
    (log) =>
      log.employee_id === employeeId &&
      log.punch_out_utc === null &&
      log.date === sharjahToday,
  );
  if (openTodayLogs.length > 0) {
    const effectiveOverrides = await resolveOverridesForDate(
      sharjahToday,
      overrides,
    );
    await autoCloseEligibleMorningLogs(
      openTodayLogs,
      effectiveOverrides,
      nowUtc,
    );
    const stillActive = openTodayLogs.some(
      (log) =>
        getAutoPunchOutUtc(log, effectiveOverrides, nowUtc) === null,
    );
    if (stillActive) {
      throw new Error('Already punched in for an active shift.');
    }
  }

  const refreshedList = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
  const id = generateLocalId();
  refreshedList.push({
    id,
    employee_id: employeeId,
    date: sharjahToday,
    punch_in_utc: punchInUtc,
    punch_out_utc: null,
    status: 'active',
    edited_by_admin: false,
    audit_trail: [],
    createdAt: nowUtc,
    updatedAt: nowUtc,
  });
  writeLocalJson(LS_LOGS_KEY, refreshedList);
  emitLocalChange('logs');
  return { id, punchInUtc, date: sharjahToday };
}

export async function punchOut(
  logId: string,
  employeeId: string,
): Promise<{ punchOutUtc: number }> {
  if (!logId || !employeeId) {
    throw new Error('No active shift found.');
  }

  const nowUtc = Date.now();
  const candidateOutUtc = truncateToMinuteUtc(nowUtc);

  if (isFirebaseConfigured && db) {
    const logRef = doc(db, ATTENDANCE_COLLECTION, logId);
    const snap = await getDoc(logRef);
    if (!snap.exists()) {
      throw new Error('Active shift record not found.');
    }
    const data = snap.data();
    if (String(data.employee_id ?? '') !== employeeId) {
      throw new Error('Shift belongs to another employee.');
    }
    if (data.punch_out_utc !== null && data.punch_out_utc !== undefined) {
      throw new Error('Shift is already punched out.');
    }
    const existingInUtc = Number(data.punch_in_utc ?? candidateOutUtc);
    const punchOutUtc = Math.max(candidateOutUtc, existingInUtc);

    await updateDoc(logRef, {
      punch_out_utc: punchOutUtc,
      status: 'completed',
      edited_by_admin: false,
      updatedAt: nowUtc,
    });
    return { punchOutUtc };
  }

  const list = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
  const target = list.find(
    (log) => log.id === logId && log.employee_id === employeeId,
  );
  if (!target) {
    throw new Error('Active shift record not found.');
  }
  if (target.punch_out_utc !== null) {
    throw new Error('Shift is already punched out.');
  }

  const punchOutUtc = Math.max(candidateOutUtc, target.punch_in_utc);
  const updated = list.map((log) =>
    log.id === logId
      ? {
          ...log,
          punch_out_utc: punchOutUtc,
          status: 'completed' as const,
          updatedAt: nowUtc,
        }
      : log,
  );
  writeLocalJson(LS_LOGS_KEY, updated);
  emitLocalChange('logs');
  return { punchOutUtc };
}

export async function adminOverrideAttendanceLog(input: {
  logId: string;
  punchInUtc: number;
  punchOutUtc: number;
  previousPunchInUtc: number;
  previousPunchOutUtc: number | null;
  existingAuditTrail: AdminEditAudit[];
  note?: string;
  adminPin: string;
}): Promise<void> {
  if (!input.logId) {
    throw new Error('Attendance record ID is required.');
  }
  if (
    !Number.isFinite(input.punchInUtc) ||
    !Number.isFinite(input.punchOutUtc)
  ) {
    throw new Error('Valid Punch In and Punch Out times are required.');
  }
  if (input.punchOutUtc <= input.punchInUtc) {
    throw new Error('Punch Out time must be after Punch In time.');
  }

  const nowUtc = Date.now();
  const date = toSharjahParts(input.punchInUtc).dateStr;
  const auditEntry: AdminEditAudit = {
    editedAtUtc: nowUtc,
    editedBy: 'Admin',
    previousPunchInUtc: input.previousPunchInUtc,
    previousPunchOutUtc: input.previousPunchOutUtc,
    newPunchInUtc: input.punchInUtc,
    newPunchOutUtc: input.punchOutUtc,
  };
  if (input.note && input.note.trim()) {
    auditEntry.note = input.note.trim();
  }

  const nextAuditTrail = [...input.existingAuditTrail, auditEntry];

  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, ATTENDANCE_COLLECTION, input.logId), {
      date,
      punch_in_utc: input.punchInUtc,
      punch_out_utc: input.punchOutUtc,
      status: 'completed',
      edited_by_admin: true,
      audit_trail: nextAuditTrail,
      updatedAt: nowUtc,
      adminPin: input.adminPin,
    });
    return;
  }

  const list = readLocalJson<AttendanceLog[]>(LS_LOGS_KEY, []);
  const updated = list.map((log) =>
    log.id === input.logId
      ? {
          ...log,
          date,
          punch_in_utc: input.punchInUtc,
          punch_out_utc: input.punchOutUtc,
          status: 'completed' as const,
          edited_by_admin: true,
          audit_trail: nextAuditTrail,
          updatedAt: nowUtc,
        }
      : log,
  );
  writeLocalJson(LS_LOGS_KEY, updated);
  emitLocalChange('logs');
}

// ---------------------------------------------------------------------------
// Calendar Overrides
// ---------------------------------------------------------------------------

export function subscribeCalendarOverrides(
  onData: (overrides: Record<string, DayType>) => void,
  onError?: (error: Error) => void,
): () => void {
  if (isFirebaseConfigured && db) {
    return onSnapshot(
      collection(db, CALENDAR_COLLECTION),
      (snapshot) => {
        const map: Record<string, DayType> = {};
        for (const docSnap of snapshot.docs) {
          const data = docSnap.data();
          const dayType = data.day_type === 'overtime' ? 'overtime' : 'working';
          const date = String(data.date ?? docSnap.id);
          map[date] = dayType;
        }
        onData(map);
      },
      (err) => onError?.(err),
    );
  }

  ensureLocalSyncListeners();
  const emit = () => {
    onData(readLocalJson<Record<string, DayType>>(LS_CALENDAR_KEY, {}));
  };
  localListeners.calendar.add(emit);
  emit();
  return () => {
    localListeners.calendar.delete(emit);
  };
}

export async function saveCalendarOverrides(
  changes: Record<string, DayType>,
  adminPin: string,
): Promise<void> {
  const entries = Object.entries(changes);
  if (entries.length === 0) return;
  const nowUtc = Date.now();

  if (isFirebaseConfigured && db) {
    const batch = writeBatch(db);
    for (const [date, dayType] of entries) {
      batch.set(doc(db, CALENDAR_COLLECTION, date), {
        date,
        day_type: dayType,
        updatedAt: nowUtc,
        adminPin,
      });
    }
    await batch.commit();
    return;
  }

  const current = readLocalJson<Record<string, DayType>>(LS_CALENDAR_KEY, {});
  const next = { ...current, ...changes };
  writeLocalJson(LS_CALENDAR_KEY, next);
  emitLocalChange('calendar');
}

// ---------------------------------------------------------------------------
// Global Default Settings
// ---------------------------------------------------------------------------

export function subscribeSettings(
  onData: (settings: AppSettings) => void,
  onError?: (error: Error) => void,
): () => void {
  if (isFirebaseConfigured && db) {
    const ref = doc(db, SETTINGS_COLLECTION, SETTINGS_CONFIG_ID);
    return onSnapshot(
      ref,
      (snapshot) => {
        if (!snapshot.exists()) {
          onData({
            hourlyRate: DEFAULT_HOURLY_RATE,
            overtimeMultiplier: DEFAULT_OVERTIME_MULTIPLIER,
            updatedAt: 0,
          });
          return;
        }
        const data = snapshot.data();
        const rawRate = Number(data.hourlyRate);
        const rawMult = Number(data.overtimeMultiplier);
        onData({
          hourlyRate:
            Number.isFinite(rawRate) && rawRate >= 0
              ? rawRate
              : DEFAULT_HOURLY_RATE,
          overtimeMultiplier:
            Number.isFinite(rawMult) && rawMult >= 0
              ? rawMult
              : DEFAULT_OVERTIME_MULTIPLIER,
          updatedAt: Number(data.updatedAt ?? 0),
        });
      },
      (err) => onError?.(err),
    );
  }

  ensureLocalSyncListeners();
  const emit = () => {
    const saved = readLocalJson<AppSettings | null>(LS_SETTINGS_KEY, null);
    if (!saved) {
      onData({
        hourlyRate: DEFAULT_HOURLY_RATE,
        overtimeMultiplier: DEFAULT_OVERTIME_MULTIPLIER,
        updatedAt: 0,
      });
      return;
    }
    onData({
      hourlyRate: Number.isFinite(saved.hourlyRate)
        ? saved.hourlyRate
        : DEFAULT_HOURLY_RATE,
      overtimeMultiplier: Number.isFinite(saved.overtimeMultiplier)
        ? saved.overtimeMultiplier
        : DEFAULT_OVERTIME_MULTIPLIER,
      updatedAt: Number(saved.updatedAt ?? 0),
    });
  };
  localListeners.settings.add(emit);
  emit();
  return () => {
    localListeners.settings.delete(emit);
  };
}

export async function updateSettings(input: {
  hourlyRate: number;
  overtimeMultiplier: number;
  adminPin: string;
}): Promise<void> {
  if (!Number.isFinite(input.hourlyRate) || input.hourlyRate < 0) {
    throw new Error('Hourly rate must be 0 or greater.');
  }
  if (
    !Number.isFinite(input.overtimeMultiplier) ||
    input.overtimeMultiplier < 0
  ) {
    throw new Error('Overtime multiplier must be 0 or greater.');
  }

  const nowUtc = Date.now();
  if (isFirebaseConfigured && db) {
    await setDoc(
      doc(db, SETTINGS_COLLECTION, SETTINGS_CONFIG_ID),
      {
        hourlyRate: input.hourlyRate,
        overtimeMultiplier: input.overtimeMultiplier,
        updatedAt: nowUtc,
        adminPin: input.adminPin,
      },
      { merge: true },
    );
    return;
  }

  writeLocalJson(LS_SETTINGS_KEY, {
    hourlyRate: input.hourlyRate,
    overtimeMultiplier: input.overtimeMultiplier,
    updatedAt: nowUtc,
  });
  emitLocalChange('settings');
}
