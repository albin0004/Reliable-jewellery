import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Camera,
  ImagePlus,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { EmployeeAvatar } from './EmployeeAvatar';
import { PhotoCropModal } from './PhotoCropModal';
import { computeEmployeeInitials } from '../lib/avatars';
import {
  PHOTO_ACCEPT_ATTRIBUTE,
  resolveSupportedImageMimeType,
} from '../lib/imageCrop';
import type { CroppedPhotoPayload, Employee } from '../types/overtime';

interface EmployeeManagerProps {
  employees: Employee[];
  defaultRate: number;
  defaultMultiplier: number;
  onAdd: (input: {
    name: string;
    regularHourlyRate: number;
    overtimeMultiplier: number;
    photo?: CroppedPhotoPayload;
  }) => Promise<void>;
  onUpdate: (input: {
    id: string;
    name: string;
    regularHourlyRate: number;
    overtimeMultiplier: number;
    photoAction?:
      | { type: 'replace'; photo: CroppedPhotoPayload }
      | { type: 'remove' };
  }) => Promise<void>;
  onSetPhoto: (id: string, photo: CroppedPhotoPayload) => Promise<void>;
  onRemovePhoto: (id: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}

interface StagedPhoto {
  payload: CroppedPhotoPayload;
  previewUrl: string;
}

type EditPhotoState =
  | { kind: 'unchanged' }
  | { kind: 'replace'; payload: CroppedPhotoPayload; previewUrl: string }
  | { kind: 'remove' };

type CropSession =
  | { mode: 'new'; file: File; title: string }
  | { mode: 'edit-modal'; file: File; title: string }
  | { mode: 'direct'; employeeId: string; file: File; title: string };

export function EmployeeManager({
  employees,
  defaultRate,
  onAdd,
  onUpdate,
  onSetPhoto,
  onRemovePhoto,
  onRemove,
}: EmployeeManagerProps) {
  const [newName, setNewName] = useState('');
  const [newRate, setNewRate] = useState(String(defaultRate));
  const [stagedNewPhoto, setStagedNewPhoto] = useState<StagedPhoto | null>(
    null,
  );
  const [adding, setAdding] = useState(false);

  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [editName, setEditName] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editPhotoState, setEditPhotoState] = useState<EditPhotoState>({
    kind: 'unchanged',
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [editModalError, setEditModalError] = useState<string | null>(null);

  const [avatarMenuId, setAvatarMenuId] = useState<string | null>(null);
  const [busyPhotoId, setBusyPhotoId] = useState<string | null>(null);
  const [cropSession, setCropSession] = useState<CropSession | null>(null);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const newPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const editPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const directPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const directTargetEmployeeRef = useRef<Employee | null>(null);
  const stagedNewUrlRef = useRef<string | null>(null);
  const editPreviewUrlRef = useRef<string | null>(null);

  stagedNewUrlRef.current = stagedNewPhoto?.previewUrl ?? null;
  editPreviewUrlRef.current =
    editPhotoState.kind === 'replace' ? editPhotoState.previewUrl : null;

  useEffect(() => {
    return () => {
      if (stagedNewUrlRef.current) {
        URL.revokeObjectURL(stagedNewUrlRef.current);
      }
      if (editPreviewUrlRef.current) {
        URL.revokeObjectURL(editPreviewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!avatarMenuId) return;
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-avatar-menu-root="true"]')) return;
      setAvatarMenuId(null);
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setAvatarMenuId(null);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [avatarMenuId]);

  const activeEmployees = useMemo(
    () => employees.filter((emp) => emp.active !== false),
    [employees],
  );

  const initialsMap = useMemo(
    () => computeEmployeeInitials(activeEmployees),
    [activeEmployees],
  );

  const newEmployeePreviewInitials = useMemo(() => {
    const trimmed = newName.trim();
    if (!trimmed) return '?';
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
    }
    return parts[0].charAt(0).toUpperCase();
  }, [newName]);

  function clearStagedNewPhoto() {
    if (stagedNewPhoto) {
      URL.revokeObjectURL(stagedNewPhoto.previewUrl);
    }
    setStagedNewPhoto(null);
  }

  function clearEditPreviewUrl(state: EditPhotoState) {
    if (state.kind === 'replace') {
      URL.revokeObjectURL(state.previewUrl);
    }
  }

  function closeEditModal() {
    if (savingEdit) return;
    clearEditPreviewUrl(editPhotoState);
    setEditPhotoState({ kind: 'unchanged' });
    setEditModalError(null);
    setEditingEmployee(null);
  }

  function validateAndStartCrop(
    file: File | undefined,
    sessionBuilder: (validFile: File) => CropSession,
    onInvalid: (message: string) => void,
  ) {
    if (!file) return;
    if (!resolveSupportedImageMimeType(file)) {
      onInvalid('Unsupported image format. Please choose a JPG, PNG, or WebP file.');
      return;
    }
    setCropSession(sessionBuilder(file));
  }

  function handleNewPhotoSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    setError(null);
    validateAndStartCrop(
      file,
      (validFile) => ({
        mode: 'new',
        file: validFile,
        title: 'Crop Profile Photo',
      }),
      (msg) => setError(msg),
    );
  }

  function handleEditModalPhotoSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    setEditModalError(null);
    if (!editingEmployee) return;
    validateAndStartCrop(
      file,
      (validFile) => ({
        mode: 'edit-modal',
        file: validFile,
        title: `Crop Photo — ${editingEmployee.name}`,
      }),
      (msg) => setEditModalError(msg),
    );
  }

  function handleDirectPhotoSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetEmp = directTargetEmployeeRef.current;
    directTargetEmployeeRef.current = null;
    if (!targetEmp) return;
    setError(null);
    validateAndStartCrop(
      file,
      (validFile) => ({
        mode: 'direct',
        employeeId: targetEmp.id,
        file: validFile,
        title: `Crop Photo — ${targetEmp.name}`,
      }),
      (msg) => setError(msg),
    );
  }

  async function handleCropApply(payload: CroppedPhotoPayload) {
    if (!cropSession) return;

    if (cropSession.mode === 'new') {
      if (stagedNewPhoto) {
        URL.revokeObjectURL(stagedNewPhoto.previewUrl);
      }
      const previewUrl = URL.createObjectURL(payload.blob);
      setStagedNewPhoto({ payload, previewUrl });
      setCropSession(null);
      return;
    }

    if (cropSession.mode === 'edit-modal') {
      clearEditPreviewUrl(editPhotoState);
      const previewUrl = URL.createObjectURL(payload.blob);
      setEditPhotoState({ kind: 'replace', payload, previewUrl });
      setCropSession(null);
      return;
    }

    const empId = cropSession.employeeId;
    setBusyPhotoId(empId);
    setError(null);
    try {
      await onSetPhoto(empId, payload);
      setCropSession(null);
    } finally {
      setBusyPhotoId(null);
    }
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || adding) return;

    const rate = Number(newRate);
    if (!Number.isFinite(rate) || rate < 0) {
      setError('Enter a valid hourly rate');
      return;
    }

    setAdding(true);
    setError(null);
    try {
      await onAdd({
        name: trimmed,
        regularHourlyRate: rate,
        overtimeMultiplier: 1,
        photo: stagedNewPhoto?.payload,
      });
      setNewName('');
      clearStagedNewPhoto();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add employee');
    } finally {
      setAdding(false);
    }
  }

  function openEditModal(emp: Employee) {
    clearEditPreviewUrl(editPhotoState);
    setEditingEmployee(emp);
    setEditName(emp.name);
    setEditRate(String(emp.regularHourlyRate));
    setEditPhotoState({ kind: 'unchanged' });
    setEditModalError(null);
    setConfirmRemoveId(null);
    setAvatarMenuId(null);
  }

  async function handleSaveEditModal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingEmployee || savingEdit) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditModalError('Employee name is required.');
      return;
    }
    const rate = Number(editRate);
    if (!Number.isFinite(rate) || rate < 0) {
      setEditModalError('Enter a valid hourly rate.');
      return;
    }

    setSavingEdit(true);
    setEditModalError(null);
    try {
      let photoAction:
        | { type: 'replace'; photo: CroppedPhotoPayload }
        | { type: 'remove' }
        | undefined;
      if (editPhotoState.kind === 'replace') {
        photoAction = { type: 'replace', photo: editPhotoState.payload };
      } else if (editPhotoState.kind === 'remove') {
        photoAction = { type: 'remove' };
      }

      await onUpdate({
        id: editingEmployee.id,
        name: trimmed,
        regularHourlyRate: rate,
        overtimeMultiplier: 1,
        photoAction,
      });
      clearEditPreviewUrl(editPhotoState);
      setEditPhotoState({ kind: 'unchanged' });
      setEditingEmployee(null);
    } catch (err) {
      setEditModalError(
        err instanceof Error ? err.message : 'Failed to update employee',
      );
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDirectRemovePhoto(emp: Employee) {
    if (busyPhotoId) return;
    setAvatarMenuId(null);
    setBusyPhotoId(emp.id);
    setError(null);
    try {
      await onRemovePhoto(emp.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to remove profile photo',
      );
    } finally {
      setBusyPhotoId(null);
    }
  }

  async function handleRemove(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      await onRemove(id);
      setConfirmRemoveId(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete employee',
      );
    } finally {
      setDeletingId(null);
    }
  }

  function startDirectPhotoPicker(emp: Employee) {
    setAvatarMenuId(null);
    directTargetEmployeeRef.current = emp;
    directPhotoInputRef.current?.click();
  }

  const editModalHasVisiblePhoto = Boolean(
    editingEmployee &&
      (editPhotoState.kind === 'replace' ||
        (editPhotoState.kind === 'unchanged' && editingEmployee.hasPhoto)),
  );

  return (
    <div className="space-y-4">
      <input
        ref={newPhotoInputRef}
        type="file"
        accept={PHOTO_ACCEPT_ATTRIBUTE}
        onChange={handleNewPhotoSelect}
        className="hidden"
      />
      <input
        ref={editPhotoInputRef}
        type="file"
        accept={PHOTO_ACCEPT_ATTRIBUTE}
        onChange={handleEditModalPhotoSelect}
        className="hidden"
      />
      <input
        ref={directPhotoInputRef}
        type="file"
        accept={PHOTO_ACCEPT_ATTRIBUTE}
        onChange={handleDirectPhotoSelect}
        className="hidden"
      />

      <form
        onSubmit={handleAdd}
        className="grid grid-cols-1 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-[auto_minmax(0,1fr)_120px_auto]"
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label={
              stagedNewPhoto
                ? 'Change staged profile photo'
                : 'Upload optional profile photo'
            }
            onClick={() => newPhotoInputRef.current?.click()}
            className="group relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 bg-slate-50 text-slate-500 transition hover:border-slate-900 hover:bg-slate-100 hover:text-slate-900"
          >
            {stagedNewPhoto ? (
              <>
                <EmployeeAvatar
                  initials={newEmployeePreviewInitials}
                  seed={newName || 'new'}
                  photoUrl={stagedNewPhoto.previewUrl}
                  alt="New employee preview"
                  size="md"
                />
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-slate-900/50 text-white opacity-0 transition group-hover:opacity-100">
                  <Camera className="h-4 w-4" />
                </span>
              </>
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
          </button>

          <div className="flex flex-col items-start">
            <button
              type="button"
              onClick={() => newPhotoInputRef.current?.click()}
              className="text-xs font-semibold text-slate-700 transition hover:text-slate-900"
            >
              {stagedNewPhoto ? 'Change Photo' : 'Profile Photo'}
            </button>
            {stagedNewPhoto ? (
              <button
                type="button"
                onClick={clearStagedNewPhoto}
                className="text-[11px] font-medium text-rose-600 transition hover:text-rose-700"
              >
                Remove
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">Optional</span>
            )}
          </div>
        </div>

        <input
          type="text"
          value={newName}
          onChange={(e) => {
            setNewName(e.target.value);
            setError(null);
          }}
          placeholder="Employee name"
          required
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
        />
        <input
          type="number"
          step="any"
          min="0"
          aria-label="Hourly Rate"
          value={newRate}
          onChange={(e) => setNewRate(e.target.value)}
          placeholder="Rate/hr"
          className="tabular-nums h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-slate-900"
        />
        <button
          type="submit"
          disabled={adding || !newName.trim()}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          <span>{adding ? 'Adding...' : 'Add'}</span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700"
        >
          {error}
        </div>
      )}

      {activeEmployees.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-medium text-slate-500">
          No employees
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-xs">
          {activeEmployees.map((emp) => {
            const initials = initialsMap.get(emp.id) ?? '?';
            const isConfirmingRemove = confirmRemoveId === emp.id;
            const isPhotoMenuOpen = avatarMenuId === emp.id;
            const isPhotoBusy = busyPhotoId === emp.id;

            return (
              <li
                key={emp.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div
                    className="relative shrink-0"
                    data-avatar-menu-root="true"
                  >
                    <button
                      type="button"
                      disabled={isPhotoBusy}
                      aria-label={`Edit photo for ${emp.name}`}
                      title={
                        emp.hasPhoto
                          ? 'Change or remove profile photo'
                          : 'Upload profile photo'
                      }
                      onClick={() => {
                        if (emp.hasPhoto) {
                          setAvatarMenuId(isPhotoMenuOpen ? null : emp.id);
                        } else {
                          startDirectPhotoPicker(emp);
                        }
                      }}
                      className="group relative inline-flex rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-60"
                    >
                      <EmployeeAvatar
                        initials={initials}
                        seed={emp.id}
                        employeeId={emp.id}
                        hasPhoto={emp.hasPhoto}
                        photoUpdatedAt={emp.photoUpdatedAt}
                        alt={emp.name}
                        size="md"
                      />
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-slate-900/55 text-white opacity-0 transition group-hover:opacity-100">
                        <Camera className="h-4 w-4" />
                      </span>
                    </button>

                    {isPhotoMenuOpen && (
                      <div className="absolute top-12 left-0 z-30 w-40 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                        <button
                          type="button"
                          onClick={() => startDirectPhotoPicker(emp)}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>Replace Photo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDirectRemovePhoto(emp)}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove Photo</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {emp.name}
                    </div>
                    <div className="tabular-nums text-xs text-slate-500">
                      Rate: {emp.regularHourlyRate}/hr
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {isConfirmingRemove ? (
                    <>
                      <button
                        type="button"
                        disabled={deletingId === emp.id}
                        onClick={() => void handleRemove(emp.id)}
                        className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {deletingId === emp.id
                          ? 'Deleting...'
                          : 'Delete Permanently'}
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === emp.id}
                        onClick={() => setConfirmRemoveId(null)}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-label={`Edit ${emp.name}`}
                        onClick={() => openEditModal(emp)}
                        className="inline-flex rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${emp.name}`}
                        onClick={() => {
                          setConfirmRemoveId(emp.id);
                          setAvatarMenuId(null);
                        }}
                        className="inline-flex rounded-lg p-2 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editingEmployee && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Edit Employee — ${editingEmployee.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleSaveEditModal}
            className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                Edit Employee
              </h2>
              <button
                type="button"
                aria-label="Close edit modal"
                disabled={savingEdit}
                onClick={closeEditModal}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                disabled={savingEdit}
                aria-label="Upload or replace employee photo"
                onClick={() => editPhotoInputRef.current?.click()}
                className="group relative inline-flex rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
              >
                <EmployeeAvatar
                  initials={initialsMap.get(editingEmployee.id) ?? '?'}
                  seed={editingEmployee.id}
                  employeeId={
                    editPhotoState.kind === 'unchanged'
                      ? editingEmployee.id
                      : undefined
                  }
                  hasPhoto={
                    editPhotoState.kind === 'unchanged'
                      ? editingEmployee.hasPhoto
                      : undefined
                  }
                  photoUpdatedAt={
                    editPhotoState.kind === 'unchanged'
                      ? editingEmployee.photoUpdatedAt
                      : undefined
                  }
                  photoUrl={
                    editPhotoState.kind === 'replace'
                      ? editPhotoState.previewUrl
                      : editPhotoState.kind === 'remove'
                        ? null
                        : undefined
                  }
                  alt={editingEmployee.name}
                  size="xl"
                />
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-slate-900/50 text-white opacity-0 transition group-hover:opacity-100">
                  <Camera className="h-5 w-5" />
                </span>
              </button>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => editPhotoInputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    {editModalHasVisiblePhoto ? 'Replace Photo' : 'Upload Photo'}
                  </span>
                </button>
                {editModalHasVisiblePhoto && (
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => {
                      clearEditPreviewUrl(editPhotoState);
                      setEditPhotoState({ kind: 'remove' });
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove Photo</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="edit-employee-name"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Employee Name
                </label>
                <input
                  id="edit-employee-name"
                  type="text"
                  required
                  autoFocus
                  value={editName}
                  onChange={(e) => {
                    setEditName(e.target.value);
                    setEditModalError(null);
                  }}
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-employee-rate"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Hourly Rate (per hr)
                </label>
                <input
                  id="edit-employee-rate"
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={editRate}
                  onChange={(e) => {
                    setEditRate(e.target.value);
                    setEditModalError(null);
                  }}
                  className="tabular-nums h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>

            {editModalError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {editModalError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingEdit}
                onClick={closeEditModal}
                className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-10 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {cropSession && (
        <PhotoCropModal
          file={cropSession.file}
          title={cropSession.title}
          onCancel={() => setCropSession(null)}
          onApply={handleCropApply}
        />
      )}
    </div>
  );
}
