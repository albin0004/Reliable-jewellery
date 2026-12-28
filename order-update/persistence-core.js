/**
 * Order Updates — Hardened Persistence, Validation, Concurrency & Recovery Core
 * ==============================================================================
 * Shared, dependency-free module loaded by both the browser app (index.html)
 * and the automated Node.js test suite (order-update/tests/order-update.test.js).
 *
 * Guarantees:
 * 1. Exact decimal arithmetic via BigInt scaled addition.
 * 2. Strict schema validation & sanitization for sheets, rows, and backup files.
 * 3. Startup & destructive-write guardrails (blocks writes before initial snapshot
 *    is loaded, blocks silent overwrites of non-empty data with empty defaults).
 * 4. Optimistic concurrency control (OCC) using monotonic updatedAt + revision.
 * 5. Soft deletes (deleted_at / archived_at), immutable version history, and audit log.
 * 6. Row-ID keyed update buffering (never index-corrupting across concurrent reorders).
 * 7. Rolling checksummed local recovery vault with QuotaExceededError handling.
 * 8. Spreadsheet (TSV/CSV) round-trip fidelity checks & snapshot reconciliation.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.OrderPersistenceCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const BASE_DATA_FIELDS = ['details', 'weight1', 'weight2', 'date', 'name', 'conNo'];
  const EXTRA_COLUMN_SLOTS = ['extraCol1', 'extraCol2', 'extraCol3', 'extraCol4'];
  const MAX_CUSTOM_COLUMNS = 4;
  const VALID_COLORS = ['none', 'amber', 'emerald', 'rose', 'peach', 'magenta', 'lime'];
  const LEGACY_COLOR_MAP = { sky: 'emerald', violet: 'magenta', slate: 'peach' };
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB strict upload limit
  const MAX_SHEET_NAME_LEN = 80;
  const EXCEL_MAX_SHEET_NAME_LEN = 31;
  const MAX_COLUMN_LABEL_LEN = 60;
  const MAX_ROWS_PER_SHEET = 10000;
  const MAX_SHEETS_PER_WORKBOOK = 200;
  const RECOVERY_VAULT_KEY = 'orderUpdateRecoveryVault_v1';
  const MAX_VAULT_SNAPSHOTS = 12;
  const MAX_ARCHIVE_VERSIONS = 40;
  const MAX_AUDIT_ENTRIES = 200;
  const DESTRUCTIVE_RESET_FLAG = 'ALLOW_DESTRUCTIVE_RESET';

  const FIELD_MAX_LENGTHS = Object.freeze({
    details: 500,
    weight1: 30,
    weight2: 30,
    date: 30,
    name: 100,
    conNo: 50,
    extraCol1: 500,
    extraCol2: 500,
    extraCol3: 500,
    extraCol4: 500
  });

  /* --------------------------------------------------------------------------
     Typed Error Classes
     -------------------------------------------------------------------------- */
  class PersistenceGuardError extends Error {
    constructor(code, message, details = null) {
      super(message);
      this.name = 'PersistenceGuardError';
      this.code = code;
      this.details = details;
    }
  }

  class ConflictError extends PersistenceGuardError {
    constructor(message, details = null) {
      super('CONFLICT', message, details);
      this.name = 'ConflictError';
    }
  }

  class ValidationError extends PersistenceGuardError {
    constructor(message, details = null) {
      super('VALIDATION_ERROR', message, details);
      this.name = 'ValidationError';
    }
  }

  /* --------------------------------------------------------------------------
     1. Exact Decimal Arithmetic (BigInt scaled addition)
     -------------------------------------------------------------------------- */
  const ExactMath = {
    sanitizeNumericString(raw) {
      if (raw === null || raw === undefined) return '';
      const str = String(raw).trim().replace(/,/g, '');
      if (!str) return '';
      const match = str.match(/^[+-]?(?:\d+\.?\d*|\.\d+)$/);
      return match ? str : '';
    },

    sum(values) {
      const list = Array.isArray(values) ? values : [];
      const validParts = [];
      let maxDecimals = 0;

      for (let i = 0; i < list.length; i++) {
        const clean = this.sanitizeNumericString(list[i]);
        if (!clean) continue;

        let sign = 1n;
        let normalized = clean;
        if (normalized.startsWith('-')) {
          sign = -1n;
          normalized = normalized.slice(1);
        } else if (normalized.startsWith('+')) {
          normalized = normalized.slice(1);
        }

        const dotIndex = normalized.indexOf('.');
        const intStr = dotIndex !== -1 ? (normalized.slice(0, dotIndex) || '0') : normalized;
        const fracStr = dotIndex !== -1 ? normalized.slice(dotIndex + 1) : '';

        if (fracStr.length > maxDecimals) maxDecimals = fracStr.length;
        validParts.push({ sign, intStr: intStr || '0', fracStr });
      }

      if (validParts.length === 0) return '0';

      let totalScaled = 0n;
      for (let i = 0; i < validParts.length; i++) {
        const item = validParts[i];
        const combinedStr = item.intStr + item.fracStr.padEnd(maxDecimals, '0');
        totalScaled += BigInt(combinedStr || '0') * item.sign;
      }

      if (totalScaled === 0n) return '0';
      const isNegative = totalScaled < 0n;
      const absStr = (isNegative ? -totalScaled : totalScaled).toString().padStart(maxDecimals + 1, '0');

      if (maxDecimals === 0) return (isNegative ? '-' : '') + absStr;

      const intOut = absStr.slice(0, absStr.length - maxDecimals) || '0';
      const fracOut = absStr.slice(absStr.length - maxDecimals).replace(/0+$/, '');
      return (isNegative ? '-' : '') + (fracOut ? `${intOut}.${fracOut}` : intOut);
    }
  };

  /* --------------------------------------------------------------------------
     2. Checksum Utility (SHA-256 via WebCrypto or Node crypto, deterministic fallback)
     -------------------------------------------------------------------------- */
  async function sha256(text) {
    const normalized = String(text ?? '');
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
      try {
        const buf = new TextEncoder().encode(normalized);
        const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', buf);
        return Array.from(new Uint8Array(hashBuf))
          .map(b => b.toString(16).padStart(2, '0'))
          .join('');
      } catch (_) {}
    }
    if (typeof require === 'function') {
      try {
        const nodeCrypto = require('crypto');
        return nodeCrypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
      } catch (_) {}
    }
    // Deterministic non-crypto fallback for constrained environments
    let h = 2166136261 >>> 0;
    for (let i = 0; i < normalized.length; i++) {
      h = Math.imul(h ^ normalized.charCodeAt(i), 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') {
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
      return '[' + value.map(stableStringify).join(',') + ']';
    }
    const keys = Object.keys(value).sort();
    const parts = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (value[k] === undefined) continue;
      parts.push(JSON.stringify(k) + ':' + stableStringify(value[k]));
    }
    return '{' + parts.join(',') + '}';
  }

  /* --------------------------------------------------------------------------
     3. Sanitization & Formula-Injection Protection
     -------------------------------------------------------------------------- */
  const Sanitizer = {
    stripControlChars(str) {
      if (!str) return '';
      return String(str)
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFD]/g, '');
    },

    stripScriptTags(str) {
      if (!str) return '';
      const input = String(str);
      // Deterministic non-regex scanner: strips <script ...>...</script ...> blocks
      // including nested tags, uppercase variants, and whitespace before ">".
      let current = input;
      let prev = '';
      while (current !== prev) {
        prev = current;
        const lower = current.toLowerCase();
        const startIdx = lower.indexOf('<script');
        if (startIdx === -1) break;
        const nextChar = lower[startIdx + 7];
        if (nextChar !== undefined && nextChar !== '>' && !/\s/.test(nextChar) && nextChar !== '/') {
          // Not actually a <script tag (e.g., "<scripted"), advance past it safely
          const before = current.slice(0, startIdx + 7);
          const after = this.stripScriptTags(current.slice(startIdx + 7));
          return before + after;
        }
        const closeStart = lower.indexOf('</script', startIdx);
        if (closeStart !== -1) {
          const closeEnd = current.indexOf('>', closeStart);
          if (closeEnd !== -1) {
            current = current.slice(0, startIdx) + current.slice(closeEnd + 1);
            continue;
          }
        }
        // Unclosed <script tag: drop the opening tag token so no active tag remains
        const openEnd = current.indexOf('>', startIdx);
        if (openEnd !== -1) {
          current = current.slice(0, startIdx) + current.slice(openEnd + 1);
        } else {
          current = current.slice(0, startIdx);
        }
      }
      return current;
    },

    sanitizeText(raw, maxLength = 500) {
      if (raw === null || raw === undefined) return '';
      let clean = this.stripScriptTags(this.stripControlChars(String(raw))).trim();
      if (maxLength && clean.length > maxLength) clean = clean.slice(0, maxLength);
      return clean;
    },

    sanitizeSheetName(raw) {
      const clean = this.sanitizeText(raw, MAX_SHEET_NAME_LEN);
      return clean || 'Untitled Sheet';
    },

    sanitizeColumnLabel(raw, fallback = 'COL') {
      const clean = this.sanitizeText(raw, MAX_COLUMN_LABEL_LEN);
      return clean || fallback;
    },

    isFormulaRisk(raw) {
      if (typeof raw !== 'string' || !raw) return false;
      const trimmed = raw.trimStart();
      if (!trimmed) return false;
      // Preserve signed numeric weights like "-12.5" or "+3.2"
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return false;
      return /^[=+\-@\t\r]/.test(trimmed);
    },

    neutralizeFormulaForExport(raw) {
      const str = String(raw ?? '');
      return this.isFormulaRisk(str) ? `'${str}` : str;
    }
  };

  /* --------------------------------------------------------------------------
     4. Workbook Helpers & Strict Schema Validation
     -------------------------------------------------------------------------- */
  function isRowEmpty(row) {
    if (!row || typeof row !== 'object') return true;
    if (row.color && row.color !== 'none') return false;
    const fields = BASE_DATA_FIELDS.concat(EXTRA_COLUMN_SLOTS);
    return fields.every(f => String(row[f] ?? '').trim() === '');
  }

  function countNonEmptyRows(sheet) {
    if (!sheet || !Array.isArray(sheet.rows)) return 0;
    let count = 0;
    for (let i = 0; i < sheet.rows.length; i++) {
      if (!isRowEmpty(sheet.rows[i])) count++;
    }
    return count;
  }

  function summarizeWorkbook(state) {
    const linkedIds = Object.keys((state && state.sheets) || {});
    const unlinkedIds = Object.keys((state && state.unlinkedSheets) || {});
    let totalRows = 0;
    let nonEmptyRows = 0;
    const allIds = [];

    for (const id of linkedIds) {
      allIds.push(id);
      const sheet = state.sheets[id];
      totalRows += Array.isArray(sheet?.rows) ? sheet.rows.length : 0;
      nonEmptyRows += countNonEmptyRows(sheet);
    }
    for (const id of unlinkedIds) {
      allIds.push(id);
      const sheet = state.unlinkedSheets[id];
      totalRows += Array.isArray(sheet?.rows) ? sheet.rows.length : 0;
      nonEmptyRows += countNonEmptyRows(sheet);
    }

    return {
      linkedSheetCount: linkedIds.length,
      unlinkedSheetCount: unlinkedIds.length,
      totalSheetCount: linkedIds.length + unlinkedIds.length,
      totalRows,
      nonEmptyRows,
      sheetIds: allIds.sort(),
      updatedAt: Number(state?.updatedAt || 0),
      revision: Number(state?.revision || 0)
    };
  }

  function isLikelyBlankDefaultState(state) {
    const s = summarizeWorkbook(state);
    return s.nonEmptyRows === 0 && s.linkedSheetCount <= 1 && s.unlinkedSheetCount <= 1;
  }

  function validateUploadFileMeta(fileMeta, allowedExtensions = ['.json', '.csv', '.tsv', '.txt']) {
    if (!fileMeta || typeof fileMeta !== 'object') {
      throw new ValidationError('No file provided.');
    }
    const name = String(fileMeta.name || '').trim();
    const size = Number(fileMeta.size || 0);
    if (!name) {
      throw new ValidationError('Uploaded file is missing a filename.');
    }
    const lower = name.toLowerCase();
    const extOk = allowedExtensions.some(ext => lower.endsWith(ext));
    if (!extOk) {
      throw new ValidationError(`Unsupported file type. Allowed: ${allowedExtensions.join(', ')}`);
    }
    if (!Number.isFinite(size) || size <= 0) {
      throw new ValidationError('Uploaded file is empty.');
    }
    if (size > MAX_UPLOAD_BYTES) {
      throw new ValidationError(`File exceeds maximum allowed size (${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB).`);
    }
    return true;
  }

  function validateRowSchema(row, index = 0) {
    const errors = [];
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      return [`Row ${index + 1}: must be an object`];
    }
    if (typeof row.id !== 'string' || !row.id.trim() || row.id.length > 100) {
      errors.push(`Row ${index + 1}: missing or invalid id`);
    }
    for (const field of ['details', 'weight1', 'weight2', 'date', 'name', 'conNo']) {
      const val = row[field];
      if (typeof val !== 'string') {
        errors.push(`Row ${index + 1}.${field}: must be a string`);
      } else if (val.length > FIELD_MAX_LENGTHS[field]) {
        errors.push(`Row ${index + 1}.${field}: exceeds max length ${FIELD_MAX_LENGTHS[field]}`);
      }
    }
    for (const wField of ['weight1', 'weight2']) {
      const val = row[wField];
      if (typeof val === 'string' && val !== '' && !/^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(val)) {
        errors.push(`Row ${index + 1}.${wField}: invalid numeric format "${val}"`);
      }
    }
    for (const extra of EXTRA_COLUMN_SLOTS) {
      if (row[extra] !== undefined && (typeof row[extra] !== 'string' || row[extra].length > FIELD_MAX_LENGTHS[extra])) {
        errors.push(`Row ${index + 1}.${extra}: invalid string or exceeds max length`);
      }
    }
    if (typeof row.color !== 'string' || !VALID_COLORS.includes(row.color)) {
      errors.push(`Row ${index + 1}.color: invalid color "${row.color}"`);
    }
    return errors;
  }

  function validateWorkbookState(state) {
    const errors = [];
    const warnings = [];

    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      return { valid: false, errors: ['Workbook payload must be a JSON object.'], warnings };
    }
    if (!state.sheets || typeof state.sheets !== 'object' || Array.isArray(state.sheets)) {
      errors.push('Missing required "sheets" map.');
    }

    const linkedIds = Object.keys(state.sheets || {});
    const unlinkedIds = Object.keys(state.unlinkedSheets || {});
    if (linkedIds.length + unlinkedIds.length > MAX_SHEETS_PER_WORKBOOK) {
      errors.push(`Workbook exceeds max allowed sheet count (${MAX_SHEETS_PER_WORKBOOK}).`);
    }

    const seenSheetNames = new Map();
    const checkSheetMap = (map, label) => {
      if (!map || typeof map !== 'object') return;
      for (const [sheetId, sheet] of Object.entries(map)) {
        if (!sheet || typeof sheet !== 'object') {
          errors.push(`${label}[${sheetId}]: invalid sheet object`);
          continue;
        }
        if (!sheet.metadata || typeof sheet.metadata !== 'object') {
          errors.push(`${label}[${sheetId}]: missing metadata`);
          continue;
        }
        const name = String(sheet.metadata.name || '');
        if (!name.trim() || name.length > MAX_SHEET_NAME_LEN) {
          errors.push(`${label}[${sheetId}].metadata.name: invalid length`);
        }
        if (name.length > EXCEL_MAX_SHEET_NAME_LEN) {
          warnings.push(`Sheet "${name}" exceeds Excel's 31-character tab limit (would be truncated on .xlsx export).`);
        }
        const key = `${label}:${name.trim().toLowerCase()}`;
        if (seenSheetNames.has(key)) {
          warnings.push(`Duplicate sheet name "${name}" in ${label}.`);
        }
        seenSheetNames.set(key, sheetId);

        const rows = Array.isArray(sheet.rows)
          ? sheet.rows
          : (sheet.rows && typeof sheet.rows === 'object' ? Object.values(sheet.rows) : null);
        if (!rows) {
          errors.push(`${label}[${sheetId}].rows: missing or invalid`);
          continue;
        }
        if (rows.length > MAX_ROWS_PER_SHEET) {
          errors.push(`${label}[${sheetId}].rows: exceeds max ${MAX_ROWS_PER_SHEET} rows`);
        }
        const rowIds = new Set();
        for (let i = 0; i < rows.length; i++) {
          const rowErrs = validateRowSchema(rows[i], i);
          rowErrs.forEach(e => errors.push(`${label}[${sheetId}] ${e}`));
          if (rows[i]?.id) {
            if (rowIds.has(rows[i].id)) {
              warnings.push(`${label}[${sheetId}]: duplicate row id "${rows[i].id}".`);
            }
            rowIds.add(rows[i].id);
          }
        }
      }
    };

    checkSheetMap(state.sheets, 'sheets');
    checkSheetMap(state.unlinkedSheets, 'unlinkedSheets');

    return { valid: errors.length === 0, errors, warnings };
  }

  /* --------------------------------------------------------------------------
     5. Startup / Production / Destructive-Write Guardrails & OCC
     -------------------------------------------------------------------------- */
  function isProductionHost(hostname) {
    const host = String(hostname || (typeof window !== 'undefined' ? window.location?.hostname : '') || '').toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return false;
    return true;
  }

  /**
   * Prevents writing to Firebase until initial snapshot is verified loaded,
   * and blocks accidental overwrites that shrink sheets or erase non-empty rows.
   */
  function assertSafeFullWrite({
    hasLoadedInitialSnapshot,
    currentRemoteState,
    nextState,
    allowDestructiveReset = false,
    confirmationFlag = '',
    isProduction = true
  }) {
    if (!hasLoadedInitialSnapshot) {
      throw new PersistenceGuardError(
        'SNAPSHOT_NOT_LOADED',
        'Write blocked: initial database snapshot has not finished loading yet.'
      );
    }

    const validation = validateWorkbookState(nextState);
    if (!validation.valid) {
      throw new ValidationError(
        `Write blocked: invalid workbook schema (${validation.errors[0]}).`,
        validation.errors
      );
    }

    if (currentRemoteState && typeof currentRemoteState === 'object') {
      const remoteSummary = summarizeWorkbook(currentRemoteState);
      const nextSummary = summarizeWorkbook(nextState);

      const isConfirmed = allowDestructiveReset === true && confirmationFlag === DESTRUCTIVE_RESET_FLAG;

      // Block silent wipe of non-empty remote data down to blank default state
      if (remoteSummary.nonEmptyRows > 0 && isLikelyBlankDefaultState(nextState) && !isConfirmed) {
        throw new PersistenceGuardError(
          'DESTRUCTIVE_WIPE_BLOCKED',
          `Destructive overwrite blocked: remote database has ${remoteSummary.nonEmptyRows} non-empty row(s) across ${remoteSummary.totalSheetCount} sheet(s), refusing to replace with blank default state.`
        );
      }

      // In production, block losing >50% of non-empty rows in a single full write without confirmation
      if (
        isProduction &&
        remoteSummary.nonEmptyRows >= 5 &&
        nextSummary.nonEmptyRows < Math.ceil(remoteSummary.nonEmptyRows * 0.5) &&
        !isConfirmed
      ) {
        throw new PersistenceGuardError(
          'BULK_DATA_LOSS_BLOCKED',
          `Bulk data reduction blocked (${remoteSummary.nonEmptyRows} -> ${nextSummary.nonEmptyRows} non-empty rows). Explicit confirmation flag "${DESTRUCTIVE_RESET_FLAG}" required.`
        );
      }
    }

    return true;
  }

  /**
   * Optimistic Concurrency Control check for incoming writes vs current remote state.
   */
  function checkConcurrency({ expectedUpdatedAt, expectedRevision, remoteState, clientId }) {
    if (!remoteState || typeof remoteState !== 'object') {
      return { ok: true };
    }
    const remoteTs = Number(remoteState.updatedAt || 0);
    const remoteRev = Number(remoteState.revision || 0);
    const expTs = Number(expectedUpdatedAt || 0);
    const expRev = Number(expectedRevision || 0);

    // If caller didn't supply a version, allow only when no newer write from another client exists
    if (expRev > 0 && remoteRev > 0 && remoteRev !== expRev) {
      return {
        ok: false,
        reason: 'revision-mismatch',
        remoteRev,
        expectedRev: expRev,
        remoteTs,
        remoteClient: remoteState.lastModifiedBy || 'unknown'
      };
    }

    if (
      expTs > 0 &&
      remoteTs > expTs &&
      remoteState.lastModifiedBy &&
      remoteState.lastModifiedBy !== clientId
    ) {
      return {
        ok: false,
        reason: 'stale-timestamp',
        remoteTs,
        expectedTs: expTs,
        remoteClient: remoteState.lastModifiedBy
      };
    }

    return { ok: true };
  }

  /**
   * Guard against applying stale remote snapshots over newer local state.
   */
  function shouldApplyRemoteSnapshot(remoteUpdatedAt, lastAppliedUpdatedAt, force = false) {
    if (force) return true;
    const remoteTs = Number(remoteUpdatedAt || 0);
    const localTs = Number(lastAppliedUpdatedAt || 0);
    if (localTs === 0) return true;
    if (remoteTs === 0) return false;
    return remoteTs > localTs;
  }

  /* --------------------------------------------------------------------------
     6. Row-ID Keyed Pending Update Buffer
        Replaces volatile index-based paths (rows/0/details) so concurrent
        reorders/deletes can NEVER write a keystroke into the wrong row.
     -------------------------------------------------------------------------- */
  function createRowKeyedBuffer() {
    const map = new Map(); // key: `${sheetId}::${rowId}::${field}` -> entry

    return {
      setCell(sheetId, isUnlinked, rowId, field, value, updatedAt = Date.now()) {
        const key = `${sheetId}::${rowId}::${field}`;
        map.set(key, { type: 'cell', sheetId, isUnlinked, rowId, field, value, updatedAt });
      },

      setMeta(sheetId, isUnlinked, metaPath, value, updatedAt = Date.now()) {
        const key = `${sheetId}::meta::${metaPath}`;
        map.set(key, { type: 'meta', sheetId, isUnlinked, metaPath, value, updatedAt });
      },

      size() {
        return map.size;
      },

      entries() {
        return Array.from(map.values());
      },

      /**
       * Resolves buffered edits against the latest rows array by stable rowId.
       * Returns { appliedCount, skippedEntries, updates }.
       */
      resolveIntoSheet(sheetId, currentRows, now = Date.now()) {
        const rowsCopy = Array.isArray(currentRows) ? currentRows.map(r => Object.assign({}, r)) : [];
        const idToIndex = new Map();
        rowsCopy.forEach((r, idx) => {
          if (r && r.id) idToIndex.set(r.id, idx);
        });

        let appliedCount = 0;
        const skippedEntries = [];

        for (const entry of map.values()) {
          if (entry.sheetId !== sheetId || entry.type !== 'cell') continue;
          const idx = idToIndex.get(entry.rowId);
          if (idx === undefined) {
            skippedEntries.push(entry);
            continue;
          }
          rowsCopy[idx][entry.field] = entry.value;
          appliedCount++;
        }

        return { rows: rowsCopy, appliedCount, skippedEntries, updatedAt: now };
      },

      clearForSheet(sheetId) {
        for (const [key, entry] of map.entries()) {
          if (entry.sheetId === sheetId) map.delete(key);
        }
      },

      clearAll() {
        map.clear();
      },

      restoreEntries(entries) {
        if (!Array.isArray(entries)) return;
        for (const entry of entries) {
          if (!entry) continue;
          const key = entry.type === 'meta'
            ? `${entry.sheetId}::meta::${entry.metaPath}`
            : `${entry.sheetId}::${entry.rowId}::${entry.field}`;
          if (!map.has(key)) map.set(key, entry);
        }
      }
    };
  }

  /* --------------------------------------------------------------------------
     7. Soft Delete, Immutable Version History & Audit Log Helpers
     -------------------------------------------------------------------------- */
  function buildArchiveContainer(existing) {
    const base = existing && typeof existing === 'object' ? JSON.parse(JSON.stringify(existing)) : {};
    if (!Array.isArray(base.deletedSheets)) base.deletedSheets = [];
    if (!Array.isArray(base.deletedRows)) base.deletedRows = [];
    if (!Array.isArray(base.sheetVersions)) base.sheetVersions = [];
    if (!Array.isArray(base.auditLog)) base.auditLog = [];
    return base;
  }

  function createAuditEvent({ action, actor, targetType, targetId, targetName, details = null, timestamp = Date.now() }) {
    return {
      id: `audit_${timestamp}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp,
      isoTime: new Date(timestamp).toISOString(),
      action: String(action || 'UNKNOWN'),
      actor: String(actor || 'anonymous'),
      targetType: String(targetType || 'workbook'),
      targetId: String(targetId || ''),
      targetName: Sanitizer.sanitizeText(targetName || '', 120),
      details: details && typeof details === 'object' ? details : null
    };
  }

  function appendAuditEvent(archive, event) {
    const next = buildArchiveContainer(archive);
    next.auditLog.push(event);
    if (next.auditLog.length > MAX_AUDIT_ENTRIES) {
      next.auditLog = next.auditLog.slice(next.auditLog.length - MAX_AUDIT_ENTRIES);
    }
    return next;
  }

  function recordSheetVersion(archive, { sheetId, isUnlinked, sheet, actor, reason, versionNumber = null, timestamp = Date.now() }) {
    const next = buildArchiveContainer(archive);
    const prevVersions = next.sheetVersions.filter(v => v.sheetId === sheetId);
    const version = versionNumber || (prevVersions.length > 0 ? Math.max(...prevVersions.map(v => v.version || 0)) + 1 : 1);
    const entry = {
      id: `ver_${sheetId}_v${version}_${timestamp}`,
      sheetId,
      isUnlinked: Boolean(isUnlinked),
      version,
      createdAt: timestamp,
      isoTime: new Date(timestamp).toISOString(),
      actor: String(actor || 'anonymous'),
      reason: Sanitizer.sanitizeText(reason || 'update', 120),
      rowCount: Array.isArray(sheet?.rows) ? sheet.rows.length : 0,
      snapshot: JSON.parse(JSON.stringify(sheet))
    };
    next.sheetVersions.push(entry);
    if (next.sheetVersions.length > MAX_ARCHIVE_VERSIONS) {
      next.sheetVersions = next.sheetVersions.slice(next.sheetVersions.length - MAX_ARCHIVE_VERSIONS);
    }
    return { archive: next, versionEntry: entry };
  }

  function softDeleteSheet(archive, { sheetId, isUnlinked, sheet, actor, reason = 'user-delete', timestamp = Date.now() }) {
    const next = buildArchiveContainer(archive);
    const record = {
      archiveId: `delsheet_${sheetId}_${timestamp}`,
      sheetId,
      isUnlinked: Boolean(isUnlinked),
      sheetName: sheet?.metadata?.name || sheetId,
      rowCount: Array.isArray(sheet?.rows) ? sheet.rows.length : 0,
      nonEmptyRows: countNonEmptyRows(sheet),
      deletedAt: timestamp,
      deletedAtIso: new Date(timestamp).toISOString(),
      archivedAt: timestamp,
      deletedBy: String(actor || 'anonymous'),
      reason: Sanitizer.sanitizeText(reason, 120),
      restoredAt: null,
      snapshot: JSON.parse(JSON.stringify(sheet))
    };
    next.deletedSheets.push(record);
    return appendAuditEvent(next, createAuditEvent({
      action: 'SHEET_SOFT_DELETE',
      actor,
      targetType: isUnlinked ? 'unlinkedSheet' : 'linkedSheet',
      targetId: sheetId,
      targetName: record.sheetName,
      details: { rowCount: record.rowCount, nonEmptyRows: record.nonEmptyRows, reason },
      timestamp
    }));
  }

  function restoreDeletedSheet(state, archive, archiveId, { actor, timestamp = Date.now() }) {
    const nextArchive = buildArchiveContainer(archive);
    const entry = nextArchive.deletedSheets.find(d => d.archiveId === archiveId);
    if (!entry) {
      throw new ValidationError('Archived sheet not found.');
    }
    if (entry.restoredAt) {
      throw new ValidationError('This archived sheet has already been restored.');
    }

    const nextState = JSON.parse(JSON.stringify(state));
    const mapKey = entry.isUnlinked ? 'unlinkedSheets' : 'sheets';
    const orderKey = entry.isUnlinked ? 'unlinkedSheetOrder' : 'sheetOrder';
    if (!nextState[mapKey]) nextState[mapKey] = {};
    if (!Array.isArray(nextState[orderKey])) nextState[orderKey] = [];

    let restoreId = entry.sheetId;
    if (nextState[mapKey][restoreId]) {
      restoreId = `${entry.sheetId}_restored_${timestamp}`;
    }

    const restoredSheet = JSON.parse(JSON.stringify(entry.snapshot));
    restoredSheet.metadata = restoredSheet.metadata || {};
    restoredSheet.metadata.id = restoreId;
    restoredSheet.metadata.order = nextState[orderKey].length;
    restoredSheet.metadata.updatedAt = timestamp;
    if (restoreId !== entry.sheetId) {
      restoredSheet.metadata.name = Sanitizer.sanitizeSheetName(`${restoredSheet.metadata.name} (Restored)`);
    }

    nextState[mapKey][restoreId] = restoredSheet;
    nextState[orderKey].push(restoreId);
    nextState.updatedAt = timestamp;

    entry.restoredAt = timestamp;
    const auditedArchive = appendAuditEvent(nextArchive, createAuditEvent({
      action: 'SHEET_RESTORE',
      actor,
      targetType: entry.isUnlinked ? 'unlinkedSheet' : 'linkedSheet',
      targetId: restoreId,
      targetName: restoredSheet.metadata.name,
      details: { archiveId, originalSheetId: entry.sheetId },
      timestamp
    }));

    return { state: nextState, archive: auditedArchive, restoredSheetId: restoreId };
  }

  function softDeleteRows(archive, { sheetId, sheetName, isUnlinked, rows, actor, reason = 'row-delete', timestamp = Date.now() }) {
    const next = buildArchiveContainer(archive);
    const list = Array.isArray(rows) ? rows : [];
    const batchId = `delrows_${sheetId}_${timestamp}`;
    const record = {
      archiveId: batchId,
      sheetId,
      sheetName: sheetName || sheetId,
      isUnlinked: Boolean(isUnlinked),
      rowCount: list.length,
      deletedAt: timestamp,
      deletedAtIso: new Date(timestamp).toISOString(),
      archivedAt: timestamp,
      deletedBy: String(actor || 'anonymous'),
      reason: Sanitizer.sanitizeText(reason, 120),
      restoredAt: null,
      rows: JSON.parse(JSON.stringify(list))
    };
    next.deletedRows.push(record);
    return appendAuditEvent(next, createAuditEvent({
      action: 'ROWS_SOFT_DELETE',
      actor,
      targetType: 'rows',
      targetId: sheetId,
      targetName: sheetName || sheetId,
      details: { archiveId: batchId, rowCount: list.length, reason },
      timestamp
    }));
  }

  function restoreDeletedRows(state, archive, archiveId, { actor, timestamp = Date.now() }) {
    const nextArchive = buildArchiveContainer(archive);
    const entry = nextArchive.deletedRows.find(d => d.archiveId === archiveId);
    if (!entry) throw new ValidationError('Archived rows not found.');
    if (entry.restoredAt) throw new ValidationError('These archived rows have already been restored.');

    const nextState = JSON.parse(JSON.stringify(state));
    const mapKey = entry.isUnlinked ? 'unlinkedSheets' : 'sheets';
    const targetSheet = nextState[mapKey]?.[entry.sheetId];
    if (!targetSheet) {
      throw new ValidationError(`Original sheet "${entry.sheetName}" no longer exists. Restore the sheet first.`);
    }

    const existingIds = new Set((targetSheet.rows || []).map(r => r.id));
    const restored = entry.rows.map(r => {
      const clone = JSON.parse(JSON.stringify(r));
      if (existingIds.has(clone.id)) {
        clone.id = `row_restored_${timestamp}_${Math.random().toString(36).slice(2, 7)}`;
      }
      existingIds.add(clone.id);
      return clone;
    });

    if (targetSheet.rows.length === 1 && isRowEmpty(targetSheet.rows[0])) {
      targetSheet.rows = restored;
    } else {
      targetSheet.rows.push(...restored);
    }
    targetSheet.metadata.updatedAt = timestamp;
    nextState.updatedAt = timestamp;
    entry.restoredAt = timestamp;

    const auditedArchive = appendAuditEvent(nextArchive, createAuditEvent({
      action: 'ROWS_RESTORE',
      actor,
      targetType: 'rows',
      targetId: entry.sheetId,
      targetName: targetSheet.metadata.name,
      details: { archiveId, rowCount: restored.length },
      timestamp
    }));

    return { state: nextState, archive: auditedArchive, restoredCount: restored.length };
  }

  /* --------------------------------------------------------------------------
     8. Automated Local Recovery Vault (checksummed ring buffer)
     -------------------------------------------------------------------------- */
  function createLocalRecoveryVault(storage, options = {}) {
    const vaultKey = options.key || RECOVERY_VAULT_KEY;
    const maxSnapshots = options.maxSnapshots || MAX_VAULT_SNAPSHOTS;

    function readRaw() {
      if (!storage || typeof storage.getItem !== 'function') return [];
      try {
        const text = storage.getItem(vaultKey);
        if (!text) return [];
        const parsed = JSON.parse(text);
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }

    function writeRaw(list) {
      if (!storage || typeof storage.setItem !== 'function') {
        return { ok: false, error: 'storage-unavailable' };
      }
      try {
        storage.setItem(vaultKey, JSON.stringify(list));
        return { ok: true, count: list.length };
      } catch (err) {
        // Attempt pruning older snapshots on QuotaExceededError
        if (list.length > 1) {
          let trimmed = list.slice(1);
          while (trimmed.length >= 1) {
            try {
              storage.setItem(vaultKey, JSON.stringify(trimmed));
              return { ok: true, count: trimmed.length, pruned: true };
            } catch (_) {
              trimmed = trimmed.slice(1);
            }
          }
        }
        return {
          ok: false,
          error: (err && err.name) || 'QuotaExceededError',
          message: (err && err.message) || 'Local recovery storage quota exceeded.'
        };
      }
    }

    return {
      async saveSnapshot(state, reason = 'auto', actor = 'client') {
        const validation = validateWorkbookState(state);
        if (!validation.valid) {
          return { ok: false, error: 'invalid-state', message: validation.errors[0] };
        }
        const timestamp = Date.now();
        const canonical = stableStringify(state);
        const checksum = await sha256(canonical);
        const summary = summarizeWorkbook(state);
        const list = readRaw();

        // Deduplicate identical consecutive snapshots
        if (list.length > 0 && list[list.length - 1].checksum === checksum) {
          return { ok: true, deduplicated: true, checksum, count: list.length };
        }

        const snapshotEntry = {
          id: `snap_${timestamp}_${checksum.slice(0, 8)}`,
          timestamp,
          isoTime: new Date(timestamp).toISOString(),
          reason,
          actor,
          checksum,
          summary,
          data: JSON.parse(JSON.stringify(state))
        };

        list.push(snapshotEntry);
        const bounded = list.length > maxSnapshots ? list.slice(list.length - maxSnapshots) : list;
        const result = writeRaw(bounded);
        return Object.assign({ id: snapshotEntry.id, checksum, summary }, result);
      },

      listSnapshots() {
        return readRaw().map(s => ({
          id: s.id,
          timestamp: s.timestamp,
          isoTime: s.isoTime,
          reason: s.reason,
          actor: s.actor,
          checksum: s.checksum,
          summary: s.summary
        })).reverse();
      },

      async loadAndVerifySnapshot(snapshotId) {
        const list = readRaw();
        const found = list.find(s => s.id === snapshotId);
        if (!found) {
          throw new ValidationError(`Recovery snapshot "${snapshotId}" not found.`);
        }
        const computed = await sha256(stableStringify(found.data));
        if (computed !== found.checksum) {
          throw new PersistenceGuardError(
            'CHECKSUM_MISMATCH',
            `Snapshot "${snapshotId}" failed SHA-256 integrity verification.`
          );
        }
        const validation = validateWorkbookState(found.data);
        if (!validation.valid) {
          throw new ValidationError(`Snapshot "${snapshotId}" failed schema validation.`, validation.errors);
        }
        return { entry: found, data: JSON.parse(JSON.stringify(found.data)), verified: true };
      },

      getBestNonEmptySnapshot() {
        const list = readRaw();
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i]?.summary?.nonEmptyRows > 0) return list[i];
        }
        return null;
      }
    };
  }

  /* --------------------------------------------------------------------------
     9. Snapshot Reconciliation & Spreadsheet (CSV/TSV) Round-Trip Engine
     -------------------------------------------------------------------------- */
  async function reconcileWorkbookSnapshot(state, expectedChecksum = null) {
    const validation = validateWorkbookState(state);
    const computedChecksum = await sha256(stableStringify(state));
    const report = {
      valid: validation.valid,
      checksumMatches: expectedChecksum ? computedChecksum === expectedChecksum : null,
      computedChecksum,
      expectedChecksum,
      errors: validation.errors.slice(),
      warnings: validation.warnings.slice(),
      orphanedOrderRefs: [],
      missingOrderRefs: [],
      duplicateRowIds: [],
      formulaRiskCells: [],
      dateFormatWarnings: [],
      sheetNameTruncationWarnings: [],
      linkedSheetCount: 0,
      unlinkedSheetCount: 0,
      totalRows: 0,
      nonEmptyRows: 0
    };

    if (!state || typeof state !== 'object') return report;

    const checkGroup = (map, order, label) => {
      const safeMap = map && typeof map === 'object' ? map : {};
      const safeOrder = Array.isArray(order) ? order : [];
      const orderSet = new Set(safeOrder);

      for (const id of safeOrder) {
        if (!safeMap[id]) {
          report.orphanedOrderRefs.push(`${label}:${id}`);
        }
      }
      for (const id of Object.keys(safeMap)) {
        if (!orderSet.has(id)) {
          report.missingOrderRefs.push(`${label}:${id}`);
        }
        const sheet = safeMap[id];
        if (!sheet) continue;
        if (label === 'linked') report.linkedSheetCount++;
        else report.unlinkedSheetCount++;

        const name = String(sheet.metadata?.name || '');
        if (name.length > EXCEL_MAX_SHEET_NAME_LEN) {
          report.sheetNameTruncationWarnings.push({ sheetId: id, name, length: name.length });
        }

        const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
        const seenRows = new Set();
        rows.forEach((row, idx) => {
          report.totalRows++;
          if (!isRowEmpty(row)) report.nonEmptyRows++;
          if (row?.id) {
            if (seenRows.has(row.id)) {
              report.duplicateRowIds.push({ sheetId: id, rowId: row.id, rowIndex: idx });
            }
            seenRows.add(row.id);
          }
          BASE_DATA_FIELDS.concat(EXTRA_COLUMN_SLOTS).forEach(field => {
            const val = row?.[field];
            if (typeof val === 'string' && Sanitizer.isFormulaRisk(val)) {
              report.formulaRiskCells.push({ sheetId: id, rowId: row.id, field, value: val });
            }
          });
          // Flag Excel serial dates (e.g., 45678) or ISO timezone shifts
          if (typeof row?.date === 'string' && /^\d{5}$/.test(row.date.trim())) {
            report.dateFormatWarnings.push({ sheetId: id, rowId: row.id, value: row.date });
          }
        });
      }
    };

    checkGroup(state.sheets, state.sheetOrder, 'linked');
    checkGroup(state.unlinkedSheets, state.unlinkedSheetOrder, 'unlinked');
    return report;
  }

  function escapeDelimitedCell(raw, delimiter, neutralizeFormulas = false) {
    let str = String(raw ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (neutralizeFormulas) {
      str = Sanitizer.neutralizeFormulaForExport(str);
    }
    const needsQuotes = str.includes(delimiter) || str.includes('"') || str.includes('\n');
    if (needsQuotes) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function serializeRowsToDelimited(rows, fields, options = {}) {
    const delimiter = options.delimiter || '\t';
    const includeHeader = Boolean(options.includeHeader);
    const headers = options.headers || fields;
    const neutralizeFormulas = Boolean(options.neutralizeFormulas);
    const lines = [];
    if (includeHeader) {
      lines.push(headers.map(h => escapeDelimitedCell(h, delimiter, false)).join(delimiter));
    }
    for (const row of (rows || [])) {
      lines.push(fields.map(f => escapeDelimitedCell(row[f] ?? '', delimiter, neutralizeFormulas)).join(delimiter));
    }
    return (options.includeBom ? '\uFEFF' : '') + lines.join('\r\n');
  }

  function parseDelimitedGrid(rawText, delimiter = '\t') {
    let text = String(rawText ?? '');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    text = text.replace(/(?:\r\n|\n|\r)$/, '');
    if (!text) return [];

    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;
    let atCellStart = true;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            currentCell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else if (ch === '\r') {
          currentCell += '\n';
          if (text[i + 1] === '\n') i++;
        } else {
          currentCell += ch;
        }
        continue;
      }

      if (atCellStart && ch === '"') {
        inQuotes = true;
        atCellStart = false;
        continue;
      }
      if (ch === delimiter) {
        currentRow.push(currentCell);
        currentCell = '';
        atCellStart = true;
        continue;
      }
      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        atCellStart = true;
        continue;
      }
      currentCell += ch;
      atCellStart = false;
    }

    currentRow.push(currentCell);
    rows.push(currentRow);

    if (inQuotes) {
      throw new ValidationError('Malformed spreadsheet data: unclosed quoted cell.');
    }

    while (rows.length > 1 && rows[rows.length - 1].every(c => c === '')) {
      rows.pop();
    }
    return rows;
  }

  return {
    BASE_DATA_FIELDS,
    EXTRA_COLUMN_SLOTS,
    MAX_CUSTOM_COLUMNS,
    VALID_COLORS,
    LEGACY_COLOR_MAP,
    MAX_UPLOAD_BYTES,
    MAX_SHEET_NAME_LEN,
    EXCEL_MAX_SHEET_NAME_LEN,
    DESTRUCTIVE_RESET_FLAG,
    RECOVERY_VAULT_KEY,
    PersistenceGuardError,
    ConflictError,
    ValidationError,
    ExactMath,
    Sanitizer,
    sha256,
    stableStringify,
    isRowEmpty,
    countNonEmptyRows,
    summarizeWorkbook,
    isLikelyBlankDefaultState,
    validateUploadFileMeta,
    validateRowSchema,
    validateWorkbookState,
    isProductionHost,
    assertSafeFullWrite,
    checkConcurrency,
    shouldApplyRemoteSnapshot,
    createRowKeyedBuffer,
    buildArchiveContainer,
    createAuditEvent,
    appendAuditEvent,
    recordSheetVersion,
    softDeleteSheet,
    restoreDeletedSheet,
    softDeleteRows,
    restoreDeletedRows,
    createLocalRecoveryVault,
    reconcileWorkbookSnapshot,
    serializeRowsToDelimited,
    parseDelimitedGrid
  };
});
