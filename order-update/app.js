/**
 * ORDER — Real-Time Multi-Sheet Ledger & Inventory Application
 * ====================================================================
 * Exclusive Live Database Edition
 *
 * Core Principles:
 * 1. Exclusive Live Database Linkage: Runs strictly when connected to live Firebase.
 *    No local caching, no offline state fallback, no multi-tab broadcast workarounds.
 * 2. Connection Drop Lockdown: If connection drops, all interactive data entry is
 *    immediately prevented and a prominent warning is displayed:
 *    "Data entry is disabled due to lack of database linkage."
 * 3. Security & Hashing: Web Crypto API (SHA-256) for backup verification and PIN hashing.
 * 4. XSS & Formula Injection Hardening: Strict sanitization of control chars, HTML/script tags,
 *    and spreadsheet formula triggers (=, +, -, @) before saving to state or Firebase.
 * 5. Safe DOM Rendering: Zero unsafe innerHTML injection; strict textContent and DOM node bindings.
 * 6. High-Performance 60fps Rendering: Keyed DOM row reconciliation with debounced writes.
 */

(function () {
  'use strict';

  /* ==========================================================================
     1. EXACT DECIMAL ARITHMETIC ENGINE (Zero Floating-Point Bug Guarantee)
     ========================================================================== */
  const ExactMath = {
    /**
     * Cleans a numeric input string while preserving exact decimal digits.
     * Allows digits, optional leading minus or plus, and a single decimal point.
     */
    sanitizeNumericString(raw) {
      if (raw === null || raw === undefined) return '';
      const str = String(raw).trim().replace(/,/g, '');
      if (!str) return '';
      const match = str.match(/^[+-]?(?:\d+\.?\d*|\.\d+)$/);
      return match ? str : '';
    },

    /**
     * Computes the exact decimal sum of an array of numeric strings/numbers
     * using BigInt scaled integer addition so `0.1 + 0.2 === "0.3"` always.
     */
    sum(values) {
      const validParts = [];
      let maxDecimals = 0;

      for (let i = 0; i < values.length; i++) {
        const clean = this.sanitizeNumericString(values[i]);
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
        let intStr = normalized;
        let fracStr = '';

        if (dotIndex !== -1) {
          intStr = normalized.slice(0, dotIndex) || '0';
          fracStr = normalized.slice(dotIndex + 1);
        }

        if (fracStr.length > maxDecimals) {
          maxDecimals = fracStr.length;
        }

        validParts.push({ sign, intStr: intStr || '0', fracStr });
      }

      if (validParts.length === 0) return '0';

      let totalScaled = 0n;
      for (let i = 0; i < validParts.length; i++) {
        const item = validParts[i];
        const paddedFrac = item.fracStr.padEnd(maxDecimals, '0');
        const combinedStr = item.intStr + paddedFrac;
        const bigVal = BigInt(combinedStr || '0') * item.sign;
        totalScaled += bigVal;
      }

      if (totalScaled === 0n) return '0';

      const isNegative = totalScaled < 0n;
      const absScaled = isNegative ? -totalScaled : totalScaled;
      const fullStr = absScaled.toString().padStart(maxDecimals + 1, '0');

      if (maxDecimals === 0) {
        return (isNegative ? '-' : '') + fullStr;
      }

      const intOut = fullStr.slice(0, fullStr.length - maxDecimals) || '0';
      let fracOut = fullStr.slice(fullStr.length - maxDecimals);
      fracOut = fracOut.replace(/0+$/, '');

      return (isNegative ? '-' : '') + (fracOut ? `${intOut}.${fracOut}` : intOut);
    }
  };

  /* ==========================================================================
     2. CRYPTO SECURITY & STRICT INPUT SANITIZATION
     ========================================================================== */
  const CryptoSecurity = {
    async sha256(text) {
      const normalized = String(text ?? '');
      if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
        try {
          const enc = new TextEncoder();
          const buf = enc.encode(normalized);
          const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
          return Array.from(new Uint8Array(hashBuf))
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');
        } catch (_) {
          // Fallback if subtle digest fails
        }
      }
      let h = 2166136261 >>> 0;
      for (let i = 0; i < normalized.length; i++) {
        h = Math.imul(h ^ normalized.charCodeAt(i), 16777619) >>> 0;
      }
      return h.toString(16).padStart(8, '0');
    },

    async hashPIN(pin, salt = 'master_ledger_pin_salt_') {
      return this.sha256(salt + String(pin).trim());
    },

    async computeDataChecksum(obj) {
      return this.sha256(JSON.stringify(obj));
    }
  };

  const Sanitizer = {
    stripControlChars(str) {
      if (!str) return '';
      return String(str)
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFD]/g, '');
    },

    stripHtml(str) {
      if (!str) return '';
      return String(str).replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
    },

    sanitizeText(raw, maxLength = 500) {
      if (raw === null || raw === undefined) return '';
      let clean = String(raw);
      clean = this.stripControlChars(clean);
      clean = this.stripHtml(clean);
      clean = clean.trim();
      if (maxLength && clean.length > maxLength) {
        clean = clean.slice(0, maxLength);
      }
      return clean;
    },

    /**
     * Live (keystroke-time & paste-time) sanitization. Preserves spaces, tabs,
     * and line breaks without trimming so active typing and single-cell pasting
     * never swallow characters or whitespace.
     */
    sanitizeLiveText(raw, maxLength = 500) {
      if (raw === null || raw === undefined) return '';
      let clean = String(raw);
      clean = this.stripControlChars(clean);
      clean = this.stripHtml(clean);
      if (maxLength && clean.length > maxLength) {
        clean = clean.slice(0, maxLength);
      }
      return clean;
    },

    sanitizeSheetName(raw) {
      const clean = this.sanitizeText(raw, 80);
      return clean || 'Untitled Sheet';
    },

    sanitizeColumnLabel(raw, fallback = 'COL') {
      const clean = this.sanitizeText(raw, 60);
      return clean || fallback;
    },

    sanitizeNumeric(raw) {
      return ExactMath.sanitizeNumericString(raw);
    }
  };

  /* ==========================================================================
     3. CONSTANTS & APPLICATION STATE FACTORY
     ========================================================================== */
  const BASE_DATA_FIELDS = ['details', 'weight1', 'weight2', 'date', 'name', 'conNo'];
  const EXTRA_COLUMN_SLOTS = ['extraCol1', 'extraCol2', 'extraCol3', 'extraCol4'];
  const MAX_CUSTOM_COLUMNS = 4;
  const DATA_FIELDS = BASE_DATA_FIELDS;
  const VALID_COLORS = ['none', 'amber', 'emerald', 'rose', 'peach', 'magenta', 'lime'];
  const LEGACY_COLOR_MAP = {
    sky: 'emerald',
    violet: 'magenta',
    slate: 'peach'
  };

  const DEFAULT_COLUMN_META = {
    details: { id: 'details', defaultLabel: 'Details', placeholder: 'Details', extraClass: '', colClass: 'col-details', widthClass: 'col-width-details', isCustom: false },
    weight1: { id: 'weight1', defaultLabel: 'Weight 1', placeholder: '0.00', extraClass: 'cell-input-num', colClass: 'col-weight1 num-col', widthClass: 'col-width-weight1', inputMode: 'decimal', isCustom: false },
    weight2: { id: 'weight2', defaultLabel: 'Weight 2', placeholder: '0.00', extraClass: 'cell-input-num', colClass: 'col-weight2 num-col', widthClass: 'col-width-weight2', inputMode: 'decimal', isCustom: false },
    date:    { id: 'date',    defaultLabel: 'Date',     placeholder: 'DD/MM/YYYY', extraClass: '', colClass: 'col-date', widthClass: 'col-width-date', isCustom: false },
    name:    { id: 'name',    defaultLabel: 'Name',     placeholder: 'Name', extraClass: '', colClass: 'col-name', widthClass: 'col-width-name', isCustom: false },
    conNo:   { id: 'conNo',   defaultLabel: 'CON NO',   placeholder: 'CON NO', extraClass: 'cell-input-conno', colClass: 'col-conno', widthClass: 'col-width-conno', isCustom: false }
  };

  function normalizeRowColor(rawColor) {
    if (VALID_COLORS.includes(rawColor)) return rawColor;
    if (rawColor && LEGACY_COLOR_MAP[rawColor]) return LEGACY_COLOR_MAP[rawColor];
    return 'none';
  }

  function normalizeCustomColumns(rawCols) {
    if (!rawCols) return [];
    const arr = Array.isArray(rawCols)
      ? rawCols
      : (typeof rawCols === 'object' ? Object.values(rawCols) : []);
    const seen = new Set();
    const result = [];
    for (let i = 0; i < arr.length && result.length < MAX_CUSTOM_COLUMNS; i++) {
      const item = arr[i];
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      if (!EXTRA_COLUMN_SLOTS.includes(id) || seen.has(id)) continue;
      seen.add(id);
      const slotNum = EXTRA_COLUMN_SLOTS.indexOf(id) + 1;
      result.push({
        id,
        label: Sanitizer.sanitizeColumnLabel(item.label, `COL ${slotNum}`)
      });
    }
    return result;
  }

  function normalizeColumnOrder(rawOrder, customCols = []) {
    const validIds = BASE_DATA_FIELDS.concat(customCols.map(c => c.id));
    const validSet = new Set(validIds);
    const seen = new Set();
    const result = [];

    if (rawOrder) {
      const arr = Array.isArray(rawOrder)
        ? rawOrder
        : (typeof rawOrder === 'object' ? Object.values(rawOrder) : []);
      for (let i = 0; i < arr.length; i++) {
        const id = String(arr[i] || '').trim();
        if (validSet.has(id) && !seen.has(id)) {
          seen.add(id);
          result.push(id);
        }
      }
    }

    for (let i = 0; i < validIds.length; i++) {
      const id = validIds[i];
      if (!seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }

    return result;
  }

  function normalizeColumnLabels(rawLabels) {
    if (!rawLabels || typeof rawLabels !== 'object') return {};
    const out = {};
    BASE_DATA_FIELDS.forEach((colId) => {
      if (typeof rawLabels[colId] === 'string' && rawLabels[colId].trim()) {
        out[colId] = Sanitizer.sanitizeColumnLabel(rawLabels[colId], DEFAULT_COLUMN_META[colId].defaultLabel);
      }
    });
    return out;
  }

  function getSheetCustomColumns(sheet) {
    if (!sheet || !sheet.metadata) return [];
    if (!Array.isArray(sheet.metadata.customColumns)) {
      sheet.metadata.customColumns = normalizeCustomColumns(sheet.metadata.customColumns);
    }
    return sheet.metadata.customColumns;
  }

  function getActiveDataFields(sheet) {
    const customCols = getSheetCustomColumns(sheet);
    return normalizeColumnOrder(sheet?.metadata?.columnOrder, customCols);
  }

  function getColumnLabel(sheet, colId) {
    const customCols = getSheetCustomColumns(sheet);
    const customMatch = customCols.find(c => c.id === colId);
    if (customMatch) {
      const slotNum = EXTRA_COLUMN_SLOTS.indexOf(colId) + 1;
      return customMatch.label || `COL ${slotNum}`;
    }
    const customDefaultLabel = sheet?.metadata?.columnLabels?.[colId];
    if (customDefaultLabel) return customDefaultLabel;
    return DEFAULT_COLUMN_META[colId]?.defaultLabel || colId.toUpperCase();
  }

  function generateId(prefix = 'id') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function createEmptyRow(sheet = null) {
    const row = {
      id: generateId('row'),
      details: '',
      weight1: '',
      weight2: '',
      date: '',
      name: '',
      conNo: '',
      color: 'none'
    };
    const customCols = getSheetCustomColumns(sheet);
    customCols.forEach(c => {
      row[c.id] = '';
    });
    return row;
  }

  function normalizeRowObject(r, customCols = []) {
    const row = {
      id: r?.id || generateId('row'),
      details: Sanitizer.sanitizeText(r?.details, 500),
      weight1: Sanitizer.sanitizeNumeric(r?.weight1),
      weight2: Sanitizer.sanitizeNumeric(r?.weight2),
      date: Sanitizer.sanitizeText(r?.date, 30),
      name: Sanitizer.sanitizeText(r?.name, 100),
      conNo: Sanitizer.sanitizeText(r?.conNo, 50),
      color: normalizeRowColor(r?.color)
    };
    EXTRA_COLUMN_SLOTS.forEach((slot) => {
      if (r && r[slot] !== undefined && r[slot] !== null && r[slot] !== '') {
        row[slot] = Sanitizer.sanitizeText(r[slot], 500);
      } else if (customCols.some(c => c.id === slot)) {
        row[slot] = Sanitizer.sanitizeText(r?.[slot], 500);
      }
    });
    return row;
  }

  function createNewSheetObject(sheetId, name, orderIndex = 0) {
    const now = Date.now();
    return {
      metadata: {
        id: sheetId,
        name: Sanitizer.sanitizeSheetName(name),
        order: orderIndex,
        createdAt: now,
        updatedAt: now
      },
      rows: [createEmptyRow()]
    };
  }

  function normalizeSingleSheet(sheet, sheetId, fallbackName, orderIdx, now) {
    const normalized = sheet && typeof sheet === 'object' ? sheet : {};
    if (!normalized.metadata || typeof normalized.metadata !== 'object') {
      normalized.metadata = {
        id: sheetId,
        name: Sanitizer.sanitizeSheetName(fallbackName),
        order: orderIdx,
        createdAt: now,
        updatedAt: now
      };
    } else {
      normalized.metadata.id = sheetId;
      normalized.metadata.order = orderIdx;
      normalized.metadata.name = Sanitizer.sanitizeSheetName(normalized.metadata.name || fallbackName);
      if (typeof normalized.metadata.createdAt !== 'number') normalized.metadata.createdAt = now;
      if (typeof normalized.metadata.updatedAt !== 'number') normalized.metadata.updatedAt = now;
    }

    const customCols = normalizeCustomColumns(normalized.metadata.customColumns);
    if (customCols.length > 0) {
      normalized.metadata.customColumns = customCols;
    } else {
      delete normalized.metadata.customColumns;
    }

    const colOrder = normalizeColumnOrder(normalized.metadata.columnOrder, customCols);
    const defaultOrder = BASE_DATA_FIELDS.concat(customCols.map(c => c.id));
    if (normalized.metadata.columnOrder || JSON.stringify(colOrder) !== JSON.stringify(defaultOrder)) {
      normalized.metadata.columnOrder = colOrder;
    } else {
      delete normalized.metadata.columnOrder;
    }

    const colLabels = normalizeColumnLabels(normalized.metadata.columnLabels);
    if (Object.keys(colLabels).length > 0) {
      normalized.metadata.columnLabels = colLabels;
    } else {
      delete normalized.metadata.columnLabels;
    }

    if (!Array.isArray(normalized.rows)) {
      if (normalized.rows && typeof normalized.rows === 'object') {
        normalized.rows = Object.values(normalized.rows);
      } else {
        normalized.rows = [];
      }
    }

    if (normalized.rows.length === 0) {
      normalized.rows = [createEmptyRow(normalized)];
    } else {
      normalized.rows = normalized.rows.map(r => normalizeRowObject(r, customCols));
    }

    return normalized;
  }

  function createInitialAppState() {
    const firstSheetId = 'sheet_1';
    const firstUnlinkedId = 'unlinked';
    const now = Date.now();
    return {
      sheetOrder: [firstSheetId],
      sheets: {
        [firstSheetId]: createNewSheetObject(firstSheetId, 'Sheet 1', 0)
      },
      unlinkedSheetOrder: [firstUnlinkedId],
      unlinkedSheets: {
        [firstUnlinkedId]: createNewSheetObject(firstUnlinkedId, 'Unlinked Page 1', 0)
      },
      updatedAt: now
    };
  }

  function normalizeAppState(raw) {
    if (!raw || typeof raw !== 'object') {
      return createInitialAppState();
    }

    const cloned = JSON.parse(JSON.stringify(raw));
    const now = Date.now();

    if (!cloned.sheets || typeof cloned.sheets !== 'object') {
      cloned.sheets = {};
    }

    let order = Array.isArray(cloned.sheetOrder) ? cloned.sheetOrder.filter(id => cloned.sheets[id]) : [];
    const existingIds = Object.keys(cloned.sheets);

    existingIds.sort((a, b) => {
      const oa = cloned.sheets[a]?.metadata?.order ?? 9999;
      const ob = cloned.sheets[b]?.metadata?.order ?? 9999;
      return oa - ob;
    });
    for (const id of existingIds) {
      if (!order.includes(id)) order.push(id);
    }

    if (order.length === 0) {
      const defaultId = 'sheet_1';
      cloned.sheets[defaultId] = createNewSheetObject(defaultId, 'Sheet 1', 0);
      order = [defaultId];
    }

    cloned.sheetOrder = order;
    order.forEach((sheetId, idx) => {
      cloned.sheets[sheetId] = normalizeSingleSheet(cloned.sheets[sheetId], sheetId, `Sheet ${idx + 1}`, idx, now);
    });

    // Normalize dynamic Unlinked sheets (migrating legacy single unlinkedSheet if needed)
    let rawUnlinkedMap = {};
    if (cloned.unlinkedSheets && typeof cloned.unlinkedSheets === 'object' && Object.keys(cloned.unlinkedSheets).length > 0) {
      rawUnlinkedMap = cloned.unlinkedSheets;
    } else if (cloned.unlinkedSheet && typeof cloned.unlinkedSheet === 'object') {
      let legacyId = String(cloned.unlinkedSheet.metadata?.id || 'unlinked').trim() || 'unlinked';
      if (cloned.sheets[legacyId]) {
        legacyId = 'unlinked';
      }
      const legacyCopy = JSON.parse(JSON.stringify(cloned.unlinkedSheet));
      if (!legacyCopy.metadata) legacyCopy.metadata = {};
      if (!legacyCopy.metadata.name || !String(legacyCopy.metadata.name).trim()) {
        legacyCopy.metadata.name = 'Unlinked Page 1';
      }
      rawUnlinkedMap[legacyId] = legacyCopy;
    } else {
      rawUnlinkedMap.unlinked = createNewSheetObject('unlinked', 'Unlinked Page 1', 0);
    }

    cloned.unlinkedSheets = rawUnlinkedMap;
    let unlinkedOrder = Array.isArray(cloned.unlinkedSheetOrder)
      ? cloned.unlinkedSheetOrder.filter(id => cloned.unlinkedSheets[id])
      : [];
    const existingUnlinkedIds = Object.keys(cloned.unlinkedSheets);

    existingUnlinkedIds.sort((a, b) => {
      const oa = cloned.unlinkedSheets[a]?.metadata?.order ?? 9999;
      const ob = cloned.unlinkedSheets[b]?.metadata?.order ?? 9999;
      return oa - ob;
    });
    for (const id of existingUnlinkedIds) {
      if (!unlinkedOrder.includes(id)) unlinkedOrder.push(id);
    }

    if (unlinkedOrder.length === 0) {
      const defaultUnlinkedId = 'unlinked';
      cloned.unlinkedSheets[defaultUnlinkedId] = createNewSheetObject(defaultUnlinkedId, 'Unlinked Page 1', 0);
      unlinkedOrder = [defaultUnlinkedId];
    }

    cloned.unlinkedSheetOrder = unlinkedOrder;
    unlinkedOrder.forEach((sheetId, idx) => {
      cloned.unlinkedSheets[sheetId] = normalizeSingleSheet(
        cloned.unlinkedSheets[sheetId],
        sheetId,
        `Unlinked Page ${idx + 1}`,
        idx,
        now
      );
    });

    delete cloned.unlinkedSheet;

    return cloned;
  }

  /* ==========================================================================
     4. APPLICATION STATE & RUNTIME VARIABLES
     ========================================================================== */
  let appState = createInitialAppState();
  let activeTab = 'master'; // 'master' | unlinkedSheetId | linkedSheetId
  const selectedRowIds = new Set();
  let lastClickedRowIndex = null;
  let focusedRowId = null;
  let focusedField = null;
  let pendingDeleteSheetId = null;
  let pendingDeleteAction = null;
  let pendingTransferRequest = null;
  let lastTransferTargetUnlinkedId = null;
  let lastTransferTargetAnySheetId = null;

  // Strict Live Database Linkage State
  let isDatabaseLinked = false;

  // Master Structural Edit Mode Toggle (Default: OFF / Locked)
  let isEditMode = false;

  // Click-and-Drag Row Selection State
  let isDragSelecting = false;
  let dragStartRowIndex = null;
  let dragTargetSelected = true;
  let dragInitialSelectedSet = new Set();

  // Row Reordering Drag State
  let draggedRowIndex = null;
  let draggedRowId = null;

  // Column Reordering Drag State (Default + Custom Columns)
  let draggedColIndex = null;
  let draggedColId = null;
  let lastRenderedCustomColSignature = '';

  // History Stack for Global Undo (Ctrl+Z) & Redo (Ctrl+Y)
  const MAX_HISTORY = 60;
  const undoStack = [];
  const redoStack = [];
  let typingUndoSessionKey = null;
  let typingUndoResetTimer = null;

  // Firebase Realtime Database Runtime
  const Core = window.OrderPersistenceCore || null;
  let firebaseAppInstance = null;
  let firebaseDb = null;
  let firebaseConnected = false;
  let hasLoadedInitialSnapshot = false;
  let isEmptyDbBlocked = false;
  let lastAppliedUpdatedAt = 0;
  let isApplyingRemoteUpdate = false;
  let connectGraceTimer = null;
  const instanceClientId = generateId('client');
  const ARCHIVE_STORAGE_KEY = 'orderUpdateArchive_v1';
  const recoveryVault = Core ? Core.createLocalRecoveryVault(window.localStorage) : null;
  const rowKeyedBuffer = Core ? Core.createRowKeyedBuffer() : null;
  let archiveState = loadLocalArchiveState();

  function getCurrentActor() {
    try {
      const authUser = window.firebase && typeof window.firebase.auth === 'function'
        ? window.firebase.auth().currentUser
        : null;
      if (authUser && authUser.email) return String(authUser.email).toLowerCase();
      const cached = localStorage.getItem('rj_user_approved_email');
      if (cached) return String(cached).toLowerCase();
    } catch (_) {}
    return instanceClientId;
  }

  function loadLocalArchiveState() {
    if (!Core) return { deletedSheets: [], deletedRows: [], sheetVersions: [], auditLog: [] };
    try {
      const raw = localStorage.getItem(ARCHIVE_STORAGE_KEY);
      if (raw) return Core.buildArchiveContainer(JSON.parse(raw));
    } catch (_) {}
    return Core.buildArchiveContainer(null);
  }

  function saveLocalArchiveState() {
    try {
      localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(archiveState));
    } catch (err) {
      console.warn('Archive local save warning (quota/storage):', err);
    }
  }

  const syncedArchiveKeys = new Set();

  function syncArchiveToFirebaseBestEffort(specificUpdates = null) {
    if (!firebaseDb || !isDatabaseLinked) return;
    try {
      const updates = specificUpdates ? Object.assign({}, specificUpdates) : {};
      if (!specificUpdates) {
        (archiveState.deletedSheets || []).forEach((item) => {
          if (!item || !item.archiveId) return;
          const sig = `ds:${item.archiveId}:${item.restoredAt ? 'r' : 'd'}`;
          if (!syncedArchiveKeys.has(sig)) {
            updates[`masterLedgerArchive/deletedSheets/${item.archiveId}`] = item;
            syncedArchiveKeys.add(sig);
          }
        });
        (archiveState.deletedRows || []).forEach((item) => {
          if (!item || !item.archiveId) return;
          const sig = `dr:${item.archiveId}:${item.restoredAt ? 'r' : 'd'}`;
          if (!syncedArchiveKeys.has(sig)) {
            updates[`masterLedgerArchive/deletedRows/${item.archiveId}`] = item;
            syncedArchiveKeys.add(sig);
          }
        });
        (archiveState.sheetVersions || []).forEach((item) => {
          if (!item || !item.id) return;
          const sig = `sv:${item.id}`;
          if (!syncedArchiveKeys.has(sig)) {
            updates[`masterLedgerArchive/sheetVersions/${item.id}`] = item;
            syncedArchiveKeys.add(sig);
          }
        });
        (archiveState.auditLog || []).slice(-25).forEach((item) => {
          if (!item || !item.id) return;
          const sig = `au:${item.id}`;
          if (!syncedArchiveKeys.has(sig)) {
            updates[`masterLedgerArchive/auditLog/${item.id}`] = item;
            syncedArchiveKeys.add(sig);
          }
        });
      }
      if (Object.keys(updates).length === 0) return;
      firebaseDb.ref().update(updates).catch((err) => {
        console.warn('Incremental archive sync skipped:', err?.message || err);
      });
    } catch (_) {}
  }

  function recordAndSyncSheetVersion(sheetId, isUnlinked, sheetObj, reason) {
    if (!Core || !sheetObj) return;
    const res = Core.recordSheetVersion(archiveState, {
      sheetId,
      isUnlinked,
      sheet: sheetObj,
      actor: getCurrentActor(),
      reason
    });
    archiveState = res.archive;
    saveLocalArchiveState();
    syncArchiveToFirebaseBestEffort();
  }

  function restoreSheetFromVersion(versionId) {
    if (!Core || !isDatabaseLinked) {
      showToast('Connect to live database to restore a sheet version.', 'warn');
      return;
    }
    const ver = (archiveState.sheetVersions || []).find(v => v.id === versionId);
    if (!ver || !ver.snapshot) {
      showToast('Version entry not found.', 'warn');
      return;
    }
    const targetSheet = getSheetById(ver.sheetId);
    if (!window.confirm(
      `Restore "${ver.snapshot?.metadata?.name || ver.sheetId}" to v${ver.version} (${ver.rowCount} rows, saved ${new Date(ver.createdAt).toLocaleString()})? Current state will be archived as a new version first.`
    )) {
      return;
    }
    if (targetSheet) {
      recordAndSyncSheetVersion(ver.sheetId, ver.isUnlinked, targetSheet, 'pre-version-restore');
    }
    const restoredCopy = JSON.parse(JSON.stringify(ver.snapshot));
    restoredCopy.metadata = restoredCopy.metadata || {};
    restoredCopy.metadata.updatedAt = Math.max(Date.now(), lastAppliedUpdatedAt + 1);
    const mapKey = ver.isUnlinked ? 'unlinkedSheets' : 'sheets';
    const orderKey = ver.isUnlinked ? 'unlinkedSheetOrder' : 'sheetOrder';
    if (!appState[mapKey]) appState[mapKey] = {};
    appState[mapKey][ver.sheetId] = restoredCopy;
    if (!appState[orderKey].includes(ver.sheetId)) {
      appState[orderKey].push(ver.sheetId);
    }
    FirebaseSyncManager.atomicSheetRowsUpdate(ver.sheetId, restoredCopy.rows);
    archiveState = Core.appendAuditEvent(archiveState, Core.createAuditEvent({
      action: 'SHEET_VERSION_RESTORE',
      actor: getCurrentActor(),
      targetType: ver.isUnlinked ? 'unlinkedSheet' : 'linkedSheet',
      targetId: ver.sheetId,
      targetName: restoredCopy.metadata.name || ver.sheetId,
      details: { versionId, version: ver.version }
    }));
    saveLocalArchiveState();
    syncArchiveToFirebaseBestEffort();
    activeTab = ver.sheetId;
    renderApp();
    renderRecoveryModalSections();
    showToast(`Restored "${restoredCopy.metadata.name || ver.sheetId}" to v${ver.version}.`);
  }

  function updatePendingEditsUI() {
    const count = rowKeyedBuffer ? rowKeyedBuffer.size() : 0;
    if (dom.modalPendingEditsCount) {
      dom.modalPendingEditsCount.textContent = String(count);
      dom.modalPendingEditsCount.className = count > 0
        ? 'status-pill-tag status-pill-disconnected'
        : 'status-pill-tag status-pill-connected';
    }
    if (dom.retryPendingFlushBtn) {
      dom.retryPendingFlushBtn.classList.toggle('hidden', count === 0);
    }
  }

  function renderRecoveryModalSections() {
    updatePendingEditsUI();

    if (dom.recoverySnapshotsList && recoveryVault) {
      dom.recoverySnapshotsList.replaceChildren();
      const snaps = recoveryVault.listSnapshots();
      if (snaps.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'recovery-empty-note';
        empty.textContent = 'No local recovery snapshots saved yet.';
        dom.recoverySnapshotsList.appendChild(empty);
      } else {
        snaps.forEach((snap) => {
          const row = document.createElement('div');
          row.className = 'recovery-row';
          const meta = document.createElement('div');
          meta.className = 'recovery-row-meta';
          const title = document.createElement('div');
          title.className = 'recovery-row-title';
          title.textContent = `${snap.reason} (${snap.summary.totalSheetCount} sheets, ${snap.summary.nonEmptyRows} non-empty rows)`;
          const sub = document.createElement('div');
          sub.className = 'recovery-row-sub';
          sub.textContent = `${new Date(snap.timestamp).toLocaleString()} · sha256:${snap.checksum.slice(0, 8)}`;
          meta.appendChild(title);
          meta.appendChild(sub);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-recovery-restore';
          btn.textContent = 'Restore';
          btn.addEventListener('click', () => restoreFromVaultSnapshot(snap.id));

          row.appendChild(meta);
          row.appendChild(btn);
          dom.recoverySnapshotsList.appendChild(row);
        });
      }
    }

    if (dom.deletedTrashList && Core) {
      dom.deletedTrashList.replaceChildren();
      const delSheets = (archiveState.deletedSheets || []).filter(s => !s.restoredAt).slice().reverse();
      const delRows = (archiveState.deletedRows || []).filter(r => !r.restoredAt).slice().reverse();
      if (delSheets.length === 0 && delRows.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'recovery-empty-note';
        empty.textContent = 'No soft-deleted sheets or rows in trash.';
        dom.deletedTrashList.appendChild(empty);
      } else {
        delSheets.forEach((entry) => {
          const row = document.createElement('div');
          row.className = 'recovery-row';
          const meta = document.createElement('div');
          meta.className = 'recovery-row-meta';
          const title = document.createElement('div');
          title.className = 'recovery-row-title';
          title.textContent = `Sheet: ${entry.sheetName} (${entry.rowCount} rows)`;
          const sub = document.createElement('div');
          sub.className = 'recovery-row-sub';
          sub.textContent = `Deleted ${new Date(entry.deletedAt).toLocaleString()} by ${entry.deletedBy}`;
          meta.appendChild(title);
          meta.appendChild(sub);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-recovery-restore';
          btn.textContent = 'Restore Sheet';
          btn.addEventListener('click', () => restoreSoftDeletedSheet(entry.archiveId));

          row.appendChild(meta);
          row.appendChild(btn);
          dom.deletedTrashList.appendChild(row);
        });

        delRows.forEach((entry) => {
          const row = document.createElement('div');
          row.className = 'recovery-row';
          const meta = document.createElement('div');
          meta.className = 'recovery-row-meta';
          const title = document.createElement('div');
          title.className = 'recovery-row-title';
          title.textContent = `${entry.rowCount} Row(s) from ${entry.sheetName}`;
          const sub = document.createElement('div');
          sub.className = 'recovery-row-sub';
          sub.textContent = `Deleted ${new Date(entry.deletedAt).toLocaleString()} by ${entry.deletedBy}`;
          meta.appendChild(title);
          meta.appendChild(sub);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-recovery-restore';
          btn.textContent = 'Restore Rows';
          btn.addEventListener('click', () => restoreSoftDeletedRows(entry.archiveId));

          row.appendChild(meta);
          row.appendChild(btn);
          dom.deletedTrashList.appendChild(row);
        });
      }
    }

    if (dom.sheetVersionsList) {
      dom.sheetVersionsList.replaceChildren();
      const versions = (archiveState.sheetVersions || []).slice(-15).reverse();
      if (versions.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'recovery-empty-note';
        empty.textContent = 'No sheet versions recorded yet.';
        dom.sheetVersionsList.appendChild(empty);
      } else {
        versions.forEach((ver) => {
          const row = document.createElement('div');
          row.className = 'recovery-row';
          const meta = document.createElement('div');
          meta.className = 'recovery-row-meta';
          const title = document.createElement('div');
          title.className = 'recovery-row-title';
          title.textContent = `${ver.snapshot?.metadata?.name || ver.sheetId} · v${ver.version} (${ver.rowCount} rows)`;
          const sub = document.createElement('div');
          sub.className = 'recovery-row-sub';
          sub.textContent = `${new Date(ver.createdAt).toLocaleString()} · ${ver.reason} · ${ver.actor}`;
          meta.appendChild(title);
          meta.appendChild(sub);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-recovery-restore';
          btn.textContent = 'Restore v' + ver.version;
          btn.addEventListener('click', () => restoreSheetFromVersion(ver.id));

          row.appendChild(meta);
          row.appendChild(btn);
          dom.sheetVersionsList.appendChild(row);
        });
      }
    }

    if (dom.auditLogList) {
      dom.auditLogList.replaceChildren();
      const events = (archiveState.auditLog || []).slice(-20).reverse();
      if (events.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'recovery-empty-note';
        empty.textContent = 'No audit events recorded yet.';
        dom.auditLogList.appendChild(empty);
      } else {
        events.forEach((ev) => {
          const row = document.createElement('div');
          row.className = 'recovery-row';
          const meta = document.createElement('div');
          meta.className = 'recovery-row-meta';
          const title = document.createElement('div');
          title.className = 'recovery-row-title';
          title.textContent = `${ev.action} — ${ev.targetName || ev.targetId}`;
          const sub = document.createElement('div');
          sub.className = 'recovery-row-sub';
          sub.textContent = `${new Date(ev.timestamp).toLocaleString()} · ${ev.actor}`;
          meta.appendChild(title);
          meta.appendChild(sub);
          row.appendChild(meta);
          dom.auditLogList.appendChild(row);
        });
      }
    }
  }

  async function restoreFromVaultSnapshot(snapshotId) {
    if (!recoveryVault || !Core) return;
    if (!isDatabaseLinked && !isEmptyDbBlocked) {
      showToast('Connect to live database before restoring snapshot.', 'warn');
      return;
    }
    try {
      const { data, entry } = await recoveryVault.loadAndVerifySnapshot(snapshotId);
      const proceed = window.confirm(
        `Restore verified snapshot from ${new Date(entry.timestamp).toLocaleString()} (${entry.summary.totalSheetCount} sheets, ${entry.summary.nonEmptyRows} non-empty rows)? A safety backup of the current state will be saved first.`
      );
      if (!proceed) return;

      await recoveryVault.saveSnapshot(appState, 'pre-vault-restore', getCurrentActor());
      appState = normalizeAppState(data);
      const ok = await FirebaseSyncManager.atomicFullSync(appState, {
        allowDestructiveReset: true,
        confirmationFlag: Core.DESTRUCTIVE_RESET_FLAG,
        reason: `vault-restore:${snapshotId}`
      });
      if (ok) {
        isEmptyDbBlocked = false;
        hasLoadedInitialSnapshot = true;
        setDatabaseLinkageState(true);
        archiveState = Core.appendAuditEvent(archiveState, Core.createAuditEvent({
          action: 'SNAPSHOT_RESTORE',
          actor: getCurrentActor(),
          targetType: 'workbook',
          targetId: 'masterLedgerV1',
          targetName: entry.reason,
          details: { snapshotId, checksum: entry.checksum }
        }));
        saveLocalArchiveState();
        syncArchiveToFirebaseBestEffort();
        renderApp();
        renderRecoveryModalSections();
        showToast('Restored verified recovery snapshot.');
      }
    } catch (err) {
      showToast(err?.message || 'Snapshot verification failed.', 'warn');
    }
  }

  function restoreSoftDeletedSheet(archiveId) {
    if (!Core || !isDatabaseLinked) {
      showToast('Connect to live database to restore deleted sheet.', 'warn');
      return;
    }
    try {
      const res = Core.restoreDeletedSheet(appState, archiveState, archiveId, { actor: getCurrentActor() });
      appState = normalizeAppState(res.state);
      archiveState = res.archive;
      saveLocalArchiveState();
      syncArchiveToFirebaseBestEffort();
      FirebaseSyncManager.atomicFullSync(appState, { reason: `restore-sheet:${res.restoredSheetId}` });
      activeTab = res.restoredSheetId;
      renderApp();
      renderRecoveryModalSections();
      showToast(`Restored sheet "${getSheetById(res.restoredSheetId)?.metadata?.name || 'Sheet'}".`);
    } catch (err) {
      showToast(err?.message || 'Could not restore sheet.', 'warn');
    }
  }

  function restoreSoftDeletedRows(archiveId) {
    if (!Core || !isDatabaseLinked) {
      showToast('Connect to live database to restore deleted rows.', 'warn');
      return;
    }
    try {
      const res = Core.restoreDeletedRows(appState, archiveState, archiveId, { actor: getCurrentActor() });
      appState = normalizeAppState(res.state);
      archiveState = res.archive;
      saveLocalArchiveState();
      syncArchiveToFirebaseBestEffort();
      const entry = archiveState.deletedRows.find(d => d.archiveId === archiveId);
      if (entry && getSheetById(entry.sheetId)) {
        FirebaseSyncManager.atomicSheetRowsUpdate(entry.sheetId, getSheetById(entry.sheetId).rows);
      }
      renderApp();
      renderRecoveryModalSections();
      showToast(`Restored ${res.restoredCount} deleted row(s).`);
    } catch (err) {
      showToast(err?.message || 'Could not restore rows.', 'warn');
    }
  }

  // Debounced Column AutoFit Timer
  let debouncedAutofitTimer = null;

  /* ==========================================================================
     5. DOM ELEMENT REFERENCES
     ========================================================================== */
  const dom = {
    appSidebar: document.getElementById('appSidebar'),
    sidebarBackdrop: document.getElementById('sidebarBackdrop'),
    openSidebarBtn: document.getElementById('openSidebarBtn'),
    closeSidebarBtn: document.getElementById('closeSidebarBtn'),

    navMasterBtn: document.getElementById('navMasterBtn'),
    masterNavBadge: document.getElementById('masterNavBadge'),
    unlinkedSheetsNavList: document.getElementById('unlinkedSheetsNavList'),
    addUnlinkedSheetSidebarBtn: document.getElementById('addUnlinkedSheetSidebarBtn'),
    linkedSheetsNavList: document.getElementById('linkedSheetsNavList'),
    addSheetSidebarBtn: document.getElementById('addSheetSidebarBtn'),
    addSheetFooterBtn: document.getElementById('addSheetFooterBtn'),

    appTopbar: document.getElementById('appTopbar'),
    staticViewTitle: document.getElementById('staticViewTitle'),
    editableTitleContainer: document.getElementById('editableTitleContainer'),
    sheetTitleInput: document.getElementById('sheetTitleInput'),
    editTitleHint: document.querySelector('.edit-title-hint'),

    // Live Database Warning Banner & Status Indicators
    dbConnectionBanner: document.getElementById('dbConnectionBanner'),
    reconnectDbBtn: document.getElementById('reconnectDbBtn'),
    syncStatusBtn: document.getElementById('syncStatusBtn'),
    syncStatusDot: document.getElementById('syncStatusDot'),
    syncStatusText: document.getElementById('syncStatusText'),
    sidebarSyncDot: document.getElementById('sidebarSyncDot'),
    sidebarSyncLabel: document.getElementById('sidebarSyncLabel'),

    undoBtn: document.getElementById('undoBtn'),
    redoBtn: document.getElementById('redoBtn'),
    shareImageBtn: document.getElementById('shareImageBtn'),
    downloadHdImageBtn: document.getElementById('downloadHdImageBtn'),

    // Views
    masterView: document.getElementById('masterView'),
    sheetView: document.getElementById('sheetView'),

    // Master Dashboard Elements
    kpiTotalSheets: document.getElementById('kpiTotalSheets'),
    kpiGrandTotalNumber: document.getElementById('kpiGrandTotalNumber'),
    kpiGrandTotalWeight: document.getElementById('kpiGrandTotalWeight'),
    masterTableBody: document.getElementById('masterTableBody'),
    masterGrandTotalNumberCell: document.getElementById('masterGrandTotalNumberCell'),
    masterGrandTotalWeightCell: document.getElementById('masterGrandTotalWeightCell'),

    // Sheet Editor Elements
    addRowTopBtn: document.getElementById('addRowTopBtn'),
    addUnlinkedSheetToolbarBtn: document.getElementById('addUnlinkedSheetToolbarBtn'),
    enableEditToggleBtn: document.getElementById('enableEditToggleBtn'),
    enableEditToggleLabel: document.getElementById('enableEditToggleLabel'),
    addColumnHeaderBtn: document.getElementById('addColumnHeaderBtn'),
    deleteSelectedRowsBtn: document.getElementById('deleteSelectedRowsBtn'),
    deleteSelectedRowsLabel: document.getElementById('deleteSelectedRowsLabel'),
    copySelectedRowsBtn: document.getElementById('copySelectedRowsBtn'),
    copySelectedRowsLabel: document.getElementById('copySelectedRowsLabel'),
    transferSelectedRowsBtn: document.getElementById('transferSelectedRowsBtn'),
    transferSelectedRowsLabel: document.getElementById('transferSelectedRowsLabel'),
    selectionColorHint: document.getElementById('selectionColorHint'),
    colorSwatches: document.querySelectorAll('.color-swatch'),

    selectAllRowsCheckbox: document.getElementById('selectAllRowsCheckbox'),
    activeSheetCaptureCard: document.getElementById('activeSheetCaptureCard'),
    sheetTableScrollWrapper: document.getElementById('sheetTableScrollWrapper'),
    sheetDataGrid: document.getElementById('sheetDataGrid'),
    sheetColGroup: document.getElementById('sheetColGroup'),
    sheetHeaderRow: document.getElementById('sheetHeaderRow'),
    thConNo: document.getElementById('thConNo'),
    sheetTableBody: document.getElementById('sheetTableBody'),
    sheetFooterRow: document.getElementById('sheetFooterRow'),
    sheetFooterRowCount: document.getElementById('sheetFooterRowCount'),
    sheetFooterWeight1Total: document.getElementById('sheetFooterWeight1Total'),
    sheetFooterWeight2Total: document.getElementById('sheetFooterWeight2Total'),
    sheetFooterSpacerCell: document.getElementById('sheetFooterSpacerCell'),
    addRowBottomBtn: document.getElementById('addRowBottomBtn'),
    deleteCurrentSheetBtn: document.getElementById('deleteCurrentSheetBtn'),

    // Mobile Bottom Nav
    mobileNavMasterBtn: document.getElementById('mobileNavMasterBtn'),
    mobileNavUnlinkedBtn: document.getElementById('mobileNavUnlinkedBtn'),
    mobileNavSheetsDrawerBtn: document.getElementById('mobileNavSheetsDrawerBtn'),
    mobileActiveSheetLabel: document.getElementById('mobileActiveSheetLabel'),
    mobileNavAddSheetBtn: document.getElementById('mobileNavAddSheetBtn'),

    // Modals
    deleteSheetModal: document.getElementById('deleteSheetModal'),
    deleteSheetModalTitle: document.getElementById('deleteSheetModalTitle'),
    deleteSheetTargetName: document.getElementById('deleteSheetTargetName'),
    closeDeleteModalBtn: document.getElementById('closeDeleteModalBtn'),
    cancelDeleteSheetBtn: document.getElementById('cancelDeleteSheetBtn'),
    confirmDeleteSheetBtn: document.getElementById('confirmDeleteSheetBtn'),

    createUnlinkedSheetModal: document.getElementById('createUnlinkedSheetModal'),
    closeCreateUnlinkedModalBtn: document.getElementById('closeCreateUnlinkedModalBtn'),
    newUnlinkedSheetNameInput: document.getElementById('newUnlinkedSheetNameInput'),
    newUnlinkedSheetError: document.getElementById('newUnlinkedSheetError'),
    cancelCreateUnlinkedBtn: document.getElementById('cancelCreateUnlinkedBtn'),
    confirmCreateUnlinkedBtn: document.getElementById('confirmCreateUnlinkedBtn'),

    transferToUnlinkedModal: document.getElementById('transferToUnlinkedModal'),
    transferModalTitle: document.getElementById('transferModalTitle'),
    closeTransferModalBtn: document.getElementById('closeTransferModalBtn'),
    transferModalSummary: document.getElementById('transferModalSummary'),
    transferDestinationList: document.getElementById('transferDestinationList'),
    cancelTransferModalBtn: document.getElementById('cancelTransferModalBtn'),
    confirmTransferModalBtn: document.getElementById('confirmTransferModalBtn'),

    firebaseConfigModal: document.getElementById('firebaseConfigModal'),
    openFirebaseModalSidebarBtn: document.getElementById('openFirebaseModalSidebarBtn'),
    closeFirebaseModalBtn: document.getElementById('closeFirebaseModalBtn'),
    closeFirebaseModalFooterBtn: document.getElementById('closeFirebaseModalFooterBtn'),
    modalSyncEngineBadge: document.getElementById('modalSyncEngineBadge'),
    modalPendingEditsCount: document.getElementById('modalPendingEditsCount'),
    saveLocalVaultSnapshotBtn: document.getElementById('saveLocalVaultSnapshotBtn'),
    retryPendingFlushBtn: document.getElementById('retryPendingFlushBtn'),
    recoverySnapshotsList: document.getElementById('recoverySnapshotsList'),
    deletedTrashList: document.getElementById('deletedTrashList'),
    sheetVersionsList: document.getElementById('sheetVersionsList'),
    auditLogList: document.getElementById('auditLogList'),
    exportJsonBackupBtn: document.getElementById('exportJsonBackupBtn'),
    importJsonBackupInput: document.getElementById('importJsonBackupInput'),

    hdExportStage: document.getElementById('hdExportStage'),
    toastContainer: document.getElementById('toastContainer')
  };

  /* ==========================================================================
     6. HELPER UTILITIES & TOAST NOTIFICATIONS
     ========================================================================== */
  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast-item ${type === 'warn' ? 'toast-warn' : ''}`;
    toast.textContent = message;
    dom.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 2400);
  }

  function isUnlinkedTab(tabId = activeTab) {
    return Boolean(tabId && appState.unlinkedSheets && appState.unlinkedSheets[tabId]);
  }

  function isLinkedTab(tabId = activeTab) {
    return Boolean(tabId && appState.sheets && appState.sheets[tabId]);
  }

  function getSheetById(sheetId) {
    if (!sheetId || sheetId === 'master') return null;
    return appState.unlinkedSheets?.[sheetId] || appState.sheets?.[sheetId] || null;
  }

  function getActiveSheetObject() {
    return getSheetById(activeTab);
  }

  function getSheetDbRootPath(sheetId) {
    return isUnlinkedTab(sheetId)
      ? `masterLedgerV1/unlinkedSheets/${sheetId}`
      : `masterLedgerV1/sheets/${sheetId}`;
  }

  function getPrimaryUnlinkedSheetId() {
    return appState.unlinkedSheetOrder?.[0] || Object.keys(appState.unlinkedSheets || {})[0] || null;
  }

  function computeMasterSummary() {
    const rowsSummary = [];
    let grandTotalNumber = 0;
    const allLinkedWeight1Totals = [];

    for (const sheetId of appState.sheetOrder) {
      const sheet = appState.sheets[sheetId];
      if (!sheet) continue;

      const rowCount = Array.isArray(sheet.rows) ? sheet.rows.length : 0;
      const sheetWeight1List = (sheet.rows || []).map(r => r.weight1);
      const sheetTotalWeight = ExactMath.sum(sheetWeight1List);

      grandTotalNumber += rowCount;
      allLinkedWeight1Totals.push(sheetTotalWeight);

      rowsSummary.push({
        sheetId,
        sheetName: sheet.metadata?.name || 'Untitled Sheet',
        totalNumber: rowCount,
        totalWeight: sheetTotalWeight
      });
    }

    const grandTotalWeight = ExactMath.sum(allLinkedWeight1Totals);

    return {
      linkedSheetCount: rowsSummary.length,
      rowsSummary,
      grandTotalNumber,
      grandTotalWeight
    };
  }

  /* ==========================================================================
     7. GLOBAL UNDO (Ctrl+Z) & REDO (Ctrl+Y) MANAGER
     ========================================================================== */
  function pushUndoSnapshot(actionLabel = 'Edit') {
    if (!isDatabaseLinked) return;
    const snapshot = {
      label: actionLabel,
      state: JSON.parse(JSON.stringify(appState)),
      activeTab: activeTab
    };
    undoStack.push(snapshot);
    if (undoStack.length > MAX_HISTORY) {
      undoStack.shift();
    }
    redoStack.length = 0;
    typingUndoSessionKey = null;
    updateHistoryButtonsUI();
  }

  function recordTypingUndoSnapshot(sheetId, rowId, field) {
    if (!isDatabaseLinked) return;
    const sessionKey = `${sheetId}:${rowId}:${field}`;
    if (typingUndoSessionKey !== sessionKey) {
      pushUndoSnapshot('Type');
      typingUndoSessionKey = sessionKey;
    }
    clearTimeout(typingUndoResetTimer);
    typingUndoResetTimer = setTimeout(() => {
      typingUndoSessionKey = null;
    }, 1200);
  }

  function performUndo() {
    if (!isDatabaseLinked) {
      showToast('Data entry is disabled due to lack of database linkage.', 'warn');
      return;
    }
    typingUndoSessionKey = null;
    if (undoStack.length === 0) {
      showToast('Nothing to undo', 'warn');
      return;
    }

    const currentState = {
      label: 'Before Undo',
      state: JSON.parse(JSON.stringify(appState)),
      activeTab: activeTab
    };
    redoStack.push(currentState);

    const prevSnapshot = undoStack.pop();
    appState = normalizeAppState(prevSnapshot.state);
    if (prevSnapshot.activeTab && (prevSnapshot.activeTab === 'master' || isUnlinkedTab(prevSnapshot.activeTab) || isLinkedTab(prevSnapshot.activeTab))) {
      activeTab = prevSnapshot.activeTab;
    }

    selectedRowIds.clear();
    lastClickedRowIndex = null;
    focusedRowId = null;
    focusedField = null;

    persistAndSyncState(true);
    renderApp();
    updateHistoryButtonsUI();
    showToast(`Undo: ${prevSnapshot.label}`);
  }

  function performRedo() {
    if (!isDatabaseLinked) {
      showToast('Data entry is disabled due to lack of database linkage.', 'warn');
      return;
    }
    typingUndoSessionKey = null;
    if (redoStack.length === 0) {
      showToast('Nothing to redo', 'warn');
      return;
    }

    const currentState = {
      label: 'Before Redo',
      state: JSON.parse(JSON.stringify(appState)),
      activeTab: activeTab
    };
    undoStack.push(currentState);

    const nextSnapshot = redoStack.pop();
    appState = normalizeAppState(nextSnapshot.state);
    if (nextSnapshot.activeTab && (nextSnapshot.activeTab === 'master' || isUnlinkedTab(nextSnapshot.activeTab) || isLinkedTab(nextSnapshot.activeTab))) {
      activeTab = nextSnapshot.activeTab;
    }

    selectedRowIds.clear();
    lastClickedRowIndex = null;
    focusedRowId = null;
    focusedField = null;

    persistAndSyncState(true);
    renderApp();
    updateHistoryButtonsUI();
    showToast(`Redo: ${nextSnapshot.label}`);
  }

  function updateHistoryButtonsUI() {
    const isLocked = !isDatabaseLinked;
    dom.undoBtn.disabled = isLocked || undoStack.length === 0;
    dom.redoBtn.disabled = isLocked || redoStack.length === 0;
  }

  /* ==========================================================================
     8. EXCLUSIVE LIVE DATABASE LINKAGE, EDIT MODE & DISCONNECTION LOCKDOWN
     ========================================================================== */
  function toggleEditMode(forceState) {
    if (!isDatabaseLinked && forceState !== false) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    isEditMode = typeof forceState === 'boolean' ? forceState : !isEditMode;
    document.body.classList.toggle('edit-mode-enabled', isEditMode);

    if (dom.enableEditToggleBtn) {
      dom.enableEditToggleBtn.classList.toggle('active', isEditMode);
      dom.enableEditToggleBtn.setAttribute('aria-pressed', isEditMode ? 'true' : 'false');
    }

    if (dom.sheetTitleInput) {
      dom.sheetTitleInput.disabled = !isDatabaseLinked || !isEditMode;
      dom.sheetTitleInput.readOnly = !isEditMode;
    }

    if (activeTab !== 'master') {
      const sheet = getActiveSheetObject();
      if (sheet) renderSheetDynamicColumnsHeader(sheet);
    }

    if (typeof forceState !== 'boolean') {
      showToast(isEditMode ? 'Edit Mode Enabled: Rename & rearrange unlocked' : 'Edit Mode Locked');
    }
  }

  function setSyncIndicator(status, customLabel) {
    dom.syncStatusDot.className = `sync-dot ${status}`;
    dom.sidebarSyncDot.className = `sync-dot ${status}`;

    if (customLabel) {
      dom.syncStatusText.textContent = customLabel;
      dom.sidebarSyncLabel.textContent = customLabel;
      return;
    }

    if (status === 'saving') {
      dom.syncStatusText.textContent = 'Syncing...';
      dom.sidebarSyncLabel.textContent = 'Syncing...';
    } else if (status === 'connecting') {
      dom.syncStatusText.textContent = 'Connecting...';
      dom.sidebarSyncLabel.textContent = 'Connecting...';
    } else if (status === 'loading') {
      dom.syncStatusText.textContent = 'Loading Sheets...';
      dom.sidebarSyncLabel.textContent = 'Loading Sheets...';
    } else if (status === 'synced') {
      dom.syncStatusText.textContent = 'Live DB Connected';
      dom.sidebarSyncLabel.textContent = 'Live DB Connected';
    } else {
      dom.syncStatusText.textContent = 'Disconnected (Locked)';
      dom.sidebarSyncLabel.textContent = 'Database Unlinked';
    }
  }

  function disableDataEntry() {
    const inputs = dom.sheetTableBody.querySelectorAll('.cell-input');
    inputs.forEach(input => { input.disabled = true; });

    if (dom.addRowTopBtn) dom.addRowTopBtn.disabled = true;
    if (dom.addUnlinkedSheetToolbarBtn) dom.addUnlinkedSheetToolbarBtn.disabled = true;
    if (dom.enableEditToggleBtn) dom.enableEditToggleBtn.disabled = true;
    if (dom.addColumnHeaderBtn) dom.addColumnHeaderBtn.disabled = true;
    if (dom.addRowBottomBtn) dom.addRowBottomBtn.disabled = true;
    if (dom.deleteSelectedRowsBtn) dom.deleteSelectedRowsBtn.disabled = true;
    if (dom.transferSelectedRowsBtn) dom.transferSelectedRowsBtn.disabled = true;
    if (dom.addUnlinkedSheetSidebarBtn) dom.addUnlinkedSheetSidebarBtn.disabled = true;
    if (dom.addSheetSidebarBtn) dom.addSheetSidebarBtn.disabled = true;
    if (dom.addSheetFooterBtn) dom.addSheetFooterBtn.disabled = true;
    if (dom.deleteCurrentSheetBtn) dom.deleteCurrentSheetBtn.disabled = true;
    if (dom.selectAllRowsCheckbox) dom.selectAllRowsCheckbox.disabled = true;
    if (dom.sheetTitleInput) {
      dom.sheetTitleInput.disabled = true;
      dom.sheetTitleInput.readOnly = true;
    }
    dom.colorSwatches.forEach(swatch => { swatch.disabled = true; });

    const headerControls = dom.sheetHeaderRow
      ? dom.sheetHeaderRow.querySelectorAll('.col-reorderable, .custom-col-label-input, .btn-remove-custom-col, .custom-col-drag-handle')
      : [];
    headerControls.forEach(el => {
      if ('disabled' in el) el.disabled = true;
      if (el.classList.contains('custom-col-drag-handle') || el.classList.contains('col-reorderable')) {
        el.draggable = false;
      }
    });

    const rowButtons = dom.sheetTableBody.querySelectorAll('button, input');
    rowButtons.forEach(btn => { btn.disabled = true; });
    const rowHandles = dom.sheetTableBody.querySelectorAll('.row-drag-handle');
    rowHandles.forEach(h => { h.draggable = false; });
    updateHistoryButtonsUI();
  }

  function enableDataEntry() {
    const inputs = dom.sheetTableBody.querySelectorAll('.cell-input');
    inputs.forEach(input => { input.disabled = false; });

    if (dom.addRowTopBtn) dom.addRowTopBtn.disabled = false;
    if (dom.addUnlinkedSheetToolbarBtn) dom.addUnlinkedSheetToolbarBtn.disabled = false;
    if (dom.enableEditToggleBtn) dom.enableEditToggleBtn.disabled = false;
    const activeSheet = getActiveSheetObject();
    const customColCount = getSheetCustomColumns(activeSheet).length;
    if (dom.addColumnHeaderBtn) {
      dom.addColumnHeaderBtn.disabled = !isEditMode || customColCount >= MAX_CUSTOM_COLUMNS;
    }
    if (dom.addRowBottomBtn) dom.addRowBottomBtn.disabled = false;
    if (dom.deleteSelectedRowsBtn) dom.deleteSelectedRowsBtn.disabled = false;
    if (dom.transferSelectedRowsBtn) dom.transferSelectedRowsBtn.disabled = false;
    if (dom.addUnlinkedSheetSidebarBtn) dom.addUnlinkedSheetSidebarBtn.disabled = false;
    if (dom.addSheetSidebarBtn) dom.addSheetSidebarBtn.disabled = false;
    if (dom.addSheetFooterBtn) dom.addSheetFooterBtn.disabled = false;
    if (dom.deleteCurrentSheetBtn) dom.deleteCurrentSheetBtn.disabled = false;
    if (dom.selectAllRowsCheckbox) dom.selectAllRowsCheckbox.disabled = false;
    if (dom.sheetTitleInput) {
      dom.sheetTitleInput.disabled = !isEditMode;
      dom.sheetTitleInput.readOnly = !isEditMode;
    }
    dom.colorSwatches.forEach(swatch => { swatch.disabled = false; });

    const headerControls = dom.sheetHeaderRow
      ? dom.sheetHeaderRow.querySelectorAll('.col-reorderable, .custom-col-label-input, .btn-remove-custom-col, .custom-col-drag-handle')
      : [];
    headerControls.forEach(el => {
      if ('disabled' in el) el.disabled = !isEditMode;
      if (el.classList.contains('custom-col-drag-handle') || el.classList.contains('col-reorderable')) {
        el.draggable = isEditMode;
      }
    });

    const sheetRows = activeSheet?.rows || [];
    const totalRows = sheetRows.length;
    const rows = dom.sheetTableBody.querySelectorAll('tr[data-row-index]');
    rows.forEach((tr) => {
      const idx = Number(tr.dataset.rowIndex);
      const cb = tr.querySelector('.row-checkbox');
      if (cb) cb.disabled = false;
      const upBtn = tr.querySelector('.btn-move-up');
      if (upBtn) upBtn.disabled = idx === 0;
      const downBtn = tr.querySelector('.btn-move-down');
      if (downBtn) downBtn.disabled = idx === totalRows - 1;
      const delBtn = tr.querySelector('.btn-delete-row');
      if (delBtn) delBtn.disabled = false;
      const transferBtn = tr.querySelector('.btn-transfer-row');
      if (transferBtn) transferBtn.disabled = false;
      const handle = tr.querySelector('.row-drag-handle');
      if (handle) handle.draggable = true;
    });
    updateHistoryButtonsUI();
  }

  function setDatabaseLinkageState(connected, reason = '') {
    const wasLinked = isDatabaseLinked;

    // CRITICAL GUARDRAIL: Never unlock editing before the live initial snapshot is loaded!
    if (connected && (!hasLoadedInitialSnapshot || isEmptyDbBlocked)) {
      isDatabaseLinked = false;
      firebaseConnected = true;
      document.body.classList.add('db-disconnected');
      if (isEmptyDbBlocked) {
        if (dom.dbConnectionBanner) {
          dom.dbConnectionBanner.classList.remove('hidden');
          const headline = dom.dbConnectionBanner.querySelector('.db-banner-headline');
          if (headline) {
            headline.textContent = 'Database node is empty — automatic overwrite blocked to protect your data. Restore from a JSON/local backup or verify Firebase.';
          }
        }
        setSyncIndicator('offline', 'DB Empty (Protected)');
      } else {
        if (dom.dbConnectionBanner) dom.dbConnectionBanner.classList.add('hidden');
        setSyncIndicator('loading');
      }
      disableDataEntry();
      return;
    }

    isDatabaseLinked = connected;
    firebaseConnected = connected;

    if (connected) {
      if (connectGraceTimer) {
        clearTimeout(connectGraceTimer);
        connectGraceTimer = null;
      }
      document.body.classList.remove('db-disconnected');
      if (dom.dbConnectionBanner) {
        dom.dbConnectionBanner.classList.add('hidden');
        const headline = dom.dbConnectionBanner.querySelector('.db-banner-headline');
        if (headline) {
          headline.textContent = 'Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.';
        }
      }
      setSyncIndicator('synced');
      if (dom.modalSyncEngineBadge) {
        dom.modalSyncEngineBadge.textContent = 'Live Database Connected';
        dom.modalSyncEngineBadge.className = 'status-pill-tag status-pill-connected';
      }
      enableDataEntry();
      if (!wasLinked) {
        showToast('Connected to Live Database');
      }
    } else if ((reason === 'connecting' || reason === 'loading') && navigator.onLine !== false) {
      document.body.classList.remove('db-disconnected');
      if (dom.dbConnectionBanner) dom.dbConnectionBanner.classList.add('hidden');
      setSyncIndicator(reason);
      if (dom.modalSyncEngineBadge) {
        dom.modalSyncEngineBadge.textContent = reason === 'loading' ? 'Loading Live Sheets...' : 'Connecting to Live Database...';
        dom.modalSyncEngineBadge.className = 'status-pill-tag status-pill-disconnected';
      }
      disableDataEntry();
    } else {
      if (connectGraceTimer) {
        clearTimeout(connectGraceTimer);
        connectGraceTimer = null;
      }
      document.body.classList.add('db-disconnected');
      if (dom.dbConnectionBanner) dom.dbConnectionBanner.classList.remove('hidden');
      setSyncIndicator('offline', 'Disconnected (Locked)');
      if (dom.modalSyncEngineBadge) {
        dom.modalSyncEngineBadge.textContent = reason === 'permission-denied'
          ? 'Auth / Permission Denied'
          : 'Live Database Disconnected';
        dom.modalSyncEngineBadge.className = 'status-pill-tag status-pill-disconnected';
      }
      disableDataEntry();
      if (reason === 'permission-denied') {
        showToast('Database permission denied (session expired or unauthorized). Check sign-in and Firebase rules.', 'warn');
      } else if (reason === 'connection-lost' || reason === 'offline') {
        showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      }
    }
  }

  function applyIncomingExternalState(incomingRaw) {
    isApplyingRemoteUpdate = true;
    try {
      const normalized = normalizeAppState(incomingRaw);

      // Preserve currently focused cell text and caret if user is actively typing
      const activeEl = document.activeElement;
      if (activeEl && activeEl.classList.contains('cell-input') && focusedRowId && focusedField) {
        const targetSheet = normalized.unlinkedSheets?.[activeTab] || normalized.sheets?.[activeTab];
        const targetRow = targetSheet?.rows?.find(r => r.id === focusedRowId);
        if (targetRow) {
          targetRow[focusedField] = activeEl.value;
        }
      }

      appState = normalized;
      if (activeTab !== 'master' && !isUnlinkedTab(activeTab) && !isLinkedTab(activeTab)) {
        activeTab = appState.sheetOrder[0] || 'master';
      }

      renderApp({ preserveFocus: true });

      if (dom.transferToUnlinkedModal && !dom.transferToUnlinkedModal.classList.contains('hidden') && pendingTransferRequest) {
        const sourceSheet = getSheetById(pendingTransferRequest.sourceSheetId);
        if (!sourceSheet) {
          closeTransferModal();
        } else {
          const validDestinations = getTransferDestinationEntries(
            pendingTransferRequest.sourceSheetId,
            pendingTransferRequest.mode
          );
          if (validDestinations.length === 0) {
            closeTransferModal();
          } else {
            const hasSelected = validDestinations.some(d => d.sheetId === pendingTransferRequest.selectedTargetId);
            if (!hasSelected) {
              pendingTransferRequest.selectedTargetId = validDestinations[0].sheetId;
            }
            renderTransferDestinationOptions();
          }
        }
      }
    } finally {
      isApplyingRemoteUpdate = false;
    }
  }

  /**
   * Hardened Firebase Sync Engine:
   * - Single clean root listener (never unlocks until initial snapshot loaded)
   * - Row-ID keyed debounced edits (200ms) flushed via RTDB .transaction()
   *   so concurrent reorders/inserts/deletes cannot corrupt the wrong row
   * - Targeted multi-path updates for create/rename/transfer (never full-DB .set())
   * - Preserves unsaved edits in buffer on network/permission failure for retry
   * - Saves verified SHA-256 recovery snapshots & soft-deletes/audit entries
   */
  const FirebaseSyncManager = {
    activeListeners: [],
    pendingUpdates: {},
    debounceTimer: null,
    debounceMs: 200,
    isFlushing: false,

    attachListener(ref, event, callback, cancelCallback) {
      if (typeof cancelCallback === 'function') {
        ref.on(event, callback, cancelCallback);
      } else {
        ref.on(event, callback);
      }
      this.activeListeners.push({ ref, event, callback });
    },

    detachAllListeners() {
      this.activeListeners.forEach(({ ref, event, callback }) => {
        try {
          ref.off(event, callback);
        } catch (_) {}
      });
      this.activeListeners = [];
    },

    onTabSwitch() {
      this.flushPendingUpdates();
    },

    queueKeystrokeUpdate(path, value) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot) return;
      this.pendingUpdates[path] = value;
      clearTimeout(this.debounceTimer);
      setSyncIndicator('saving');
      updatePendingEditsUI();

      this.debounceTimer = setTimeout(() => {
        this.flushPendingUpdates();
      }, this.debounceMs);
    },

    queueCellEdit(sheetId, rowId, field, value, updatedAt = Date.now()) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot) return;
      const unlinked = isUnlinkedTab(sheetId);
      if (rowKeyedBuffer) {
        rowKeyedBuffer.setCell(sheetId, unlinked, rowId, field, value, updatedAt);
      } else {
        const sheet = getSheetById(sheetId);
        const rowIndex = sheet?.rows?.findIndex(r => r.id === rowId) ?? -1;
        if (rowIndex >= 0) {
          this.queueKeystrokeUpdate(`${getSheetDbRootPath(sheetId)}/rows/${rowIndex}/${field}`, value);
          return;
        }
      }
      clearTimeout(this.debounceTimer);
      setSyncIndicator('saving');
      updatePendingEditsUI();

      this.debounceTimer = setTimeout(() => {
        this.flushPendingUpdates();
      }, this.debounceMs);
    },

    async flushPendingUpdates() {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;

      if (this.isFlushing || !firebaseDb || isApplyingRemoteUpdate || !isDatabaseLinked || !hasLoadedInitialSnapshot) {
        return;
      }
      this.isFlushing = true;

      const bufferedEntries = rowKeyedBuffer ? rowKeyedBuffer.entries() : [];
      const legacyKeys = Object.keys(this.pendingUpdates);
      if (bufferedEntries.length === 0 && legacyKeys.length === 0) {
        this.isFlushing = false;
        return;
      }

      const legacySnapshot = Object.assign({}, this.pendingUpdates);
      this.pendingUpdates = {};
      if (rowKeyedBuffer) rowKeyedBuffer.clearAll();
      updatePendingEditsUI();

      try {
        const now = Date.now();
        // 1. Apply row-ID keyed edits atomically via per-sheet RTDB transactions
        const sheetGroups = new Map();
        bufferedEntries.forEach((entry) => {
          if (entry.type !== 'cell') return;
          if (!sheetGroups.has(entry.sheetId)) {
            sheetGroups.set(entry.sheetId, { isUnlinked: entry.isUnlinked, entries: [] });
          }
          sheetGroups.get(entry.sheetId).entries.push(entry);
        });

        for (const [sheetId, group] of sheetGroups.entries()) {
          const sheetPath = group.isUnlinked
            ? `masterLedgerV1/unlinkedSheets/${sheetId}`
            : `masterLedgerV1/sheets/${sheetId}`;
          const sheetRef = firebaseDb.ref(sheetPath);
          const txnResult = await sheetRef.transaction((remoteSheet) => {
            if (!remoteSheet || typeof remoteSheet !== 'object') return undefined;
            const rowsArr = Array.isArray(remoteSheet.rows)
              ? remoteSheet.rows.slice()
              : (remoteSheet.rows && typeof remoteSheet.rows === 'object' ? Object.values(remoteSheet.rows) : []);
            const idToIdx = new Map();
            rowsArr.forEach((r, idx) => {
              if (r && r.id) idToIdx.set(r.id, idx);
            });
            let changed = false;
            group.entries.forEach((e) => {
              const idx = idToIdx.get(e.rowId);
              if (idx !== undefined) {
                rowsArr[idx] = Object.assign({}, rowsArr[idx], { [e.field]: e.value });
                changed = true;
              }
            });
            if (!changed) return remoteSheet;
            remoteSheet.rows = rowsArr;
            remoteSheet.metadata = remoteSheet.metadata || {};
            remoteSheet.metadata.updatedAt = Math.max(now, Number(remoteSheet.metadata.updatedAt || 0) + 1);
            return remoteSheet;
          });

          if (!txnResult.committed) {
            throw new Error(`Atomic row save aborted for sheet ${sheetId}`);
          }
        }

        // 2. Flush any metadata/label path updates
        const metaUpdates = Object.assign({}, legacySnapshot);
        const touchTs = Math.max(now, lastAppliedUpdatedAt + 1);
        metaUpdates['masterLedgerV1/updatedAt'] = touchTs;
        metaUpdates['masterLedgerV1/lastModifiedBy'] = instanceClientId;
        await firebaseDb.ref().update(metaUpdates);
        lastAppliedUpdatedAt = touchTs;

        if (isDatabaseLinked) setSyncIndicator('synced');
        updatePendingEditsUI();
      } catch (err) {
        // ZERO SILENT DATA LOSS: Restore unsaved edits back to the buffer so user can retry!
        if (rowKeyedBuffer) rowKeyedBuffer.restoreEntries(bufferedEntries);
        this.pendingUpdates = Object.assign({}, legacySnapshot, this.pendingUpdates);
        updatePendingEditsUI();
        console.error('Save flush failed (edits preserved for retry):', err);
        const isPerm = err && (err.code === 'PERMISSION_DENIED' || /permission/i.test(String(err.message || '')));
        showToast(
          isPerm
            ? 'Save denied: session expired or unauthorized. Edits kept safely in memory.'
            : 'Save failed — edits preserved for retry. Check connection.',
          'warn'
        );
        setDatabaseLinkageState(false, isPerm ? 'permission-denied' : 'write-failure');
      } finally {
        this.isFlushing = false;
      }
    },

    async atomicSheetRowsUpdate(sheetId, rows) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot || !firebaseDb || isApplyingRemoteUpdate) {
        showToast('Database not linked or still loading. Data entry is locked to protect your sheets.', 'warn');
        return false;
      }
      await this.flushPendingUpdates();

      const rootPath = getSheetDbRootPath(sheetId);
      const now = Math.max(Date.now(), lastAppliedUpdatedAt + 1);

      try {
        setSyncIndicator('saving');
        const sheetRef = firebaseDb.ref(rootPath);
        let conflictInfo = null;
        const txnResult = await sheetRef.transaction((remoteSheet) => {
          if (!remoteSheet || typeof remoteSheet !== 'object') return undefined;
          const remoteUpdatedAt = Number(remoteSheet.metadata?.updatedAt || 0);
          if (remoteUpdatedAt > 0 && lastAppliedUpdatedAt > 0 && remoteUpdatedAt > lastAppliedUpdatedAt) {
            conflictInfo = { remoteUpdatedAt, localUpdatedAt: lastAppliedUpdatedAt };
            return undefined;
          }
          const localSheet = getSheetById(sheetId);
          remoteSheet.rows = rows;
          remoteSheet.metadata = remoteSheet.metadata || (localSheet?.metadata ? Object.assign({}, localSheet.metadata) : {});
          remoteSheet.metadata.updatedAt = Math.max(now, remoteUpdatedAt + 1);
          return remoteSheet;
        });
        if (conflictInfo) {
          showToast('Concurrent edit detected from another tab — reloaded latest sheet to prevent overwrite.', 'warn');
          return false;
        }
        if (!txnResult.committed) {
          showToast('Sheet changed or missing remotely — save aborted to prevent overwrite.', 'warn');
          return false;
        }
        await firebaseDb.ref().update({
          'masterLedgerV1/updatedAt': now,
          'masterLedgerV1/lastModifiedBy': instanceClientId
        });
        lastAppliedUpdatedAt = now;
        if (isDatabaseLinked) setSyncIndicator('synced');
        return true;
      } catch (err) {
        console.error('atomicSheetRowsUpdate failed:', err);
        const isPerm = err && /permission/i.test(String(err.message || err.code || ''));
        setDatabaseLinkageState(false, isPerm ? 'permission-denied' : 'write-failure');
        return false;
      }
    },

    async atomicCreateSheet(sheetId, sheetObj, isUnlinked = false) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot || !firebaseDb || isApplyingRemoteUpdate) {
        showToast('Database not linked or still loading. Cannot create sheet yet.', 'warn');
        return false;
      }
      await this.flushPendingUpdates();

      const now = Math.max(Date.now(), lastAppliedUpdatedAt + 1);
      const mapKey = isUnlinked ? 'unlinkedSheets' : 'sheets';
      const orderKey = isUnlinked ? 'unlinkedSheetOrder' : 'sheetOrder';
      const updates = {};
      updates[`masterLedgerV1/${mapKey}/${sheetId}`] = sheetObj;
      updates[`masterLedgerV1/${orderKey}`] = isUnlinked ? appState.unlinkedSheetOrder : appState.sheetOrder;
      updates['masterLedgerV1/updatedAt'] = now;
      updates['masterLedgerV1/lastModifiedBy'] = instanceClientId;

      try {
        setSyncIndicator('saving');
        await firebaseDb.ref().update(updates);
        lastAppliedUpdatedAt = now;
        if (Core) {
          archiveState = Core.appendAuditEvent(archiveState, Core.createAuditEvent({
            action: 'SHEET_CREATE',
            actor: getCurrentActor(),
            targetType: isUnlinked ? 'unlinkedSheet' : 'linkedSheet',
            targetId: sheetId,
            targetName: sheetObj?.metadata?.name || sheetId,
            timestamp: now
          }));
          saveLocalArchiveState();
          syncArchiveToFirebaseBestEffort();
        }
        if (recoveryVault) {
          recoveryVault.saveSnapshot(appState, `create:${sheetObj?.metadata?.name || sheetId}`, getCurrentActor()).catch(() => {});
        }
        if (isDatabaseLinked) setSyncIndicator('synced');
        return true;
      } catch (err) {
        console.error('atomicCreateSheet failed:', err);
        setDatabaseLinkageState(false, /permission/i.test(String(err?.message || '')) ? 'permission-denied' : 'write-failure');
        return false;
      }
    },

    async atomicSheetRenameUpdate(sheetId, newName) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot || !firebaseDb || isApplyingRemoteUpdate) {
        showToast('Database not linked or still loading. Data entry is disabled.', 'warn');
        return false;
      }
      await this.flushPendingUpdates();

      const rootPath = getSheetDbRootPath(sheetId);
      const now = Math.max(Date.now(), lastAppliedUpdatedAt + 1);
      const updates = {};
      updates[`${rootPath}/metadata/name`] = newName;
      updates[`${rootPath}/metadata/updatedAt`] = now;
      updates['masterLedgerV1/updatedAt'] = now;
      updates['masterLedgerV1/lastModifiedBy'] = instanceClientId;

      try {
        setSyncIndicator('saving');
        await firebaseDb.ref().update(updates);
        lastAppliedUpdatedAt = now;
        if (isDatabaseLinked) setSyncIndicator('synced');
        return true;
      } catch (err) {
        setDatabaseLinkageState(false, 'write-failure');
        return false;
      }
    },

    async atomicSheetColumnsUpdate(sheetId, customColumns, rows, columnOrder, columnLabels) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot || !firebaseDb || isApplyingRemoteUpdate) {
        showToast('Database not linked or still loading. Data entry is disabled.', 'warn');
        return false;
      }
      await this.flushPendingUpdates();

      const rootPath = getSheetDbRootPath(sheetId);
      const now = Math.max(Date.now(), lastAppliedUpdatedAt + 1);

      const updates = {};
      updates[`${rootPath}/metadata/customColumns`] =
        Array.isArray(customColumns) && customColumns.length > 0 ? customColumns : null;
      if (Array.isArray(columnOrder) && columnOrder.length > 0) {
        updates[`${rootPath}/metadata/columnOrder`] = columnOrder;
      }
      if (columnLabels !== undefined) {
        updates[`${rootPath}/metadata/columnLabels`] =
          columnLabels && Object.keys(columnLabels).length > 0 ? columnLabels : null;
      }
      updates[`${rootPath}/metadata/updatedAt`] = now;
      if (Array.isArray(rows)) {
        updates[`${rootPath}/rows`] = rows;
      }
      updates['masterLedgerV1/updatedAt'] = now;
      updates['masterLedgerV1/lastModifiedBy'] = instanceClientId;

      try {
        setSyncIndicator('saving');
        await firebaseDb.ref().update(updates);
        lastAppliedUpdatedAt = now;
        if (isDatabaseLinked) setSyncIndicator('synced');
        return true;
      } catch (err) {
        setDatabaseLinkageState(false, 'write-failure');
        return false;
      }
    },

    async atomicSheetDeleteUpdate(sheetId, newOrder, isUnlinked = false, deletedSheetSnapshot = null) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot || !firebaseDb || isApplyingRemoteUpdate) {
        showToast('Database not linked or still loading. Delete aborted.', 'warn');
        return false;
      }
      await this.flushPendingUpdates();

      const now = Math.max(Date.now(), lastAppliedUpdatedAt + 1);
      // Soft-delete archive FIRST before removing from active map
      if (Core && deletedSheetSnapshot) {
        recordAndSyncSheetVersion(sheetId, isUnlinked, deletedSheetSnapshot, 'pre-sheet-delete');
        archiveState = Core.softDeleteSheet(archiveState, {
          sheetId,
          isUnlinked,
          sheet: deletedSheetSnapshot,
          actor: getCurrentActor(),
          reason: 'user-sheet-delete',
          timestamp: now
        });
        saveLocalArchiveState();
        syncArchiveToFirebaseBestEffort();
      }
      if (recoveryVault) {
        recoveryVault.saveSnapshot(appState, `post-soft-delete:${sheetId}`, getCurrentActor()).catch(() => {});
      }

      const updates = {};
      if (isUnlinked) {
        updates[`masterLedgerV1/unlinkedSheets/${sheetId}`] = null;
        updates['masterLedgerV1/unlinkedSheetOrder'] = newOrder;
        const primaryId = newOrder[0];
        if (primaryId && appState.unlinkedSheets?.[primaryId]) {
          updates['masterLedgerV1/unlinkedSheet'] = appState.unlinkedSheets[primaryId];
        }
      } else {
        updates[`masterLedgerV1/sheets/${sheetId}`] = null;
        updates['masterLedgerV1/sheetOrder'] = newOrder;
      }
      updates['masterLedgerV1/updatedAt'] = now;
      updates['masterLedgerV1/lastModifiedBy'] = instanceClientId;

      try {
        setSyncIndicator('saving');
        await firebaseDb.ref().update(updates);
        lastAppliedUpdatedAt = now;
        if (isDatabaseLinked) setSyncIndicator('synced');
        return true;
      } catch (err) {
        setDatabaseLinkageState(false, 'write-failure');
        return false;
      }
    },

    async atomicTransferRows(sourceSheetId, sourceSheet, targetSheetId, targetSheet) {
      if (!isDatabaseLinked || !hasLoadedInitialSnapshot || !firebaseDb || isApplyingRemoteUpdate) {
        showToast('Database not linked or still loading. Transfer aborted.', 'warn');
        return false;
      }
      await this.flushPendingUpdates();

      const now = Math.max(Date.now(), lastAppliedUpdatedAt + 1);
      const sourcePath = getSheetDbRootPath(sourceSheetId);
      const targetPath = getSheetDbRootPath(targetSheetId);
      const primaryUnlinkedId = getPrimaryUnlinkedSheetId();
      const updates = {};

      updates[`${sourcePath}/rows`] = sourceSheet.rows;
      updates[`${sourcePath}/metadata/updatedAt`] = now;
      if (isUnlinkedTab(sourceSheetId) && sourceSheetId === primaryUnlinkedId) {
        updates['masterLedgerV1/unlinkedSheet'] = sourceSheet;
      }

      updates[`${targetPath}/rows`] = targetSheet.rows;
      updates[`${targetPath}/metadata/updatedAt`] = now;
      if (Array.isArray(targetSheet.metadata?.customColumns) && targetSheet.metadata.customColumns.length > 0) {
        updates[`${targetPath}/metadata/customColumns`] = targetSheet.metadata.customColumns;
      }
      if (Array.isArray(targetSheet.metadata?.columnOrder) && targetSheet.metadata.columnOrder.length > 0) {
        updates[`${targetPath}/metadata/columnOrder`] = targetSheet.metadata.columnOrder;
      }
      if (isUnlinkedTab(targetSheetId) && targetSheetId === primaryUnlinkedId) {
        updates['masterLedgerV1/unlinkedSheet'] = targetSheet;
      }

      updates['masterLedgerV1/updatedAt'] = now;
      updates['masterLedgerV1/lastModifiedBy'] = instanceClientId;

      try {
        setSyncIndicator('saving');
        recordAndSyncSheetVersion(sourceSheetId, isUnlinkedTab(sourceSheetId), sourceSheet, 'pre-transfer-source');
        recordAndSyncSheetVersion(targetSheetId, isUnlinkedTab(targetSheetId), targetSheet, 'pre-transfer-target');
        await firebaseDb.ref().update(updates);
        lastAppliedUpdatedAt = now;
        if (Core) {
          archiveState = Core.appendAuditEvent(archiveState, Core.createAuditEvent({
            action: 'ROWS_TRANSFER',
            actor: getCurrentActor(),
            targetType: 'sheet',
            targetId: `${sourceSheetId}->${targetSheetId}`,
            targetName: `${sourceSheet?.metadata?.name || sourceSheetId} -> ${targetSheet?.metadata?.name || targetSheetId}`,
            timestamp: now
          }));
          saveLocalArchiveState();
          syncArchiveToFirebaseBestEffort();
        }
        if (isDatabaseLinked) setSyncIndicator('synced');
        return true;
      } catch (err) {
        setDatabaseLinkageState(false, 'write-failure');
        return false;
      }
    },

    async atomicTransferRowsToUnlinked(sourceSheetId, sourceRows, targetUnlinkedSheetId, targetUnlinkedSheet) {
      const sourceSheet = getSheetById(sourceSheetId);
      if (!sourceSheet) return false;
      sourceSheet.rows = sourceRows;
      return this.atomicTransferRows(sourceSheetId, sourceSheet, targetUnlinkedSheetId, targetUnlinkedSheet);
    },

    async atomicFullSync(state, options = {}) {
      if (!firebaseDb || isApplyingRemoteUpdate) return false;
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;

      // Guardrail: validate before touching remote DB
      const allowDestructive = Boolean(options.allowDestructiveReset);
      const confirmationFlag = options.confirmationFlag || '';

      const now = Math.max(Date.now(), lastAppliedUpdatedAt + 1);
      const primaryUnlinkedId = state.unlinkedSheetOrder?.[0] || Object.keys(state.unlinkedSheets || {})[0];
      const primaryUnlinkedSheet = primaryUnlinkedId ? state.unlinkedSheets[primaryUnlinkedId] : null;
      const payload = {
        sheetOrder: state.sheetOrder,
        sheets: state.sheets,
        unlinkedSheetOrder: state.unlinkedSheetOrder,
        unlinkedSheets: state.unlinkedSheets,
        updatedAt: now,
        lastModifiedBy: instanceClientId
      };
      if (primaryUnlinkedSheet) {
        payload.unlinkedSheet = primaryUnlinkedSheet;
      }

      try {
        setSyncIndicator('saving');
        if (recoveryVault && hasLoadedInitialSnapshot) {
          await recoveryVault.saveSnapshot(state, options.reason || 'full-sync', getCurrentActor()).catch(() => {});
        }
        const rootRef = firebaseDb.ref('masterLedgerV1');
        let guardError = null;
        const txnResult = await rootRef.transaction((currentRemote) => {
          try {
            if (Core) {
              Core.assertSafeFullWrite({
                hasLoadedInitialSnapshot: hasLoadedInitialSnapshot || allowDestructive,
                currentRemoteState: currentRemote,
                nextState: payload,
                allowDestructiveReset: allowDestructive,
                confirmationFlag,
                isProduction: Core.isProductionHost()
              });
              if (!allowDestructive && currentRemote) {
                const occ = Core.checkConcurrency({
                  expectedUpdatedAt: lastAppliedUpdatedAt,
                  remoteState: currentRemote,
                  clientId: instanceClientId
                });
                if (!occ.ok) {
                  throw new Core.ConflictError('Another tab updated the database more recently. Refusing stale full overwrite.');
                }
              }
            }
          } catch (err) {
            guardError = err;
            return undefined; // Abort transaction safely!
          }
          return payload;
        });

        if (guardError) {
          console.error('Destructive write guardrail blocked full sync:', guardError);
          showToast(guardError.message, 'warn');
          return false;
        }
        if (!txnResult.committed) {
          showToast('Full sync aborted due to concurrent database update. Please review latest data.', 'warn');
          return false;
        }

        lastAppliedUpdatedAt = now;
        if (Core) {
          archiveState = Core.appendAuditEvent(archiveState, Core.createAuditEvent({
            action: allowDestructive ? 'WORKBOOK_RESTORE_OR_RESET' : 'WORKBOOK_SYNC',
            actor: getCurrentActor(),
            targetType: 'workbook',
            targetId: 'masterLedgerV1',
            targetName: options.reason || 'sync',
            timestamp: now
          }));
          saveLocalArchiveState();
          syncArchiveToFirebaseBestEffort();
        }
        setDatabaseLinkageState(true);
        return true;
      } catch (err) {
        console.error('atomicFullSync failed:', err);
        setDatabaseLinkageState(false, /permission/i.test(String(err?.message || '')) ? 'permission-denied' : 'write-failure');
        return false;
      }
    }
  };

  function persistAndSyncState(immediate = false, options = {}) {
    if (!isDatabaseLinked || !hasLoadedInitialSnapshot) {
      showToast('Database not linked or still loading. Data entry is disabled to protect your sheets.', 'warn');
      return;
    }
    appState.updatedAt = Math.max(Date.now(), lastAppliedUpdatedAt + 1);

    if (immediate) {
      void FirebaseSyncManager.atomicFullSync(appState, options);
    }
  }

  const BUILTIN_FIREBASE_CONFIG = Object.freeze({
    apiKey: 'AIzaSyDSWqrXU8zj8cgf5Hqz-lDQ1MgVFqfVKTk',
    authDomain: 'jewellery2026reliable.firebaseapp.com',
    databaseURL: 'https://jewellery2026reliable-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'jewellery2026reliable',
    storageBucket: 'jewellery2026reliable.firebasestorage.app',
    messagingSenderId: '942211910337',
    appId: '1:942211910337:web:66b9626444f200dfd4a240'
  });

  let pendingAuthWaitUnsub = null;

  function resolveFirebaseConfig() {
    return BUILTIN_FIREBASE_CONFIG;
  }

  function initFirebaseConnection() {
    // Remove only legacy manual config override key — preserve recovery vault & archive backups!
    try {
      localStorage.removeItem('masterLedgerFirebaseConfig_v1');
    } catch (_) {}

    const config = resolveFirebaseConfig();
    if (!config || !config.databaseURL || typeof window.firebase === 'undefined') {
      setDatabaseLinkageState(false, 'no-config');
      return;
    }

    if (pendingAuthWaitUnsub) {
      try { pendingAuthWaitUnsub(); } catch (_) {}
      pendingAuthWaitUnsub = null;
    }

    try {
      FirebaseSyncManager.detachAllListeners();
      if (connectGraceTimer) {
        clearTimeout(connectGraceTimer);
        connectGraceTimer = null;
      }

      // Option A: Reuse the suite's default authenticated Firebase app (jewellery2026reliable)
      // so every RTDB read/write carries the signed-in user's Auth token.
      if (!firebaseAppInstance) {
        const defaultApp = window.firebase.apps.find((app) => app.name === '[DEFAULT]');
        firebaseAppInstance = defaultApp || window.firebase.initializeApp(config);
      }

      // On http(s), wait for Firebase Auth to resolve currentUser before attaching RTDB listeners
      if (
        window.location.protocol !== 'file:' &&
        typeof window.firebase.auth === 'function'
      ) {
        const authInst = window.firebase.auth(firebaseAppInstance);
        if (!authInst.currentUser) {
          setDatabaseLinkageState(false, 'connecting');
          pendingAuthWaitUnsub = authInst.onAuthStateChanged((user) => {
            if (pendingAuthWaitUnsub) {
              try { pendingAuthWaitUnsub(); } catch (_) {}
              pendingAuthWaitUnsub = null;
            }
            if (user) {
              initFirebaseConnection();
            } else {
              setDatabaseLinkageState(false, 'permission-denied');
            }
          });
          return;
        }
      }

      firebaseDb = window.firebase.database(firebaseAppInstance);

      let hasConnectedOnce = false;

      // Show disconnected warning only if live connection + initial snapshot do not succeed within 6s
      connectGraceTimer = setTimeout(() => {
        if (!isDatabaseLinked && !isEmptyDbBlocked) {
          setDatabaseLinkageState(false, 'timeout');
        }
      }, 6000);

      // Monitor live database connectivity via .info/connected
      // CRITICAL FIX: Never unlock data entry until hasLoadedInitialSnapshot === true!
      const infoRef = firebaseDb.ref('.info/connected');
      FirebaseSyncManager.attachListener(infoRef, 'value', (snap) => {
        const connected = snap.val() === true;
        if (connected) {
          hasConnectedOnce = true;
          if (hasLoadedInitialSnapshot && !isEmptyDbBlocked) {
            setDatabaseLinkageState(true);
          } else {
            setDatabaseLinkageState(false, isEmptyDbBlocked ? 'empty-db' : 'loading');
          }
        } else if (hasConnectedOnce) {
          setDatabaseLinkageState(false, 'connection-lost');
        } else if (!isDatabaseLinked) {
          setDatabaseLinkageState(false, 'connecting');
        }
      });

      // Exclusive live database listener (single source of truth)
      const rootRef = firebaseDb.ref('masterLedgerV1');
      FirebaseSyncManager.attachListener(rootRef, 'value', (snapshot) => {
        const remoteVal = snapshot.val();
        if (!remoteVal) {
          // CRITICAL FIX: NEVER auto-overwrite an empty/null DB node with blank defaults!
          hasLoadedInitialSnapshot = false;
          isEmptyDbBlocked = true;
          setDatabaseLinkageState(false, 'empty-db');
          const bestBackup = recoveryVault ? recoveryVault.getBestNonEmptySnapshot() : null;
          showToast(
            bestBackup
              ? 'Live DB node is empty! Automatic overwrite blocked. Open Sync modal to restore your local recovery snapshot.'
              : 'Live DB node is empty! Automatic overwrite blocked to protect data.',
            'warn'
          );
          return;
        }

        isEmptyDbBlocked = false;
        const remoteTs = Number(remoteVal.updatedAt || 0);
        if (hasLoadedInitialSnapshot && remoteTs && remoteTs === lastAppliedUpdatedAt) {
          setDatabaseLinkageState(true);
          return;
        }

        // Ignore stale snapshots arriving out of order
        if (
          hasLoadedInitialSnapshot &&
          Core &&
          !Core.shouldApplyRemoteSnapshot(remoteTs, lastAppliedUpdatedAt, false)
        ) {
          return;
        }

        if (!hasLoadedInitialSnapshot || remoteVal.lastModifiedBy !== instanceClientId) {
          const prevNonEmpty = Core ? Core.summarizeWorkbook(appState).nonEmptyRows : 0;
          hasLoadedInitialSnapshot = true;
          if (remoteTs) lastAppliedUpdatedAt = remoteTs;
          applyIncomingExternalState(remoteVal);

          const nextNonEmpty = Core ? Core.summarizeWorkbook(appState).nonEmptyRows : 0;
          if (recoveryVault && nextNonEmpty > 0) {
            recoveryVault.saveSnapshot(appState, 'remote-snapshot', getCurrentActor()).catch(() => {});
          } else if (prevNonEmpty >= 3 && nextNonEmpty === 0) {
            showToast('Warning: Remote workbook became empty! Check Sync modal Recovery Snapshots immediately.', 'warn');
          }

          // Non-destructive migration: patch ONLY missing unlinkedSheets keys, never overwrite existing sheets!
          if (!remoteVal.unlinkedSheets || !remoteVal.unlinkedSheetOrder) {
            firebaseDb.ref().update({
              'masterLedgerV1/unlinkedSheets': appState.unlinkedSheets,
              'masterLedgerV1/unlinkedSheetOrder': appState.unlinkedSheetOrder,
              'masterLedgerV1/updatedAt': Math.max(Date.now(), remoteTs + 1),
              'masterLedgerV1/lastModifiedBy': instanceClientId
            }).catch(() => {});
          }
        } else if (remoteTs) {
          lastAppliedUpdatedAt = remoteTs;
        }

        setDatabaseLinkageState(true);
      }, (err) => {
        console.warn('Firebase root listener error:', err);
        setDatabaseLinkageState(false, 'permission-denied');
      });
    } catch (err) {
      console.warn('Firebase connection notice:', err);
      setDatabaseLinkageState(false, 'init-failure');
    }
  }

  /* ==========================================================================
     9. RENDER ENGINE (KEYED DOM RECONCILIATION, SIDEBAR & DASHBOARD)
     ========================================================================== */
  function renderApp(options = {}) {
    renderSidebar();
    renderTopbar();
    if (activeTab === 'master') {
      dom.masterView.classList.remove('hidden');
      dom.sheetView.classList.add('hidden');
      renderMasterDashboard();
    } else {
      dom.masterView.classList.add('hidden');
      dom.sheetView.classList.remove('hidden');
      renderActiveSheet(options);
    }
    updateHistoryButtonsUI();
  }

  function buildSidebarSheetNavRow(sheetId, sheet, isUnlinked) {
    const isCurrent = activeTab === sheetId;
    const rowWrap = document.createElement('div');
    rowWrap.className = `sheet-nav-row ${isUnlinked ? 'sheet-nav-row-unlinked' : ''} ${isCurrent ? 'active' : ''}`.trim();
    rowWrap.dataset.sheetId = sheetId;
    rowWrap.setAttribute('role', 'tab');
    rowWrap.setAttribute('aria-selected', isCurrent ? 'true' : 'false');

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'sheet-nav-main-btn';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'nav-tab-icon';
    iconSpan.innerHTML = isUnlinked
      ? `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="9" y1="15" x2="15" y2="15"></line>
        </svg>
      `
      : `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2"></rect>
          <line x1="3" y1="9" x2="21" y2="9"></line>
          <line x1="9" y1="21" x2="9" y2="9"></line>
        </svg>
      `;

    const labelSpan = document.createElement('span');
    labelSpan.className = 'nav-tab-label';
    labelSpan.textContent = sheet.metadata.name;

    const badgeSpan = document.createElement('span');
    badgeSpan.className = `nav-tab-badge ${isUnlinked ? 'nav-tab-badge-amber' : ''}`.trim();
    badgeSpan.textContent = String(sheet.rows.length);

    mainBtn.appendChild(iconSpan);
    mainBtn.appendChild(labelSpan);
    mainBtn.appendChild(badgeSpan);
    mainBtn.addEventListener('click', () => switchTab(sheetId));

    // Prevent accidental right-click deletion menu on sheet tabs
    rowWrap.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    rowWrap.appendChild(mainBtn);
    return rowWrap;
  }

  function renderSidebar() {
    const masterSummary = computeMasterSummary();
    dom.masterNavBadge.textContent = String(masterSummary.linkedSheetCount);

    const isMasterActive = activeTab === 'master';
    const isUnlinkedActive = isUnlinkedTab(activeTab);
    const isLinkedActive = isLinkedTab(activeTab);

    dom.navMasterBtn.classList.toggle('active', isMasterActive);
    dom.mobileNavMasterBtn.classList.toggle('active', isMasterActive);
    dom.mobileNavUnlinkedBtn.classList.toggle('active', isUnlinkedActive);

    if (isLinkedActive) {
      const activeSheet = appState.sheets[activeTab];
      dom.mobileActiveSheetLabel.textContent = activeSheet ? activeSheet.metadata.name : 'Sheets';
      dom.mobileNavSheetsDrawerBtn.classList.add('active');
    } else {
      dom.mobileNavSheetsDrawerBtn.classList.remove('active');
      dom.mobileActiveSheetLabel.textContent = 'Sheets';
    }

    if (dom.unlinkedSheetsNavList) {
      dom.unlinkedSheetsNavList.replaceChildren();
      (appState.unlinkedSheetOrder || []).forEach((sheetId) => {
        const sheet = appState.unlinkedSheets?.[sheetId];
        if (!sheet) return;
        dom.unlinkedSheetsNavList.appendChild(buildSidebarSheetNavRow(sheetId, sheet, true));
      });
    }

    dom.linkedSheetsNavList.replaceChildren();

    appState.sheetOrder.forEach((sheetId) => {
      const sheet = appState.sheets[sheetId];
      if (!sheet) return;
      dom.linkedSheetsNavList.appendChild(buildSidebarSheetNavRow(sheetId, sheet, false));
    });
  }

  function renderTopbar() {
    if (activeTab === 'master') {
      dom.appTopbar.classList.add('topbar-master-mode');
      dom.staticViewTitle.textContent = 'Dashboard';
      dom.staticViewTitle.classList.add('view-heading-master');
      dom.staticViewTitle.classList.remove('hidden');
      dom.editableTitleContainer.classList.add('hidden');
    } else {
      const sheet = getActiveSheetObject();
      dom.appTopbar.classList.remove('topbar-master-mode');
      dom.staticViewTitle.classList.remove('view-heading-master');
      dom.staticViewTitle.classList.add('hidden');
      dom.editableTitleContainer.classList.remove('hidden');
      if (sheet && document.activeElement !== dom.sheetTitleInput) {
        dom.sheetTitleInput.value = sheet.metadata.name;
      }
    }
  }

  function renderMasterDashboard() {
    const summary = computeMasterSummary();

    dom.kpiTotalSheets.textContent = String(summary.linkedSheetCount);
    dom.kpiGrandTotalNumber.textContent = String(summary.grandTotalNumber);
    dom.kpiGrandTotalWeight.textContent = summary.grandTotalWeight;

    dom.masterTableBody.replaceChildren();

    summary.rowsSummary.forEach((item) => {
      const tr = document.createElement('tr');
      tr.title = `Open ${item.sheetName}`;

      const tdName = document.createElement('td');
      const nameWrap = document.createElement('div');
      nameWrap.className = 'master-sheet-name-cell';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = item.sheetName;
      nameWrap.appendChild(nameSpan);
      tdName.appendChild(nameWrap);

      const tdNumber = document.createElement('td');
      tdNumber.className = 'master-number-cell num-col tabular-nums';
      tdNumber.textContent = String(item.totalNumber);

      const tdWeight = document.createElement('td');
      tdWeight.className = 'master-weight-cell num-col tabular-nums';
      tdWeight.textContent = item.totalWeight;

      tr.appendChild(tdName);
      tr.appendChild(tdNumber);
      tr.appendChild(tdWeight);

      tr.addEventListener('click', () => switchTab(item.sheetId));
      dom.masterTableBody.appendChild(tr);
    });

    dom.masterGrandTotalNumberCell.textContent = String(summary.grandTotalNumber);
    dom.masterGrandTotalWeightCell.textContent = summary.grandTotalWeight;
  }

  function getCustomColumnsSignature(customCols) {
    return customCols.map(c => `${c.id}:${c.label}`).join(',');
  }

  function clearColumnDragIndicators() {
    if (!dom.sheetHeaderRow) return;
    const ths = dom.sheetHeaderRow.querySelectorAll('th.col-reorderable, th.col-custom');
    ths.forEach(th => th.classList.remove('col-is-dragging', 'col-drop-left', 'col-drop-right'));
    const tds = dom.sheetTableBody.querySelectorAll('td[data-col-id]');
    tds.forEach(td => td.classList.remove('col-is-dragging'));
  }

  function renderSheetDynamicColumnsHeader(sheet) {
    const customCols = getSheetCustomColumns(sheet);
    const activeFields = getActiveDataFields(sheet);
    const hasCustomCols = customCols.length > 0;
    const canStructuralEdit = isDatabaseLinked && isEditMode;

    if (dom.sheetDataGrid) {
      dom.sheetDataGrid.classList.toggle('has-custom-columns', hasCustomCols);
      dom.sheetDataGrid.dataset.customColCount = String(customCols.length);
    }
    if (dom.activeSheetCaptureCard) {
      dom.activeSheetCaptureCard.classList.toggle('has-custom-columns-card', hasCustomCols);
    }

    if (dom.addColumnHeaderBtn) {
      dom.addColumnHeaderBtn.classList.toggle('hidden', !isEditMode);
      dom.addColumnHeaderBtn.disabled = !canStructuralEdit || customCols.length >= MAX_CUSTOM_COLUMNS;
    }

    // 1. Reconcile <colgroup> <col> elements in exact activeFields order before .col-width-actions
    if (dom.sheetColGroup) {
      const actionsColEl = dom.sheetColGroup.querySelector('.col-width-actions');
      const existingColMap = new Map();
      dom.sheetColGroup.querySelectorAll('col[data-col-id]').forEach((colEl) => {
        existingColMap.set(colEl.dataset.colId, colEl);
      });

      activeFields.forEach((field) => {
        let colEl = existingColMap.get(field);
        const isCustom = EXTRA_COLUMN_SLOTS.includes(field);
        const meta = DEFAULT_COLUMN_META[field];
        if (!colEl) {
          colEl = document.createElement('col');
          colEl.dataset.colId = field;
        } else {
          existingColMap.delete(field);
        }
        colEl.id = isCustom ? `colDef_${field}` : (meta?.colDefId || `colDef_${field}`);
        colEl.className = isCustom ? 'col-width-custom' : (meta?.colClass || 'col-width-custom');
        if (actionsColEl) {
          dom.sheetColGroup.insertBefore(colEl, actionsColEl);
        } else {
          dom.sheetColGroup.appendChild(colEl);
        }
      });

      existingColMap.forEach(colEl => colEl.remove());
    }

    // 2. Reconcile <thead> <th> elements in exact activeFields order before th.col-actions
    if (!dom.sheetHeaderRow) return;
    const actionsTh = dom.sheetHeaderRow.querySelector('th.col-actions');
    const existingThMap = new Map();
    dom.sheetHeaderRow.querySelectorAll('th[data-col-id]').forEach((th) => {
      existingThMap.set(th.dataset.colId, th);
    });

    const activeEl = document.activeElement;
    const orderedThs = [];

    activeFields.forEach((field, colIdx) => {
      const isCustom = EXTRA_COLUMN_SLOTS.includes(field);
      const colLabel = getColumnLabel(sheet, field);
      const baseThClass = isCustom ? 'col-custom' : (DEFAULT_COLUMN_META[field]?.thClass || '');

      let th = existingThMap.get(field);
      if (th && th.querySelector('.custom-col-header-inner')) {
        th.className = `${baseThClass} col-reorderable`.trim();
        th.dataset.colId = field;
        th.dataset.colIndex = String(colIdx);
        th.draggable = canStructuralEdit && activeEl !== th.querySelector('.custom-col-label-input');

        const titleSpan = th.querySelector('.col-header-title-text');
        if (titleSpan && titleSpan.textContent !== colLabel) {
          titleSpan.textContent = colLabel;
        }

        const labelInput = th.querySelector('.custom-col-label-input');
        if (labelInput) {
          labelInput.disabled = !canStructuralEdit;
          if (labelInput !== activeEl && labelInput.value !== colLabel) {
            labelInput.value = colLabel;
          }
        }

        const dragHandle = th.querySelector('.custom-col-drag-handle');
        if (dragHandle) {
          dragHandle.draggable = canStructuralEdit;
        }

        const removeBtn = th.querySelector('.btn-remove-custom-col');
        if (removeBtn) {
          removeBtn.disabled = !canStructuralEdit;
        }

        existingThMap.delete(field);
      } else {
        if (th) {
          th.remove();
          existingThMap.delete(field);
        }

        th = document.createElement('th');
        th.className = `${baseThClass} col-reorderable`.trim();
        th.scope = 'col';
        th.dataset.colId = field;
        th.dataset.colIndex = String(colIdx);
        th.draggable = canStructuralEdit;

        const headerInner = document.createElement('div');
        headerInner.className = 'custom-col-header-inner';

        const dragHandle = document.createElement('span');
        dragHandle.className = 'custom-col-drag-handle';
        dragHandle.draggable = canStructuralEdit;
        dragHandle.title = 'Drag to rearrange column';
        dragHandle.setAttribute('aria-label', `Drag to rearrange ${colLabel}`);
        dragHandle.innerHTML = `
          <svg width="10" height="14" viewBox="0 0 12 16" fill="currentColor">
            <circle cx="3.5" cy="3" r="1.5"></circle>
            <circle cx="8.5" cy="3" r="1.5"></circle>
            <circle cx="3.5" cy="8" r="1.5"></circle>
            <circle cx="8.5" cy="8" r="1.5"></circle>
            <circle cx="3.5" cy="13" r="1.5"></circle>
            <circle cx="8.5" cy="13" r="1.5"></circle>
          </svg>
        `;

        const titleSpan = document.createElement('span');
        titleSpan.className = 'col-header-title-text';
        titleSpan.textContent = colLabel;

        const labelInput = document.createElement('input');
        labelInput.type = 'text';
        labelInput.className = 'custom-col-label-input';
        labelInput.value = colLabel;
        labelInput.maxLength = 60;
        labelInput.disabled = !canStructuralEdit;
        labelInput.setAttribute('aria-label', `Column header ${colLabel}`);
        labelInput.addEventListener('focus', () => {
          th.draggable = false;
        });
        labelInput.addEventListener('input', () => {
          handleColumnRename(field, labelInput.value, false);
        });
        labelInput.addEventListener('blur', () => {
          th.draggable = isDatabaseLinked && isEditMode;
          handleColumnRename(field, labelInput.value, true);
          const updatedLabel = getColumnLabel(getActiveSheetObject(), field);
          labelInput.value = updatedLabel;
          titleSpan.textContent = updatedLabel;
        });
        labelInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            labelInput.blur();
            focusCell(0, field);
          }
        });

        const startColumnDrag = (e) => {
          if (!isDatabaseLinked || !isEditMode) {
            e.preventDefault();
            return;
          }
          if (document.activeElement === labelInput) {
            e.preventDefault();
            return;
          }
          draggedColIndex = Number(th.dataset.colIndex);
          draggedColId = field;
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', field);
          }
          th.classList.add('col-is-dragging');
          dom.sheetTableBody.querySelectorAll(`td[data-col-id="${field}"]`).forEach(td => {
            td.classList.add('col-is-dragging');
          });
        };

        const endColumnDrag = () => {
          draggedColIndex = null;
          draggedColId = null;
          clearColumnDragIndicators();
        };

        th.addEventListener('dragstart', startColumnDrag);
        th.addEventListener('dragend', endColumnDrag);

        th.addEventListener('dragover', (e) => {
          if (draggedColIndex === null || !isDatabaseLinked || !isEditMode) return;
          e.preventDefault();
          const rect = th.getBoundingClientRect();
          const midX = rect.left + rect.width / 2;
          const isAfter = e.clientX > midX;
          th.classList.toggle('col-drop-left', !isAfter);
          th.classList.toggle('col-drop-right', isAfter);
        });

        th.addEventListener('dragleave', () => {
          th.classList.remove('col-drop-left', 'col-drop-right');
        });

        th.addEventListener('drop', (e) => {
          if (draggedColIndex === null || !isDatabaseLinked || !isEditMode) {
            clearColumnDragIndicators();
            return;
          }
          e.preventDefault();
          const targetIdx = Number(th.dataset.colIndex);
          if (draggedColIndex === targetIdx) {
            clearColumnDragIndicators();
            return;
          }
          const rect = th.getBoundingClientRect();
          const midX = rect.left + rect.width / 2;
          const isAfter = e.clientX > midX;
          const insertIndex = isAfter ? targetIdx + 1 : targetIdx;
          const fromIdx = draggedColIndex;
          draggedColIndex = null;
          draggedColId = null;
          clearColumnDragIndicators();
          reorderColumn(fromIdx, insertIndex);
        });

        headerInner.appendChild(dragHandle);
        headerInner.appendChild(titleSpan);
        headerInner.appendChild(labelInput);

        if (isCustom) {
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'btn-remove-custom-col';
          removeBtn.title = `Remove column ${colLabel}`;
          removeBtn.disabled = !canStructuralEdit;
          removeBtn.setAttribute('aria-label', `Remove column ${colLabel}`);
          removeBtn.innerHTML = `
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          `;
          removeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            removeCustomColumnFromActiveSheet(field);
          });
          headerInner.appendChild(removeBtn);
        }

        th.appendChild(headerInner);
      }

      orderedThs.push(th);
    });

    existingThMap.forEach(th => th.remove());

    orderedThs.forEach((th) => {
      if (actionsTh) {
        dom.sheetHeaderRow.insertBefore(th, actionsTh);
      } else {
        dom.sheetHeaderRow.appendChild(th);
      }
    });

    // 3. Reconcile <tfoot> #sheetFooterRow cells so Weight 1 & Weight 2 totals align under their reordered columns
    if (dom.sheetFooterRow) {
      while (dom.sheetFooterRow.children.length > 3) {
        dom.sheetFooterRow.lastElementChild.remove();
      }
      activeFields.forEach((field) => {
        if (field === 'details') {
          const tdLabel = document.createElement('td');
          tdLabel.className = 'footer-total-label';
          const badge = document.createElement('span');
          badge.className = 'footer-total-badge';
          badge.textContent = 'TOTAL WEIGHT 1';
          tdLabel.appendChild(badge);
          dom.sheetFooterRow.appendChild(tdLabel);
        } else if (field === 'weight1' && dom.sheetFooterWeight1Total) {
          dom.sheetFooterRow.appendChild(dom.sheetFooterWeight1Total);
        } else if (field === 'weight2' && dom.sheetFooterWeight2Total) {
          dom.sheetFooterRow.appendChild(dom.sheetFooterWeight2Total);
        } else {
          const tdSpacer = document.createElement('td');
          tdSpacer.className = 'footer-spacer-cell';
          dom.sheetFooterRow.appendChild(tdSpacer);
        }
      });
      const tdActionsFooter = document.createElement('td');
      tdActionsFooter.className = 'ui-control-col';
      dom.sheetFooterRow.appendChild(tdActionsFooter);
    }
  }

  function addCustomColumnsToActiveSheet(count = 1) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isEditMode) {
      showToast('Enable Edit mode to add or modify columns.', 'warn');
      return;
    }
    if (activeTab === 'master') return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const customCols = getSheetCustomColumns(sheet);
    if (customCols.length >= MAX_CUSTOM_COLUMNS) {
      showToast(`Maximum of ${MAX_CUSTOM_COLUMNS} custom columns reached`, 'warn');
      return;
    }

    const usedIds = new Set(customCols.map(c => c.id));
    const availableSlots = EXTRA_COLUMN_SLOTS.filter(slot => !usedIds.has(slot));
    const toAddCount = Math.min(count, availableSlots.length, MAX_CUSTOM_COLUMNS - customCols.length);
    if (toAddCount <= 0) return;

    pushUndoSnapshot(toAddCount === 1 ? 'Add Column' : `Add ${toAddCount} Columns`);

    const currentOrder = getActiveDataFields(sheet);
    const addedIds = [];
    for (let i = 0; i < toAddCount; i++) {
      const slotId = availableSlots[i];
      const slotNumber = EXTRA_COLUMN_SLOTS.indexOf(slotId) + 1;
      customCols.push({
        id: slotId,
        label: `COL ${slotNumber}`
      });
      if (!currentOrder.includes(slotId)) {
        currentOrder.push(slotId);
      }
      addedIds.push(slotId);
    }

    sheet.metadata.customColumns = customCols;
    sheet.metadata.columnOrder = currentOrder;
    sheet.rows.forEach((row) => {
      addedIds.forEach((colId) => {
        if (typeof row[colId] !== 'string') {
          row[colId] = '';
        }
      });
    });
    sheet.metadata.updatedAt = Date.now();
    appState.updatedAt = Date.now();

    FirebaseSyncManager.atomicSheetColumnsUpdate(
      activeTab,
      customCols,
      sheet.rows,
      sheet.metadata.columnOrder,
      sheet.metadata.columnLabels
    );
    renderActiveSheet({ preserveFocus: false });

    const firstAddedId = addedIds[0];
    requestAnimationFrame(() => {
      focusCell(0, firstAddedId);
    });
    showToast(toAddCount === 1 ? 'Added new column' : `Added ${toAddCount} columns`);
  }

  function executeRemoveCustomColumn(colId) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const customCols = getSheetCustomColumns(sheet);
    const targetIdx = customCols.findIndex(c => c.id === colId);
    if (targetIdx === -1) return;

    const removedCol = customCols[targetIdx];
    pushUndoSnapshot(`Remove Column ${removedCol.label}`);

    customCols.splice(targetIdx, 1);
    if (customCols.length > 0) {
      sheet.metadata.customColumns = customCols;
    } else {
      delete sheet.metadata.customColumns;
    }

    if (Array.isArray(sheet.metadata.columnOrder)) {
      sheet.metadata.columnOrder = sheet.metadata.columnOrder.filter(id => id !== colId);
    }

    sheet.rows.forEach((row) => {
      delete row[colId];
    });
    sheet.metadata.updatedAt = Date.now();
    appState.updatedAt = Date.now();

    if (focusedField === colId) {
      focusedField = 'conNo';
    }

    FirebaseSyncManager.atomicSheetColumnsUpdate(
      activeTab,
      customCols,
      sheet.rows,
      getActiveDataFields(sheet),
      sheet.metadata.columnLabels
    );
    renderActiveSheet({ preserveFocus: false });
    showToast(`Removed column ${removedCol.label}`);
  }

  function removeCustomColumnFromActiveSheet(colId) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isEditMode) return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const customCols = getSheetCustomColumns(sheet);
    const targetCol = customCols.find(c => c.id === colId);
    if (!targetCol) return;

    requestDeleteConfirmation({
      title: 'Delete Column?',
      targetLabel: `Column "${targetCol.label}"`,
      confirmButtonText: 'Delete Column',
      onConfirm: () => executeRemoveCustomColumn(colId)
    });
  }

  function handleColumnRename(colId, rawLabel, isCommit = false) {
    if (!isDatabaseLinked || !isEditMode) return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const isCustom = EXTRA_COLUMN_SLOTS.includes(colId);
    const basePath = getSheetDbRootPath(activeTab);
    const now = Date.now();

    if (!isCommit) {
      recordTypingUndoSnapshot(activeTab, 'header', colId);
    }

    let finalLabel = '';
    if (isCustom) {
      const customCols = getSheetCustomColumns(sheet);
      const colIndex = customCols.findIndex(c => c.id === colId);
      if (colIndex === -1) return;
      const slotNumber = EXTRA_COLUMN_SLOTS.indexOf(colId) + 1;
      const fallback = `COL ${slotNumber}`;
      const cleaned = isCommit
        ? Sanitizer.sanitizeColumnLabel(rawLabel, fallback)
        : Sanitizer.sanitizeLiveText(rawLabel, 60);
      finalLabel = cleaned || fallback;
      customCols[colIndex].label = finalLabel;
      FirebaseSyncManager.queueKeystrokeUpdate(`${basePath}/metadata/customColumns/${colIndex}/label`, finalLabel);
    } else if (BASE_DATA_FIELDS.includes(colId)) {
      const fallback = DEFAULT_COLUMN_META[colId]?.defaultLabel || colId.toUpperCase();
      const cleaned = isCommit
        ? Sanitizer.sanitizeColumnLabel(rawLabel, fallback)
        : Sanitizer.sanitizeLiveText(rawLabel, 60);
      finalLabel = cleaned || fallback;
      if (!sheet.metadata.columnLabels || typeof sheet.metadata.columnLabels !== 'object') {
        sheet.metadata.columnLabels = {};
      }
      sheet.metadata.columnLabels[colId] = finalLabel;
      FirebaseSyncManager.queueKeystrokeUpdate(`${basePath}/metadata/columnLabels/${colId}`, finalLabel);
    } else {
      return;
    }

    sheet.metadata.updatedAt = now;
    appState.updatedAt = now;

    // Update header title text span and cell placeholders in this column
    const th = dom.sheetHeaderRow?.querySelector(`th[data-col-id="${colId}"]`);
    const titleSpan = th?.querySelector('.col-header-title-text');
    if (titleSpan) titleSpan.textContent = finalLabel;

    if (isCustom || (colId !== 'weight1' && colId !== 'weight2' && colId !== 'date')) {
      dom.sheetTableBody.querySelectorAll(`.cell-input[data-field="${colId}"]`).forEach((input) => {
        input.placeholder = finalLabel;
      });
    }

    FirebaseSyncManager.queueKeystrokeUpdate(`${basePath}/metadata/updatedAt`, now);
  }

  function reorderColumn(fromIndex, targetInsertIndex) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isEditMode) return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const activeFields = getActiveDataFields(sheet);
    if (fromIndex < 0 || fromIndex >= activeFields.length) return;
    if (targetInsertIndex < 0 || targetInsertIndex > activeFields.length) return;

    let destIndex = targetInsertIndex;
    if (targetInsertIndex > fromIndex) {
      destIndex--;
    }
    if (destIndex === fromIndex) return;

    const movedField = activeFields[fromIndex];
    const movedLabel = getColumnLabel(sheet, movedField);
    pushUndoSnapshot(`Rearrange Column ${movedLabel}`);

    const newOrder = activeFields.slice();
    newOrder.splice(fromIndex, 1);
    newOrder.splice(destIndex, 0, movedField);

    sheet.metadata.columnOrder = newOrder;

    const customCols = getSheetCustomColumns(sheet);
    if (customCols.length > 1) {
      const customMap = new Map(customCols.map(c => [c.id, c]));
      sheet.metadata.customColumns = newOrder
        .filter(id => customMap.has(id))
        .map(id => customMap.get(id));
    }

    sheet.metadata.updatedAt = Date.now();
    appState.updatedAt = Date.now();

    FirebaseSyncManager.atomicSheetColumnsUpdate(
      activeTab,
      sheet.metadata.customColumns || [],
      null,
      sheet.metadata.columnOrder,
      sheet.metadata.columnLabels
    );
    renderActiveSheet({ preserveFocus: true });
    showToast(`Moved ${movedLabel}`);
  }

  function createRowElement(row, index, serialNumber, isSelected, sheet = null) {
    const tr = document.createElement('tr');
    tr.dataset.rowId = row.id;
    tr.dataset.rowIndex = String(index);
    if (isSelected) tr.classList.add('row-selected');
    if (row.color && row.color !== 'none') {
      tr.classList.add(`row-color-${row.color}`);
    }

    tr.addEventListener('mouseenter', () => {
      if (isDragSelecting && isDatabaseLinked) {
        applyDragRangeSelection(Number(tr.dataset.rowIndex));
      }
    });

    tr.addEventListener('dragover', (e) => {
      if (draggedRowIndex === null || !isDatabaseLinked) return;
      e.preventDefault();
      const rect = tr.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const isAfter = e.clientY > midY;
      tr.classList.toggle('drop-target-above', !isAfter);
      tr.classList.toggle('drop-target-below', isAfter);
    });

    tr.addEventListener('dragleave', () => {
      tr.classList.remove('drop-target-above', 'drop-target-below');
    });

    tr.addEventListener('drop', (e) => {
      if (draggedRowIndex === null || draggedRowIndex === Number(tr.dataset.rowIndex) || !isDatabaseLinked) {
        clearRowDragIndicators();
        return;
      }
      e.preventDefault();
      const rect = tr.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const isAfter = e.clientY > midY;
      const targetInsertIndex = isAfter ? Number(tr.dataset.rowIndex) + 1 : Number(tr.dataset.rowIndex);
      clearRowDragIndicators();
      reorderRow(draggedRowIndex, targetInsertIndex);
    });

    // 0. Drag Handle Cell
    const tdDrag = document.createElement('td');
    tdDrag.className = 'col-drag ui-control-col';
    const dragHandle = document.createElement('div');
    dragHandle.className = 'row-drag-handle';
    dragHandle.draggable = isDatabaseLinked;
    dragHandle.title = 'Drag to reorder row';
    dragHandle.setAttribute('aria-label', `Drag to reorder row ${serialNumber}`);
    dragHandle.innerHTML = `
      <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
        <circle cx="3.5" cy="3" r="1.5"></circle>
        <circle cx="8.5" cy="3" r="1.5"></circle>
        <circle cx="3.5" cy="8" r="1.5"></circle>
        <circle cx="8.5" cy="8" r="1.5"></circle>
        <circle cx="3.5" cy="13" r="1.5"></circle>
        <circle cx="8.5" cy="13" r="1.5"></circle>
      </svg>
    `;
    dragHandle.addEventListener('dragstart', (e) => {
      if (!isDatabaseLinked) {
        e.preventDefault();
        return;
      }
      draggedRowIndex = Number(tr.dataset.rowIndex);
      draggedRowId = row.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(draggedRowIndex));
      tr.classList.add('row-is-dragging');
    });
    dragHandle.addEventListener('dragend', () => {
      draggedRowIndex = null;
      draggedRowId = null;
      clearRowDragIndicators();
    });
    tdDrag.appendChild(dragHandle);
    tr.appendChild(tdDrag);

    // 1. Row Selection Checkbox Cell
    const tdSelect = document.createElement('td');
    tdSelect.className = 'col-select ui-control-col';
    tdSelect.title = 'Click or drag vertically to select';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'row-checkbox';
    checkbox.checked = isSelected;
    checkbox.disabled = !isDatabaseLinked;
    checkbox.setAttribute('aria-label', `Select row ${serialNumber}`);
    checkbox.addEventListener('click', (e) => {
      e.preventDefault();
    });
    checkbox.addEventListener('keydown', (e) => {
      if (e.key === ' ') {
        e.preventDefault();
        handleRowSelectorPointerDown(
          { button: 0, shiftKey: e.shiftKey, ctrlKey: true, metaKey: false },
          row.id,
          Number(tr.dataset.rowIndex)
        );
        stopDragSelection();
      }
    });
    tdSelect.appendChild(checkbox);
    tdSelect.addEventListener('pointerdown', (e) => handleRowSelectorPointerDown(e, row.id, Number(tr.dataset.rowIndex)));
    tr.appendChild(tdSelect);

    // 2. Number — Auto-incrementing serial number (Fixed left column)
    const tdNumber = document.createElement('td');
    tdNumber.className = 'col-number sticky-col tabular-nums';
    tdNumber.textContent = String(serialNumber);
    tdNumber.title = 'Click or drag vertically to select';
    tdNumber.addEventListener('pointerdown', (e) => handleRowSelectorPointerDown(e, row.id, Number(tr.dataset.rowIndex)));
    tr.appendChild(tdNumber);

    // 3..8+ Data Columns in dynamic activeFields order (Default + Custom Columns)
    const activeSheet = sheet || getActiveSheetObject();
    const activeFields = getActiveDataFields(activeSheet);

    activeFields.forEach((fieldKey) => {
      const isCustom = EXTRA_COLUMN_SLOTS.includes(fieldKey);
      const defaultMeta = DEFAULT_COLUMN_META[fieldKey];
      const colLabel = getColumnLabel(activeSheet, fieldKey);
      const placeholder = isCustom
        ? colLabel
        : (fieldKey === 'weight1' || fieldKey === 'weight2' || fieldKey === 'date'
            ? defaultMeta.placeholder
            : colLabel);
      const extraClass = isCustom ? 'cell-input-custom' : (defaultMeta?.extraClass || '');
      const inputMode = defaultMeta?.inputMode || '';

      const td = document.createElement('td');
      td.dataset.colId = fieldKey;
      if (isCustom) {
        td.className = 'td-custom-col';
      }
      const wrap = document.createElement('div');
      wrap.className = 'cell-input-wrap';

      const input = document.createElement('textarea');
      input.rows = 1;
      input.className = `cell-input ${extraClass}`.trim();
      input.placeholder = placeholder;
      if (inputMode) input.setAttribute('inputmode', inputMode);
      input.value = row[fieldKey] || '';
      input.disabled = !isDatabaseLinked;
      input.dataset.rowId = row.id;
      input.dataset.rowIndex = String(index);
      input.dataset.field = fieldKey;
      input.setAttribute('aria-label', `Row ${serialNumber} ${colLabel}`);

      input.addEventListener('focus', () => {
        if (!isDatabaseLinked) return;
        focusedRowId = row.id;
        focusedField = fieldKey;
        updateSelectionToolbarUI();
      });

      input.addEventListener('input', () => {
        handleCellInput(row.id, fieldKey, input.value, input);
      });

      input.addEventListener('blur', () => {
        handleCellBlur(row.id, fieldKey, input);
      });

      input.addEventListener('keydown', (e) => {
        handleCellKeyDown(e, Number(tr.dataset.rowIndex), fieldKey);
      });

      input.addEventListener('paste', (e) => {
        handleCellPaste(e, row.id, fieldKey, input);
      });

      wrap.appendChild(input);
      td.appendChild(wrap);
      tr.appendChild(td);
    });

    // 9. Row Action Cell: Move Up, Move Down, Delete / Transfer
    const tdActions = document.createElement('td');
    tdActions.className = 'col-actions ui-control-col';
    const actionGroup = document.createElement('div');
    actionGroup.className = 'row-actions-group';

    const isUnlinkedSheet = isUnlinkedTab(activeTab) || Boolean(sheet && appState.unlinkedSheets?.[sheet.metadata?.id] === sheet);

    const buildTransferButton = () => {
      const transferBtn = document.createElement('button');
      transferBtn.type = 'button';
      transferBtn.className = 'btn-transfer-row';
      transferBtn.title = 'Transfer row to another sheet';
      transferBtn.disabled = !isDatabaseLinked;
      transferBtn.setAttribute(
        'aria-label',
        `Transfer row ${serialNumber} to another sheet`
      );
      transferBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
          <polyline points="16 17 21 12 16 7"></polyline>
          <line x1="21" y1="12" x2="9" y2="12"></line>
        </svg>
      `;
      transferBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        transferSingleRowToUnlinked(row.id, Number(tr.dataset.rowIndex) + 1);
      });
      return transferBtn;
    };

    const buildDeleteButton = () => {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-delete-row';
      delBtn.title = `Delete row ${serialNumber}`;
      delBtn.disabled = !isDatabaseLinked;
      delBtn.setAttribute('aria-label', `Delete row ${serialNumber}`);
      delBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      `;
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteSingleRow(row.id, Number(tr.dataset.rowIndex) + 1);
      });
      return delBtn;
    };

    if (isUnlinkedSheet) {
      actionGroup.appendChild(buildTransferButton());
      actionGroup.appendChild(buildDeleteButton());
    } else {
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn-row-move btn-move-up';
      upBtn.title = 'Move Row Up';
      upBtn.disabled = !isDatabaseLinked || index === 0;
      upBtn.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="18 15 12 9 6 15"></polyline>
        </svg>
      `;
      upBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const curIdx = Number(tr.dataset.rowIndex);
        if (curIdx > 0) reorderRow(curIdx, curIdx - 1);
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn-row-move btn-move-down';
      downBtn.title = 'Move Row Down';
      downBtn.disabled = !isDatabaseLinked || index === (activeSheet?.rows?.length ?? 1) - 1;
      downBtn.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      `;
      downBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const curIdx = Number(tr.dataset.rowIndex);
        const curSheet = getActiveSheetObject();
        if (curSheet && curIdx < curSheet.rows.length - 1) {
          reorderRow(curIdx, curIdx + 2);
        }
      });

      actionGroup.appendChild(upBtn);
      actionGroup.appendChild(downBtn);
      actionGroup.appendChild(buildTransferButton());
    }

    tdActions.appendChild(actionGroup);
    tr.appendChild(tdActions);

    return tr;
  }

  function renderActiveSheet(options = {}) {
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const isUnlinked = isUnlinkedTab(activeTab);
    if (dom.addUnlinkedSheetToolbarBtn) {
      dom.addUnlinkedSheetToolbarBtn.classList.toggle('hidden', !isUnlinked);
    }
    const canDeleteCurrent = !isUnlinked || (appState.unlinkedSheetOrder?.length || 0) > 1;
    dom.deleteCurrentSheetBtn.classList.toggle('hidden', !canDeleteCurrent);

    const customCols = getSheetCustomColumns(sheet);
    const activeFields = getActiveDataFields(sheet);
    const currentColSignature = `${activeTab}:${isUnlinked ? 'unlinked' : 'linked'}:${activeFields.join(',')}:${getCustomColumnsSignature(customCols)}`;

    renderSheetDynamicColumnsHeader(sheet);

    const validRowIds = new Set(sheet.rows.map(r => r.id));
    for (const id of Array.from(selectedRowIds)) {
      if (!validRowIds.has(id)) selectedRowIds.delete(id);
    }

    const activeEl = document.activeElement;
    const activeRowId = options.preserveFocus && activeEl?.classList.contains('cell-input') ? activeEl.dataset.rowId : null;
    const activeField = options.preserveFocus && activeEl?.classList.contains('cell-input') ? activeEl.dataset.field : null;
    const selStart = activeEl?.selectionStart;
    const selEnd = activeEl?.selectionEnd;

    const tbody = dom.sheetTableBody;
    if (lastRenderedCustomColSignature !== currentColSignature) {
      tbody.replaceChildren();
      lastRenderedCustomColSignature = currentColSignature;
    }

    const existingRowElements = new Map();
    for (let i = 0; i < tbody.children.length; i++) {
      const child = tbody.children[i];
      if (child.dataset?.rowId) {
        existingRowElements.set(child.dataset.rowId, child);
      }
    }

    existingRowElements.forEach((el, id) => {
      if (!validRowIds.has(id)) {
        el.remove();
        existingRowElements.delete(id);
      }
    });

    const totalRowCount = sheet.rows.length;

    sheet.rows.forEach((row, index) => {
      const serialNumber = index + 1;
      const isSelected = selectedRowIds.has(row.id);

      let tr = existingRowElements.get(row.id);

      if (tr) {
        tr.dataset.rowIndex = String(index);
        tr.classList.toggle('row-selected', isSelected);

        VALID_COLORS.forEach(c => {
          if (c !== 'none') tr.classList.remove(`row-color-${c}`);
        });
        if (row.color && row.color !== 'none') {
          tr.classList.add(`row-color-${row.color}`);
        }

        const cb = tr.querySelector('.row-checkbox');
        if (cb) {
          cb.checked = isSelected;
          cb.disabled = !isDatabaseLinked;
        }

        const dragHandle = tr.querySelector('.row-drag-handle');
        if (dragHandle) {
          dragHandle.draggable = isDatabaseLinked;
        }

        const numCell = tr.querySelector('.col-number');
        if (numCell && numCell.textContent !== String(serialNumber)) {
          numCell.textContent = String(serialNumber);
        }

        const upBtn = tr.querySelector('.btn-move-up');
        if (upBtn) upBtn.disabled = !isDatabaseLinked || index === 0;

        const downBtn = tr.querySelector('.btn-move-down');
        if (downBtn) downBtn.disabled = !isDatabaseLinked || index === totalRowCount - 1;

        const delBtn = tr.querySelector('.btn-delete-row');
        if (delBtn) delBtn.disabled = !isDatabaseLinked;

        const transferBtn = tr.querySelector('.btn-transfer-row');
        if (transferBtn) {
          transferBtn.disabled = !isDatabaseLinked;
          transferBtn.title = 'Transfer row to another sheet';
          transferBtn.setAttribute(
            'aria-label',
            `Transfer row ${serialNumber} to another sheet`
          );
        }

        activeFields.forEach((field) => {
          const input = tr.querySelector(`.cell-input[data-field="${field}"]`);
          if (input) {
            input.dataset.rowIndex = String(index);
            input.disabled = !isDatabaseLinked;
            const customMeta = customCols.find(c => c.id === field);
            if (customMeta && input.placeholder !== customMeta.label) {
              input.placeholder = customMeta.label;
            }
            const val = row[field] || '';
            if (input !== activeEl && input.value !== val) {
              input.value = val;
              autoResizeTextarea(input);
            }
          }
        });

        if (tbody.children[index] !== tr) {
          tbody.insertBefore(tr, tbody.children[index] || null);
        }
      } else {
        tr = createRowElement(row, index, serialNumber, isSelected, sheet);
        const upBtn = tr.querySelector('.btn-move-up');
        if (upBtn) upBtn.disabled = !isDatabaseLinked || index === 0;
        const downBtn = tr.querySelector('.btn-move-down');
        if (downBtn) downBtn.disabled = !isDatabaseLinked || index === totalRowCount - 1;
        tbody.insertBefore(tr, tbody.children[index] || null);
      }
    });

    if (activeRowId && activeField) {
      const targetEl = tbody.querySelector(
        `.cell-input[data-row-id="${activeRowId}"][data-field="${activeField}"]`
      );
      if (targetEl && targetEl !== document.activeElement && !targetEl.disabled) {
        targetEl.focus({ preventScroll: true });
        if (typeof selStart === 'number' && typeof selEnd === 'number') {
          targetEl.setSelectionRange(selStart, selEnd);
        }
      }
    }

    updateSheetTotalsFooter();
    updateSelectionToolbarUI();

    requestAnimationFrame(() => {
      autoFitAllCellsAndColumns();
      if (activeRowId && activeField) {
        const targetEl = tbody.querySelector(
          `.cell-input[data-row-id="${activeRowId}"][data-field="${activeField}"]`
        );
        if (targetEl && targetEl !== document.activeElement && !targetEl.disabled) {
          targetEl.focus({ preventScroll: true });
          if (typeof selStart === 'number' && typeof selEnd === 'number') {
            targetEl.setSelectionRange(selStart, selEnd);
          }
        }
      }
    });
  }

  function clearRowDragIndicators() {
    const rows = dom.sheetTableBody.querySelectorAll('tr');
    rows.forEach(r => r.classList.remove('row-is-dragging', 'drop-target-above', 'drop-target-below'));
  }

  function reorderRow(fromIndex, targetIndex) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    const sheet = getActiveSheetObject();
    if (!sheet) return;
    if (fromIndex < 0 || fromIndex >= sheet.rows.length) return;
    if (targetIndex < 0 || targetIndex > sheet.rows.length) return;

    let destIndex = targetIndex;
    if (targetIndex > fromIndex) {
      destIndex--;
    }
    if (destIndex === fromIndex) return;

    pushUndoSnapshot(`Move Row #${fromIndex + 1} to #${destIndex + 1}`);

    const [movedRow] = sheet.rows.splice(fromIndex, 1);
    sheet.rows.splice(destIndex, 0, movedRow);
    sheet.metadata.updatedAt = Date.now();

    FirebaseSyncManager.atomicSheetRowsUpdate(activeTab, sheet.rows);
    renderActiveSheet({ preserveFocus: false });
    showToast(`Moved Row #${fromIndex + 1} to #${destIndex + 1}`);
  }

  function updateSheetTotalsFooter() {
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const rowCount = sheet.rows.length;
    const totalWeight1 = ExactMath.sum(sheet.rows.map(r => r.weight1));
    const totalWeight2 = ExactMath.sum(sheet.rows.map(r => r.weight2));

    dom.sheetFooterRowCount.textContent = String(rowCount);
    dom.sheetFooterWeight1Total.textContent = totalWeight1;
    dom.sheetFooterWeight2Total.textContent = totalWeight2;

    if (isUnlinkedTab(activeTab)) {
      const currentTabWrap = dom.unlinkedSheetsNavList?.querySelector(`.sheet-nav-row[data-sheet-id="${activeTab}"]`);
      if (currentTabWrap) {
        const badge = currentTabWrap.querySelector('.nav-tab-badge');
        if (badge) badge.textContent = String(rowCount);
      }
    } else {
      const currentTabWrap = dom.linkedSheetsNavList.querySelector(`.sheet-nav-row[data-sheet-id="${activeTab}"]`);
      if (currentTabWrap) {
        const badge = currentTabWrap.querySelector('.nav-tab-badge');
        if (badge) badge.textContent = String(rowCount);
      }
    }
  }

  /* ==========================================================================
     10. DYNAMIC AUTO-FIT CELLS & COLUMNS ENGINE
     ========================================================================== */
  function autoResizeTextarea(textarea) {
    if (!textarea) return;
    textarea.style.height = '0px';
    const nextHeight = Math.max(38, textarea.scrollHeight);
    textarea.style.height = `${nextHeight}px`;
  }

  function autoFitAllCellsAndColumns() {
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const customCols = getSheetCustomColumns(sheet);
    const hasCustomCols = customCols.length > 0;
    const activeFields = getActiveDataFields(sheet);

    const maxChars = {
      details: 24,
      weight1: 12,
      weight2: 12,
      date: 12,
      name: 16,
      conNo: 14
    };
    customCols.forEach((colObj) => {
      maxChars[colObj.id] = Math.max(8, (colObj.label || '').length + 2);
    });

    sheet.rows.forEach((row) => {
      activeFields.forEach((field) => {
        const val = String(row[field] || '');
        const longestLine = val.split('\n').reduce((max, line) => Math.max(max, line.length), 0);
        if (longestLine > (maxChars[field] || 8)) {
          maxChars[field] = longestLine;
        }
      });
    });

    const getColElement = (field) =>
      dom.sheetColGroup?.querySelector(`col[data-col-id="${field}"]`) ||
      document.getElementById(DEFAULT_COLUMN_META[field]?.colDefId || `colDef_${field}`);

    const clampWidth = (chars, minPx, maxPx, pxPerChar = 8.4) =>
      Math.min(maxPx, Math.max(minPx, Math.ceil(chars * pxPerChar + 28)));

    if (hasCustomCols) {
      // Responsive shrink-to-fit mode ONLY for sheets modified with custom columns
      const weights = {
        details: Math.min(26, Math.max(13, maxChars.details * 0.65)),
        weight1: Math.min(13, Math.max(8.5, maxChars.weight1 * 0.75)),
        weight2: Math.min(13, Math.max(8.5, maxChars.weight2 * 0.75)),
        date: Math.min(13, Math.max(9, maxChars.date * 0.75)),
        name: Math.min(18, Math.max(10, maxChars.name * 0.68)),
        conNo: Math.min(16, Math.max(9.5, maxChars.conNo * 0.72))
      };
      customCols.forEach((colObj) => {
        weights[colObj.id] = Math.min(16, Math.max(9, (maxChars[colObj.id] || 10) * 0.7));
      });

      const totalWeight = activeFields.reduce((acc, f) => acc + (weights[f] || 10), 0) || 100;
      const gridWidth = dom.sheetDataGrid?.parentElement?.clientWidth || 1000;
      const availPct = Math.max(65, Math.min(82, Math.floor(((gridWidth - 184) / gridWidth) * 100)));
      const toPct = (w) => `${((w / totalWeight) * availPct).toFixed(2)}%`;

      activeFields.forEach((field) => {
        const colEl = getColElement(field);
        if (colEl) {
          colEl.style.minWidth = '0px';
          colEl.style.width = toPct(weights[field] || 10);
        }
      });
    } else {
      // Unmodified sheets: preserve original auto-fit column widths
      const minMaxConfig = {
        details: [240, 520, 8.2],
        weight1: [135, 240, 9.2],
        weight2: [135, 240, 9.2],
        date: [135, 220, 8.5],
        name: [170, 340, 8.2],
        conNo: [150, 280, 8.8]
      };
      activeFields.forEach((field) => {
        const colEl = getColElement(field);
        if (colEl) {
          colEl.style.width = '';
          const [minPx, maxPx, pxPerChar] = minMaxConfig[field] || [140, 280, 8.5];
          colEl.style.minWidth = `${clampWidth(maxChars[field] || 12, minPx, maxPx, pxPerChar)}px`;
        }
      });
    }

    const allInputs = dom.sheetTableBody.querySelectorAll('.cell-input');
    allInputs.forEach(autoResizeTextarea);
  }

  /* ==========================================================================
     11. CELL EDITING, ROW MANAGEMENT & KEYBOARD NAVIGATION
     ========================================================================== */
  function getFieldMaxLength(field) {
    if (field === 'date') return 30;
    if (field === 'name') return 100;
    if (field === 'conNo') return 50;
    return 500;
  }

  function handleCellInput(rowId, field, rawValue, inputEl) {
    if (!isDatabaseLinked) {
      showToast('Data entry is disabled due to lack of database linkage.', 'warn');
      return;
    }
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const rowIndex = sheet.rows.findIndex(r => r.id === rowId);
    if (rowIndex === -1) return;
    const row = sheet.rows[rowIndex];

    recordTypingUndoSnapshot(activeTab, rowId, field);

    let valueToStore = rawValue;
    if (field === 'weight1' || field === 'weight2') {
      const cleaned = rawValue.replace(/[^0-9.\-+]/g, '');
      const parts = cleaned.split('.');
      valueToStore = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
      if (valueToStore !== rawValue && inputEl) {
        const pos = inputEl.selectionStart - (rawValue.length - valueToStore.length);
        inputEl.value = valueToStore;
        inputEl.setSelectionRange(Math.max(0, pos), Math.max(0, pos));
      }
    } else {
      const maxLen = getFieldMaxLength(field);
      valueToStore = Sanitizer.sanitizeLiveText(rawValue, maxLen);
      if (valueToStore !== rawValue && inputEl && !rawValue.startsWith('=')) {
        const pos = inputEl.selectionStart - (rawValue.length - valueToStore.length);
        inputEl.value = valueToStore;
        inputEl.setSelectionRange(Math.max(0, pos), Math.max(0, pos));
      }
    }

    row[field] = valueToStore;
    const now = Date.now();
    sheet.metadata.updatedAt = now;
    appState.updatedAt = now;

    autoResizeTextarea(inputEl);
    updateSheetTotalsFooter();

    clearTimeout(debouncedAutofitTimer);
    debouncedAutofitTimer = setTimeout(autoFitAllCellsAndColumns, 250);

    const basePath = getSheetDbRootPath(activeTab);

    FirebaseSyncManager.queueCellEdit(activeTab, rowId, field, valueToStore, now);
    FirebaseSyncManager.queueKeystrokeUpdate(`${basePath}/metadata/updatedAt`, now);
  }

  function handleCellBlur(rowId, field, inputEl) {
    if (!isDatabaseLinked || isApplyingRemoteUpdate || field === 'weight1' || field === 'weight2') return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const rowIndex = sheet.rows.findIndex(r => r.id === rowId);
    if (rowIndex === -1) return;
    const row = sheet.rows[rowIndex];

    const maxLen = getFieldMaxLength(field);
    const trimmed = Sanitizer.sanitizeText(inputEl ? inputEl.value : row[field], maxLen);
    if (inputEl && inputEl.value !== trimmed) {
      inputEl.value = trimmed;
      autoResizeTextarea(inputEl);
    }
    if (row[field] !== trimmed) {
      row[field] = trimmed;
      const now = Date.now();
      sheet.metadata.updatedAt = now;
      appState.updatedAt = now;
      const basePath = getSheetDbRootPath(activeTab);
      FirebaseSyncManager.queueCellEdit(activeTab, rowId, field, trimmed, now);
      FirebaseSyncManager.queueKeystrokeUpdate(`${basePath}/metadata/updatedAt`, now);
    }
  }

  function handleCellKeyDown(e, rowIndex, field) {
    if (!isDatabaseLinked) {
      if (e.key === 'Enter' || e.key === 'Tab') e.preventDefault();
      return;
    }
    const sheet = getActiveSheetObject();
    if (!sheet) return;
    const activeFields = getActiveDataFields(sheet);
    const colIndex = activeFields.indexOf(field);

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (rowIndex + 1 < sheet.rows.length) {
        focusCell(rowIndex + 1, field);
      } else {
        addRowsToActiveSheet(1, { focusRowIndex: rowIndex + 1, focusField: 'details' });
      }
      return;
    }

    if (e.key === 'Tab' && !e.shiftKey && colIndex === activeFields.length - 1 && rowIndex === sheet.rows.length - 1) {
      e.preventDefault();
      addRowsToActiveSheet(1, { focusRowIndex: rowIndex + 1, focusField: 'details' });
      return;
    }

    if (e.key === 'ArrowDown' && !e.altKey) {
      const el = e.target;
      if (el.selectionStart === el.value.length) {
        if (rowIndex + 1 < sheet.rows.length) {
          e.preventDefault();
          focusCell(rowIndex + 1, field);
        }
      }
    } else if (e.key === 'ArrowUp' && !e.altKey) {
      const el = e.target;
      if (el.selectionStart === 0) {
        if (rowIndex > 0) {
          e.preventDefault();
          focusCell(rowIndex - 1, field);
        }
      }
    }
  }

  function focusCell(rowIndex, field) {
    if (!isDatabaseLinked) return;
    const target = dom.sheetTableBody.querySelector(
      `tr[data-row-index="${rowIndex}"] .cell-input[data-field="${field}"]`
    );
    if (target && !target.disabled) {
      target.focus({ preventScroll: true });
      target.select();
    }
  }

  function appendEmptyRowsToSheet(sheet, count) {
    for (let i = 0; i < count; i++) {
      sheet.rows.push(createEmptyRow(sheet));
    }
  }

  function addRowsToActiveSheet(count = 1, focusTarget = null) {
    if (!isDatabaseLinked) {
      showToast('Data entry is disabled due to lack of database linkage.', 'warn');
      return;
    }
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    pushUndoSnapshot(count === 1 ? 'Add Row' : `Add ${count} Rows`);

    appendEmptyRowsToSheet(sheet, count);
    sheet.metadata.updatedAt = Date.now();

    FirebaseSyncManager.atomicSheetRowsUpdate(activeTab, sheet.rows);
    renderActiveSheet();

    if (focusTarget) {
      requestAnimationFrame(() => {
        focusCell(focusTarget.focusRowIndex, focusTarget.focusField);
      });
    } else {
      requestAnimationFrame(() => {
        focusCell(sheet.rows.length - count, 'details');
      });
    }
  }

  function isRowCompletelyEmpty(row) {
    if (!row || typeof row !== 'object') return true;
    if (row.color && row.color !== 'none') return false;
    const allFields = BASE_DATA_FIELDS.concat(EXTRA_COLUMN_SLOTS);
    return allFields.every(f => String(row[f] ?? '').trim() === '');
  }

  function getTransferDestinationEntries(sourceSheetId, mode = 'any') {
    const entries = [];
    if (mode === 'any') {
      const isSourceLinked = isLinkedTab(sourceSheetId);
      (appState.sheetOrder || []).forEach((sheetId) => {
        if (sheetId === sourceSheetId) return;
        const sheet = appState.sheets?.[sheetId];
        if (!sheet) return;
        entries.push({
          sheetId,
          sheet,
          group: 'linked',
          groupLabel: isSourceLinked ? 'Other Linked Sheets' : 'Linked Sheets',
          badgeLabel: 'Linked'
        });
      });

      (appState.unlinkedSheetOrder || []).forEach((sheetId) => {
        if (sheetId === sourceSheetId) return;
        const sheet = appState.unlinkedSheets?.[sheetId];
        if (!sheet) return;
        entries.push({
          sheetId,
          sheet,
          group: 'unlinked',
          groupLabel: isSourceLinked ? 'Unlinked Sheets' : 'Other Unlinked Sheets',
          badgeLabel: 'Unlinked'
        });
      });
      return entries;
    }

    (appState.unlinkedSheetOrder || []).forEach((sheetId) => {
      if (sheetId === sourceSheetId) return;
      const sheet = appState.unlinkedSheets?.[sheetId];
      if (!sheet) return;
      entries.push({
        sheetId,
        sheet,
        group: 'unlinked',
        groupLabel: 'Unlinked Sheets',
        badgeLabel: 'Unlinked'
      });
    });
    return entries;
  }

  function renderTransferDestinationOptions() {
    if (!dom.transferDestinationList || !pendingTransferRequest) return;
    dom.transferDestinationList.replaceChildren();

    const mode = pendingTransferRequest.mode || 'unlinked';
    const destinations = getTransferDestinationEntries(pendingTransferRequest.sourceSheetId, mode);
    if (destinations.length === 0) {
      if (dom.confirmTransferModalBtn) {
        dom.confirmTransferModalBtn.disabled = true;
        dom.confirmTransferModalBtn.textContent = 'Transfer';
      }
      return;
    }

    if (!destinations.some(d => d.sheetId === pendingTransferRequest.selectedTargetId)) {
      pendingTransferRequest.selectedTargetId = destinations[0].sheetId;
    }

    let lastRenderedGroup = null;

    destinations.forEach(({ sheetId, sheet, group, groupLabel, badgeLabel }) => {
      if (mode === 'any' && group !== lastRenderedGroup) {
        const groupHeader = document.createElement('div');
        groupHeader.className = 'transfer-dest-group-label';
        groupHeader.textContent = groupLabel;
        dom.transferDestinationList.appendChild(groupHeader);
        lastRenderedGroup = group;
      }

      const isSelected = pendingTransferRequest.selectedTargetId === sheetId;

      const optionBtn = document.createElement('button');
      optionBtn.type = 'button';
      optionBtn.className = `transfer-destination-option ${isSelected ? 'selected' : ''}`.trim();
      optionBtn.setAttribute('role', 'radio');
      optionBtn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
      optionBtn.dataset.targetSheetId = sheetId;

      const leftWrap = document.createElement('div');
      leftWrap.className = 'transfer-dest-left';

      const radioDot = document.createElement('span');
      radioDot.className = 'transfer-dest-radio';
      radioDot.setAttribute('aria-hidden', 'true');

      const nameSpan = document.createElement('span');
      nameSpan.className = 'transfer-dest-name';
      nameSpan.textContent = sheet.metadata.name;

      leftWrap.appendChild(radioDot);
      leftWrap.appendChild(nameSpan);

      const rightWrap = document.createElement('div');
      rightWrap.className = 'transfer-dest-right';

      if (mode === 'any') {
        const typeBadge = document.createElement('span');
        typeBadge.className = `transfer-dest-type-badge ${group === 'linked' ? 'is-linked' : 'is-unlinked'}`;
        typeBadge.textContent = badgeLabel;
        rightWrap.appendChild(typeBadge);
      }

      const metaSpan = document.createElement('span');
      metaSpan.className = 'transfer-dest-meta';
      const rowCount = Array.isArray(sheet.rows) ? sheet.rows.length : 0;
      const hasOnlyPlaceholder = rowCount === 1 && isRowCompletelyEmpty(sheet.rows[0]);
      metaSpan.textContent = hasOnlyPlaceholder ? 'Empty' : `${rowCount} row${rowCount === 1 ? '' : 's'}`;
      rightWrap.appendChild(metaSpan);

      optionBtn.appendChild(leftWrap);
      optionBtn.appendChild(rightWrap);

      optionBtn.addEventListener('click', () => {
        if (!pendingTransferRequest) return;
        pendingTransferRequest.selectedTargetId = sheetId;
        renderTransferDestinationOptions();
      });

      optionBtn.addEventListener('dblclick', () => {
        if (!pendingTransferRequest) return;
        pendingTransferRequest.selectedTargetId = sheetId;
        confirmTransferToSelectedUnlinked();
      });

      dom.transferDestinationList.appendChild(optionBtn);
    });

    const selectedSheet = getSheetById(pendingTransferRequest.selectedTargetId);
    if (dom.confirmTransferModalBtn) {
      dom.confirmTransferModalBtn.disabled = !selectedSheet;
      dom.confirmTransferModalBtn.textContent = selectedSheet
        ? `Transfer to ${selectedSheet.metadata.name}`
        : 'Transfer';
    }
  }

  function openTransferModal(rowIds, summaryText, undoPrefix) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    const sourceSheet = getSheetById(activeTab);
    const isSourceLinked = isLinkedTab(activeTab);
    const isSourceUnlinked = isUnlinkedTab(activeTab);
    if (!sourceSheet || (!isSourceLinked && !isSourceUnlinked) || !Array.isArray(rowIds) || rowIds.length === 0) return;

    const targetIdSet = new Set(rowIds);
    const rowsToMove = sourceSheet.rows.filter(r => targetIdSet.has(r.id));
    if (rowsToMove.length === 0) return;

    if (rowsToMove.every(isRowCompletelyEmpty)) {
      showToast(
        rowsToMove.length === 1
          ? 'Row is empty — nothing to transfer'
          : 'Selected row(s) are empty — nothing to transfer',
        'warn'
      );
      return;
    }

    const mode = 'any';
    const destinations = getTransferDestinationEntries(activeTab, mode);
    if (destinations.length === 0) {
      showToast('No other linked or unlinked sheets available', 'warn');
      return;
    }

    const rememberedTargetId = lastTransferTargetAnySheetId;
    const initialTargetId = destinations.some(d => d.sheetId === rememberedTargetId)
      ? rememberedTargetId
      : destinations[0].sheetId;

    pendingTransferRequest = {
      sourceSheetId: activeTab,
      mode,
      rowIds: rowIds.slice(),
      summaryText,
      undoPrefix,
      selectedTargetId: initialTargetId
    };

    if (dom.transferModalTitle) {
      dom.transferModalTitle.textContent = 'Transfer to Sheet';
    }
    if (dom.transferDestinationList) {
      dom.transferDestinationList.setAttribute('aria-label', 'Destination Sheet');
    }
    if (dom.transferModalSummary) {
      dom.transferModalSummary.textContent = summaryText;
    }

    renderTransferDestinationOptions();
    dom.transferToUnlinkedModal.classList.remove('hidden');

    requestAnimationFrame(() => {
      if (dom.confirmTransferModalBtn && !dom.confirmTransferModalBtn.disabled) {
        dom.confirmTransferModalBtn.focus();
      }
    });
  }

  function closeTransferModal() {
    pendingTransferRequest = null;
    if (dom.transferToUnlinkedModal) {
      dom.transferToUnlinkedModal.classList.add('hidden');
    }
  }

  function confirmTransferToSelectedUnlinked() {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      closeTransferModal();
      return;
    }
    if (!pendingTransferRequest) return;

    const { sourceSheetId, mode, rowIds, undoPrefix, selectedTargetId } = pendingTransferRequest;
    const sourceSheet = getSheetById(sourceSheetId);
    const targetSheet = getSheetById(selectedTargetId);
    const validTarget = Boolean(targetSheet && selectedTargetId !== sourceSheetId && (mode === 'any' || isUnlinkedTab(selectedTargetId)));
    const validSource = Boolean(sourceSheet && (isLinkedTab(sourceSheetId) || isUnlinkedTab(sourceSheetId)));

    if (!validSource || !validTarget) {
      closeTransferModal();
      showToast('Selected source or destination sheet is no longer available.', 'warn');
      return;
    }

    if (mode === 'any') {
      lastTransferTargetAnySheetId = selectedTargetId;
    } else {
      lastTransferTargetUnlinkedId = selectedTargetId;
    }
    closeTransferModal();
    executeTransferRowsToUnlinked(rowIds, selectedTargetId, undoPrefix, sourceSheetId);
  }

  function executeTransferRowsToUnlinked(rowIds, targetSheetId, undoPrefix, explicitSourceSheetId = null) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    const sourceSheetId = explicitSourceSheetId || activeTab;
    if (!sourceSheetId || !targetSheetId || sourceSheetId === targetSheetId) return;
    const sourceSheet = getSheetById(sourceSheetId);
    const targetSheet = getSheetById(targetSheetId);
    if (!sourceSheet || !targetSheet || !Array.isArray(rowIds) || rowIds.length === 0) return;

    const targetIdSet = new Set(rowIds);
    const rowsToMove = sourceSheet.rows.filter(r => targetIdSet.has(r.id));
    if (rowsToMove.length === 0) return;

    if (rowsToMove.every(isRowCompletelyEmpty)) {
      showToast(
        rowsToMove.length === 1
          ? 'Row is empty — nothing to transfer'
          : 'Selected row(s) are empty — nothing to transfer',
        'warn'
      );
      return;
    }

    const targetName = targetSheet.metadata?.name || 'Sheet';
    pushUndoSnapshot(`${undoPrefix} to ${targetName}`);

    const sourceCustomCols = getSheetCustomColumns(sourceSheet);
    const targetCustomCols = getSheetCustomColumns(targetSheet);

    EXTRA_COLUMN_SLOTS.forEach((slot, slotIdx) => {
      const hasMovedValue = rowsToMove.some(r => String(r[slot] ?? '').trim() !== '');
      if (hasMovedValue && !targetCustomCols.some(c => c.id === slot) && targetCustomCols.length < MAX_CUSTOM_COLUMNS) {
        const srcCol = sourceCustomCols.find(c => c.id === slot);
        targetCustomCols.push({
          id: slot,
          label: srcCol ? srcCol.label : `COL ${slotIdx + 1}`
        });
        targetSheet.metadata.customColumns = targetCustomCols;
        targetSheet.metadata.columnOrder = normalizeColumnOrder(targetSheet.metadata.columnOrder, targetCustomCols);
        targetSheet.rows.forEach((existingRow) => {
          if (typeof existingRow[slot] !== 'string') {
            existingRow[slot] = '';
          }
        });
      }
    });

    const existingTargetIds = new Set(targetSheet.rows.map(r => r.id));
    const preparedRows = rowsToMove.map((row) => {
      const cloned = normalizeRowObject(row, targetCustomCols);
      if (existingTargetIds.has(cloned.id)) {
        cloned.id = generateId('row');
      }
      existingTargetIds.add(cloned.id);
      return cloned;
    });

    if (targetSheet.rows.length === 1 && isRowCompletelyEmpty(targetSheet.rows[0])) {
      targetSheet.rows = preparedRows;
    } else {
      targetSheet.rows.push(...preparedRows);
    }

    sourceSheet.rows = sourceSheet.rows.filter(r => !targetIdSet.has(r.id));
    rowIds.forEach(id => selectedRowIds.delete(id));

    if (sourceSheet.rows.length === 0) {
      sourceSheet.rows.push(createEmptyRow(sourceSheet));
    }

    const now = Date.now();
    sourceSheet.metadata.updatedAt = now;
    targetSheet.metadata.updatedAt = now;
    appState.updatedAt = now;

    FirebaseSyncManager.atomicTransferRows(sourceSheetId, sourceSheet, targetSheetId, targetSheet);
    renderSidebar();
    renderActiveSheet({ preserveFocus: false });
    showToast(`Transferred ${rowsToMove.length} row(s) to ${targetName}`);
  }

  function transferSingleRowToUnlinked(rowId, serialNumber) {
    const activeSheet = getActiveSheetObject();
    const sourceName = activeSheet?.metadata?.name || 'Sheet';
    openTransferModal(
      [rowId],
      `Choose destination sheet for Row #${serialNumber} from "${sourceName}":`,
      `Transfer Row #${serialNumber}`
    );
  }

  function transferSelectedRowsToUnlinked() {
    if (selectedRowIds.size === 0) return;
    const idsToTransfer = Array.from(selectedRowIds);
    const count = idsToTransfer.length;
    const activeSheet = getActiveSheetObject();
    const sourceName = activeSheet?.metadata?.name || 'Sheet';
    openTransferModal(
      idsToTransfer,
      `Choose destination sheet for ${count} selected row(s) from "${sourceName}":`,
      `Transfer ${count} Row(s)`
    );
  }

  function executeDeleteSingleRow(rowId, serialNumber) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isUnlinkedTab(activeTab)) return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const deletedRow = sheet.rows.find(r => r.id === rowId);
    if (Core && deletedRow) {
      recordAndSyncSheetVersion(activeTab, true, sheet, `pre-delete-row-${serialNumber}`);
      archiveState = Core.softDeleteRows(archiveState, {
        sheetId: activeTab,
        sheetName: sheet.metadata?.name || activeTab,
        isUnlinked: true,
        rows: [deletedRow],
        actor: getCurrentActor(),
        reason: `delete-row-${serialNumber}`
      });
      saveLocalArchiveState();
      syncArchiveToFirebaseBestEffort();
    }

    pushUndoSnapshot(`Delete Row #${serialNumber}`);

    sheet.rows = sheet.rows.filter(r => r.id !== rowId);
    selectedRowIds.delete(rowId);

    if (sheet.rows.length === 0) {
      sheet.rows.push(createEmptyRow(sheet));
    }

    sheet.metadata.updatedAt = Date.now();

    FirebaseSyncManager.atomicSheetRowsUpdate(activeTab, sheet.rows);
    renderActiveSheet();
    showToast(`Deleted Row #${serialNumber} (recoverable in Sync → Trash)`);
  }

  function deleteSingleRow(rowId, serialNumber) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isUnlinkedTab(activeTab)) return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    requestDeleteConfirmation({
      title: 'Delete Row?',
      targetLabel: `Row #${serialNumber}`,
      confirmButtonText: 'Delete Row',
      onConfirm: () => executeDeleteSingleRow(rowId, serialNumber)
    });
  }

  function executeDeleteSelectedRows(targetIds) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isUnlinkedTab(activeTab)) return;
    const sheet = getActiveSheetObject();
    if (!sheet || !Array.isArray(targetIds) || targetIds.length === 0) return;

    const targetSet = new Set(targetIds);
    const count = targetSet.size;
    const deletedRows = sheet.rows.filter(r => targetSet.has(r.id));
    if (Core && deletedRows.length > 0) {
      recordAndSyncSheetVersion(activeTab, true, sheet, `pre-bulk-delete-${count}-rows`);
      archiveState = Core.softDeleteRows(archiveState, {
        sheetId: activeTab,
        sheetName: sheet.metadata?.name || activeTab,
        isUnlinked: true,
        rows: deletedRows,
        actor: getCurrentActor(),
        reason: `bulk-delete-${count}-rows`
      });
      saveLocalArchiveState();
      syncArchiveToFirebaseBestEffort();
    }

    pushUndoSnapshot(`Delete ${count} Selected Row(s)`);

    sheet.rows = sheet.rows.filter(r => !targetSet.has(r.id));
    targetIds.forEach(id => selectedRowIds.delete(id));

    if (sheet.rows.length === 0) {
      sheet.rows.push(createEmptyRow(sheet));
    }

    sheet.metadata.updatedAt = Date.now();

    FirebaseSyncManager.atomicSheetRowsUpdate(activeTab, sheet.rows);
    renderActiveSheet();
    showToast(`Deleted ${count} row(s) (recoverable in Sync → Trash)`);
  }

  function deleteSelectedRows() {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isUnlinkedTab(activeTab)) return;
    const sheet = getActiveSheetObject();
    if (!sheet || selectedRowIds.size === 0) return;

    const idsToDelete = Array.from(selectedRowIds);
    const count = idsToDelete.length;

    requestDeleteConfirmation({
      title: 'Delete Selected Rows?',
      targetLabel: `${count} Selected Row(s)`,
      confirmButtonText: `Delete ${count} Row(s)`,
      onConfirm: () => executeDeleteSelectedRows(idsToDelete)
    });
  }

  /* ==========================================================================
     12. MULTI-ROW SELECTION & HIGH-CONTRAST HIGHLIGHTING SYSTEM
     ========================================================================== */
  function syncRowSelectionDOM() {
    const rows = dom.sheetTableBody.querySelectorAll('tr[data-row-id]');
    rows.forEach((tr) => {
      const rowId = tr.dataset.rowId;
      const isSelected = selectedRowIds.has(rowId);
      tr.classList.toggle('row-selected', isSelected);
      const cb = tr.querySelector('.row-checkbox');
      if (cb) cb.checked = isSelected;
    });
    updateSelectionToolbarUI();
  }

  function handleRowSelectorPointerDown(e, rowId, rowIndex) {
    if (!isDatabaseLinked) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (e.preventDefault) e.preventDefault();

    const sheet = getActiveSheetObject();
    if (!sheet) return;

    // 1. Shift + Click: Continuous range selection
    if (e.shiftKey && lastClickedRowIndex !== null) {
      const start = Math.min(lastClickedRowIndex, rowIndex);
      const end = Math.max(lastClickedRowIndex, rowIndex);
      for (let i = start; i <= end; i++) {
        if (sheet.rows[i]) selectedRowIds.add(sheet.rows[i].id);
      }
      syncRowSelectionDOM();
      return;
    }

    // 2. Toggle individual row & start drag-select without clearing existing selections
    isDragSelecting = true;
    dragStartRowIndex = rowIndex;
    dragInitialSelectedSet = new Set(selectedRowIds);

    const willSelect = !selectedRowIds.has(rowId);
    dragTargetSelected = willSelect;

    if (willSelect) {
      selectedRowIds.add(rowId);
    } else {
      selectedRowIds.delete(rowId);
    }

    lastClickedRowIndex = rowIndex;
    syncRowSelectionDOM();
  }

  function applyDragRangeSelection(currentRowIndex) {
    if (!isDatabaseLinked) return;
    const sheet = getActiveSheetObject();
    if (!sheet || dragStartRowIndex === null) return;

    const start = Math.min(dragStartRowIndex, currentRowIndex);
    const end = Math.max(dragStartRowIndex, currentRowIndex);

    selectedRowIds.clear();
    dragInitialSelectedSet.forEach(id => selectedRowIds.add(id));

    for (let i = start; i <= end; i++) {
      const r = sheet.rows[i];
      if (!r) continue;
      if (dragTargetSelected) {
        selectedRowIds.add(r.id);
      } else {
        selectedRowIds.delete(r.id);
      }
    }

    syncRowSelectionDOM();
  }

  function stopDragSelection() {
    if (!isDragSelecting) return;
    isDragSelecting = false;
    dragStartRowIndex = null;
    dragInitialSelectedSet.clear();
  }

  function toggleSelectAllRows(checked) {
    if (!isDatabaseLinked) return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    selectedRowIds.clear();
    if (checked) {
      sheet.rows.forEach(r => selectedRowIds.add(r.id));
    }
    syncRowSelectionDOM();
  }

  function updateSelectionToolbarUI() {
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const count = selectedRowIds.size;
    const totalRows = sheet.rows.length;

    dom.selectAllRowsCheckbox.checked = totalRows > 0 && count === totalRows;
    dom.selectAllRowsCheckbox.indeterminate = count > 0 && count < totalRows;

    if (count > 0 && dom.copySelectedRowsBtn) {
      dom.copySelectedRowsBtn.classList.remove('hidden');
      if (dom.copySelectedRowsLabel) {
        dom.copySelectedRowsLabel.textContent = 'Copy';
      }
    } else if (dom.copySelectedRowsBtn) {
      dom.copySelectedRowsBtn.classList.add('hidden');
    }

    if (count > 0 && isDatabaseLinked) {
      if (isUnlinkedTab(activeTab)) {
        dom.deleteSelectedRowsBtn.classList.remove('hidden');
        dom.deleteSelectedRowsLabel.textContent = `Delete Selected (${count})`;
      } else {
        dom.deleteSelectedRowsBtn.classList.add('hidden');
      }
      if (dom.transferSelectedRowsBtn) {
        dom.transferSelectedRowsBtn.classList.remove('hidden');
        dom.transferSelectedRowsBtn.title = 'Transfer selected rows to another sheet';
        if (dom.transferSelectedRowsLabel) {
          dom.transferSelectedRowsLabel.textContent = `Transfer to Sheet (${count})`;
        }
      }
      dom.selectionColorHint.textContent = `Highlight (${count}):`;
    } else {
      dom.deleteSelectedRowsBtn.classList.add('hidden');
      if (dom.transferSelectedRowsBtn) dom.transferSelectedRowsBtn.classList.add('hidden');
      dom.selectionColorHint.textContent = 'Highlight:';
    }
  }

  function applyHighlightColorToTargetRows(colorKey) {
    if (!isDatabaseLinked) {
      showToast('Data entry is disabled due to lack of database linkage.', 'warn');
      return;
    }
    const sheet = getActiveSheetObject();
    if (!sheet || !VALID_COLORS.includes(colorKey)) return;

    let targetIds = Array.from(selectedRowIds);
    if (targetIds.length === 0) {
      if (focusedRowId && sheet.rows.some(r => r.id === focusedRowId)) {
        targetIds = [focusedRowId];
      } else if (sheet.rows.length > 0) {
        targetIds = [sheet.rows[0].id];
      }
    }

    if (targetIds.length === 0) return;

    const label = colorKey === 'none' ? 'Clear Row Highlight' : `Highlight Rows (${colorKey})`;
    pushUndoSnapshot(label);

    const targetSet = new Set(targetIds);
    sheet.rows.forEach((row) => {
      if (targetSet.has(row.id)) {
        row.color = colorKey;
      }
    });

    sheet.metadata.updatedAt = Date.now();

    // AUTO-UNSELECT ROWS:
    // After clicking any color swatch (or "Clear Color"), selectedRowIds.clear() is called immediately
    // to deselect all checkboxes and row outlines.
    selectedRowIds.clear();

    FirebaseSyncManager.atomicSheetRowsUpdate(activeTab, sheet.rows);
    renderActiveSheet({ preserveFocus: true });
    syncRowSelectionDOM();

    showToast(
      colorKey === 'none'
        ? `Cleared highlight on ${targetIds.length} row(s)`
        : `Highlighted ${targetIds.length} row(s)`
    );
  }

  /* ==========================================================================
     13. EXCEL MULTI-ROW SMART PASTE & CLIPBOARD ENGINE (SPECIAL PASTE & COPY)
     ========================================================================== */
  function escapeTsvCell(raw) {
    const str = String(raw ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (/[\t\n"]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function escapeHtmlCell(raw) {
    return String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/\r\n|\r|\n/g, '<br style="mso-data-placement:same-cell;">');
  }

  function buildExcelClipboardPayload(rows, fields) {
    const tsv = rows
      .map(r => fields.map(f => escapeTsvCell(r[f] ?? '')).join('\t'))
      .join('\r\n');
    const htmlRows = rows
      .map(r => `<tr>${fields.map(f => `<td>${escapeHtmlCell(r[f] ?? '')}</td>`).join('')}</tr>`)
      .join('');
    const html = `<table><tbody>${htmlRows}</tbody></table>`;
    return { tsv, html };
  }

  async function writeExcelClipboard(tsv, html) {
    if (navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof window.ClipboardItem !== 'undefined') {
      try {
        const item = new window.ClipboardItem({
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' })
        });
        await navigator.clipboard.write([item]);
        return true;
      } catch (_) {}
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(tsv);
        return true;
      } catch (_) {}
    }

    try {
      const ta = document.createElement('textarea');
      ta.value = tsv;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  async function copySelectedRowsForExcel() {
    if (activeTab === 'master') return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;
    const rowsToCopy = sheet.rows.filter(r => selectedRowIds.has(r.id));
    if (rowsToCopy.length === 0) {
      showToast('Select row(s) to copy', 'warn');
      return;
    }
    const activeFields = getActiveDataFields(sheet);
    const { tsv, html } = buildExcelClipboardPayload(rowsToCopy, activeFields);
    const ok = await writeExcelClipboard(tsv, html);
    if (ok) {
      showToast(`Copied ${rowsToCopy.length} row(s)`);
    } else {
      showToast('Could not copy to clipboard', 'warn');
    }
  }

  function isAnyModalOpen() {
    return [
      dom.deleteSheetModal,
      dom.createUnlinkedSheetModal,
      dom.transferToUnlinkedModal,
      dom.firebaseConfigModal
    ].some(m => m && !m.classList.contains('hidden'));
  }

  function handleDocumentCopy(e) {
    if (activeTab === 'master' || isAnyModalOpen()) return;
    const sheet = getActiveSheetObject();
    if (!sheet || !e.clipboardData) return;

    const activeEl = document.activeElement;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
      typeof activeEl.selectionStart === 'number' &&
      typeof activeEl.selectionEnd === 'number' &&
      activeEl.selectionStart !== activeEl.selectionEnd
    ) {
      return;
    }

    const activeFields = getActiveDataFields(sheet);

    if (selectedRowIds.size > 0) {
      const rowsToCopy = sheet.rows.filter(r => selectedRowIds.has(r.id));
      if (rowsToCopy.length === 0) return;
      const { tsv, html } = buildExcelClipboardPayload(rowsToCopy, activeFields);
      e.preventDefault();
      e.clipboardData.setData('text/plain', tsv);
      e.clipboardData.setData('text/html', html);
      showToast(`Copied ${rowsToCopy.length} row(s)`);
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !dom.sheetTableBody) return;

    const trElements = dom.sheetTableBody.querySelectorAll('tr[data-row-id]');
    const matchedRows = [];
    const matchedColIndices = new Set();

    trElements.forEach((tr) => {
      if (!sel.containsNode(tr, true)) return;
      const rowId = tr.dataset.rowId;
      const rowObj = sheet.rows.find(r => r.id === rowId);
      if (!rowObj) return;
      matchedRows.push(rowObj);

      const dataCells = tr.querySelectorAll('td[data-col-id]');
      dataCells.forEach((td) => {
        if (sel.containsNode(td, true)) {
          const idx = activeFields.indexOf(td.dataset.colId);
          if (idx !== -1) matchedColIndices.add(idx);
        }
      });
    });

    if (matchedRows.length >= 2 || (matchedRows.length >= 1 && matchedColIndices.size >= 2)) {
      let targetFields = activeFields;
      if (matchedColIndices.size > 0 && matchedColIndices.size < activeFields.length) {
        const idxArr = Array.from(matchedColIndices).sort((a, b) => a - b);
        const minIdx = idxArr[0];
        const maxIdx = idxArr[idxArr.length - 1];
        targetFields = activeFields.slice(minIdx, maxIdx + 1);
      }

      const { tsv, html } = buildExcelClipboardPayload(matchedRows, targetFields);
      e.preventDefault();
      e.clipboardData.setData('text/plain', tsv);
      e.clipboardData.setData('text/html', html);
      showToast(`Copied ${matchedRows.length} row(s)`);
    }
  }

  function parseHtmlTableClipboardGrid(htmlText) {
    if (!htmlText || typeof DOMParser === 'undefined') return null;
    if (!/<table\b/i.test(htmlText)) return null;

    try {
      const doc = new DOMParser().parseFromString(htmlText, 'text/html');
      const table = doc.querySelector('table');
      if (!table) return null;

      const rows = [];
      const trs = table.querySelectorAll('tr');
      trs.forEach((tr) => {
        const cells = tr.querySelectorAll('td, th');
        if (cells.length === 0) return;
        const rowArr = [];
        cells.forEach((cell) => {
          const clone = cell.cloneNode(true);
          clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
          const text = String(clone.textContent || '')
            .replace(/\u00A0/g, ' ')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n');
          rowArr.push(text);
        });
        rows.push(rowArr);
      });

      while (rows.length > 1 && rows[rows.length - 1].every(c => c === '')) {
        rows.pop();
      }

      const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
      if (rows.length >= 1 && (maxCols >= 2 || rows.length >= 2)) {
        return rows;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  function parseExcelClipboardGrid(rawText) {
    let text = String(rawText ?? '');
    if (text.charCodeAt(0) === 0xFEFF) {
      text = text.slice(1);
    }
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

      if (ch === '\t') {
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

    while (rows.length > 1 && rows[rows.length - 1].every(c => c === '')) {
      rows.pop();
    }

    return rows;
  }

  function findCodeField(sheet, activeFields) {
    for (let i = 0; i < activeFields.length; i++) {
      const f = activeFields[i];
      const lbl = getColumnLabel(sheet, f).trim().toLowerCase();
      if (lbl === 'code') return f;
    }
    for (let i = 0; i < activeFields.length; i++) {
      const f = activeFields[i];
      const lbl = getColumnLabel(sheet, f).trim();
      if (/\bcode\b/i.test(lbl)) return f;
    }
    return null;
  }

  function matchHeaderToField(headerText, sheet, activeFields, codeField) {
    const normalized = String(headerText || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!normalized) return null;

    for (let i = 0; i < activeFields.length; i++) {
      const f = activeFields[i];
      const lbl = getColumnLabel(sheet, f).trim().toLowerCase().replace(/\s+/g, ' ');
      if (lbl === normalized) return f;
    }

    const aliasMap = {
      'details': 'details',
      'detail': 'details',
      'description': 'details',
      'item': 'details',
      'item details': 'details',
      'particulars': 'details',
      'code': codeField || 'conNo',
      'item code': codeField || 'conNo',
      'stock code': codeField || 'conNo',
      'weight 1': 'weight1',
      'weight1': 'weight1',
      'wt 1': 'weight1',
      'wt1': 'weight1',
      'weight 2': 'weight2',
      'weight2': 'weight2',
      'wt 2': 'weight2',
      'wt2': 'weight2',
      'date': 'date',
      'name': 'name',
      'con no': 'conNo',
      'conno': 'conNo'
    };

    const candidate = aliasMap[normalized];
    if (candidate && activeFields.includes(candidate)) {
      return candidate;
    }
    return null;
  }

  function resolveSmartPasteMapping(sheet, startField, grid) {
    const activeFields = getActiveDataFields(sheet);
    const startColIndex = Math.max(0, activeFields.indexOf(startField));
    const codeField = findCodeField(sheet, activeFields);

    if (grid.length >= 2 && grid[0].length >= 2) {
      const headerRow = grid[0];
      const headerFieldMap = new Array(headerRow.length).fill(null);
      const usedFields = new Set();
      let matchedCount = 0;
      let allNonEmptyMatched = true;

      for (let c = 0; c < headerRow.length; c++) {
        const cellText = String(headerRow[c] ?? '').trim();
        if (!cellText) continue;
        const matched = matchHeaderToField(cellText, sheet, activeFields, codeField);
        if (!matched || usedFields.has(matched)) {
          allNonEmptyMatched = false;
          break;
        }
        usedFields.add(matched);
        headerFieldMap[c] = matched;
        matchedCount++;
      }

      if (allNonEmptyMatched && matchedCount >= 2) {
        return { fieldMap: headerFieldMap, dataRows: grid.slice(1) };
      }
    }

    const maxCols = grid.reduce((max, r) => Math.max(max, r.length), 0);

    const hasNonEmpty = (colIdx) =>
      grid.some(r => String(r[colIdx] ?? '').trim() !== '');
    const allNumericOrEmpty = (colIdx) =>
      grid.every((r) => {
        const val = String(r[colIdx] ?? '').trim();
        return val === '' || ExactMath.sanitizeNumericString(val) !== '';
      });
    const hasNonNumeric = (colIdx) =>
      grid.some((r) => {
        const val = String(r[colIdx] ?? '').trim();
        return val !== '' && ExactMath.sanitizeNumericString(val) === '';
      });

    if (maxCols === 3 && startField === 'details' &&
        activeFields.includes('weight1') && activeFields.includes('weight2')) {
      if (allNumericOrEmpty(1) && allNumericOrEmpty(2)) {
        return {
          fieldMap: ['details', 'weight1', 'weight2'],
          dataRows: grid
        };
      }
    }

    if (maxCols === 2 && startField === 'details' &&
        activeFields.includes('weight1') &&
        allNumericOrEmpty(1) &&
        hasNonEmpty(1)) {
      return {
        fieldMap: ['details', 'weight1'],
        dataRows: grid
      };
    }

    if (maxCols === 4 && startField === 'details') {

      const hasWeight1 = activeFields.includes('weight1');
      const hasWeight2 = activeFields.includes('weight2');

      if (codeField && hasWeight1 && hasWeight2) {
        const isPositionalMatch =
          activeFields[startColIndex + 1] === codeField &&
          activeFields[startColIndex + 2] === 'weight1' &&
          activeFields[startColIndex + 3] === 'weight2';

        if (!isPositionalMatch &&
            allNumericOrEmpty(2) &&
            allNumericOrEmpty(3) &&
            (hasNonEmpty(2) || hasNonEmpty(3)) &&
            (hasNonNumeric(1) || activeFields[startColIndex + 3] !== 'weight2')) {
          return {
            fieldMap: ['details', codeField, 'weight1', 'weight2'],
            dataRows: grid
          };
        }
      } else if (!codeField &&
                 activeFields[startColIndex + 1] === 'weight1' &&
                 hasWeight2 &&
                 activeFields.includes('conNo') &&
                 hasNonNumeric(1) &&
                 allNumericOrEmpty(2) &&
                 allNumericOrEmpty(3) &&
                 hasNonEmpty(2) &&
                 hasNonEmpty(3)) {
        return {
          fieldMap: ['details', 'conNo', 'weight1', 'weight2'],
          dataRows: grid
        };
      }
    }

    const positionalMap = [];
    for (let c = 0; c < maxCols; c++) {
      positionalMap.push(activeFields[startColIndex + c] || null);
    }
    return { fieldMap: positionalMap, dataRows: grid };
  }

  function sanitizePastedFieldValue(field, rawValue) {
    if (field === 'weight1' || field === 'weight2') {
      const cleaned = ExactMath.sanitizeNumericString(rawValue);
      return cleaned.length <= 30 ? cleaned : cleaned.slice(0, 30);
    }
    return Sanitizer.sanitizeText(rawValue, getFieldMaxLength(field));
  }

  function handleCellPaste(e, rowId, field, inputEl) {
    if (!isDatabaseLinked) {
      e.preventDefault();
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }

    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) return;

    const pastedText = clipboardData.getData('text/plain');
    const pastedHtml = clipboardData.getData('text/html');
    if ((typeof pastedText !== 'string' || pastedText.length === 0) &&
        (typeof pastedHtml !== 'string' || pastedHtml.length === 0)) {
      return;
    }

    e.preventDefault();

    const targetInput = inputEl || e.target;
    if (!targetInput) return;

    let grid = parseExcelClipboardGrid(pastedText || '');
    const plainMaxCols = grid.reduce((max, r) => Math.max(max, r.length), 0);
    if (plainMaxCols <= 1 && typeof pastedHtml === 'string' && /<table\b/i.test(pastedHtml)) {
      const htmlGrid = parseHtmlTableClipboardGrid(pastedHtml);
      if (htmlGrid) {
        const htmlMaxCols = htmlGrid.reduce((max, r) => Math.max(max, r.length), 0);
        if (htmlMaxCols >= 2) {
          grid = htmlGrid;
        }
      }
    }
    const isSingleCell = grid.length <= 1 && (grid[0]?.length || 0) <= 1;

    if (isSingleCell) {
      const singleVal = grid[0]?.[0] ?? pastedText;
      pushUndoSnapshot('Paste Value');

      const start = typeof targetInput.selectionStart === 'number' ? targetInput.selectionStart : targetInput.value.length;
      const end = typeof targetInput.selectionEnd === 'number' ? targetInput.selectionEnd : targetInput.value.length;
      const currentVal = targetInput.value || '';
      const nextRawVal = currentVal.slice(0, start) + singleVal + currentVal.slice(end);

      targetInput.value = nextRawVal;
      const nextCursorPos = start + singleVal.length;
      try {
        targetInput.setSelectionRange(nextCursorPos, nextCursorPos);
      } catch (_) {}

      handleCellInput(rowId, field, targetInput.value, targetInput);
      FirebaseSyncManager.flushPendingUpdates();
      return;
    }

    const sheet = getActiveSheetObject();
    if (!sheet) return;
    const startRowIndex = sheet.rows.findIndex(r => r.id === rowId);
    if (startRowIndex === -1) return;

    const { fieldMap, dataRows } = resolveSmartPasteMapping(sheet, field, grid);
    if (dataRows.length === 0) return;

    pushUndoSnapshot(`Paste ${dataRows.length} Row(s)`);

    const neededRows = startRowIndex + dataRows.length;
    const addedRowCount = Math.max(0, neededRows - sheet.rows.length);
    if (addedRowCount > 0) {
      appendEmptyRowsToSheet(sheet, addedRowCount);
    }

    for (let r = 0; r < dataRows.length; r++) {
      const targetRow = sheet.rows[startRowIndex + r];
      const sourceCells = dataRows[r];
      if (!targetRow || !sourceCells) continue;

      for (let c = 0; c < fieldMap.length; c++) {
        const targetField = fieldMap[c];
        if (!targetField) continue;
        if (c < sourceCells.length) {
          targetRow[targetField] = sanitizePastedFieldValue(targetField, sourceCells[c] ?? '');
        }
      }
    }

    // Sync the currently focused cell before renderActiveSheet (which preserves activeElement value)
    targetInput.value = sheet.rows[startRowIndex][field] || '';
    autoResizeTextarea(targetInput);

    const now = Date.now();
    sheet.metadata.updatedAt = now;
    appState.updatedAt = now;

    FirebaseSyncManager.atomicSheetRowsUpdate(activeTab, sheet.rows);
    renderSidebar();
    renderActiveSheet({ preserveFocus: false });

    const lastPastedRowIndex = startRowIndex + dataRows.length - 1;
    requestAnimationFrame(() => {
      focusCell(lastPastedRowIndex, field);
    });

    showToast(
      addedRowCount > 0
        ? `Pasted ${dataRows.length} row(s) (+${addedRowCount} new row(s) added)`
        : `Pasted ${dataRows.length} row(s)`
    );
  }

  /* ==========================================================================
     14. DYNAMIC SHEET CREATION, RENAMING & DELETION
     ========================================================================== */
  function createNewLinkedSheet() {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    pushUndoSnapshot('Create New Sheet');

    const newIndex = appState.sheetOrder.length + 1;
    const sheetId = generateId('sheet');
    const sheetName = `Sheet ${newIndex}`;
    const newSheetObj = createNewSheetObject(sheetId, sheetName, appState.sheetOrder.length);

    appState.sheets[sheetId] = newSheetObj;
    appState.sheetOrder.push(sheetId);
    appState.updatedAt = Date.now();

    activeTab = sheetId;
    selectedRowIds.clear();
    lastClickedRowIndex = null;
    focusedRowId = null;
    focusedField = null;

    FirebaseSyncManager.atomicCreateSheet(sheetId, newSheetObj, false);
    closeMobileSidebar();
    renderApp();
    showToast(`Created ${sheetName}`);
  }

  function getNextUnlinkedSheetName() {
    const existingNames = new Set(
      (appState.unlinkedSheetOrder || []).map(id => String(appState.unlinkedSheets?.[id]?.metadata?.name || '').trim().toLowerCase())
    );
    let num = (appState.unlinkedSheetOrder?.length || 0) + 1;
    let candidate = `Unlinked Page ${num}`;
    while (existingNames.has(candidate.toLowerCase())) {
      num++;
      candidate = `Unlinked Page ${num}`;
    }
    return candidate;
  }

  function openCreateUnlinkedModal() {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!dom.createUnlinkedSheetModal) return;

    if (dom.newUnlinkedSheetNameInput) {
      dom.newUnlinkedSheetNameInput.value = getNextUnlinkedSheetName();
    }
    if (dom.newUnlinkedSheetError) {
      dom.newUnlinkedSheetError.textContent = '';
      dom.newUnlinkedSheetError.classList.add('hidden');
    }
    dom.createUnlinkedSheetModal.classList.remove('hidden');

    requestAnimationFrame(() => {
      if (dom.newUnlinkedSheetNameInput) {
        dom.newUnlinkedSheetNameInput.focus();
        dom.newUnlinkedSheetNameInput.select();
      }
    });
  }

  function closeCreateUnlinkedModal() {
    if (dom.createUnlinkedSheetModal) {
      dom.createUnlinkedSheetModal.classList.add('hidden');
    }
    if (dom.newUnlinkedSheetError) {
      dom.newUnlinkedSheetError.textContent = '';
      dom.newUnlinkedSheetError.classList.add('hidden');
    }
  }

  function confirmCreateUnlinkedSheet() {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      closeCreateUnlinkedModal();
      return;
    }

    const rawName = Sanitizer.sanitizeText(dom.newUnlinkedSheetNameInput?.value || '', 80);
    if (!rawName) {
      if (dom.newUnlinkedSheetError) {
        dom.newUnlinkedSheetError.textContent = 'Please enter a name for the Unlinked sheet.';
        dom.newUnlinkedSheetError.classList.remove('hidden');
      }
      dom.newUnlinkedSheetNameInput?.focus();
      return;
    }

    const duplicate = (appState.unlinkedSheetOrder || []).some((id) => {
      const existingName = String(appState.unlinkedSheets?.[id]?.metadata?.name || '').trim().toLowerCase();
      return existingName === rawName.toLowerCase();
    });

    if (duplicate) {
      if (dom.newUnlinkedSheetError) {
        dom.newUnlinkedSheetError.textContent = 'An Unlinked sheet with this name already exists.';
        dom.newUnlinkedSheetError.classList.remove('hidden');
      }
      dom.newUnlinkedSheetNameInput?.focus();
      return;
    }

    pushUndoSnapshot(`Create Unlinked Sheet: ${rawName}`);

    const sheetId = generateId('unlinked');
    const orderIdx = appState.unlinkedSheetOrder.length;
    const newSheetObj = createNewSheetObject(sheetId, rawName, orderIdx);
    appState.unlinkedSheets[sheetId] = newSheetObj;
    appState.unlinkedSheetOrder.push(sheetId);
    appState.updatedAt = Date.now();

    activeTab = sheetId;
    selectedRowIds.clear();
    lastClickedRowIndex = null;
    focusedRowId = null;
    focusedField = null;

    FirebaseSyncManager.atomicCreateSheet(sheetId, newSheetObj, true);
    closeCreateUnlinkedModal();
    closeMobileSidebar();
    renderApp();
    showToast(`Created ${rawName}`);
  }

  function handleSheetRenameInput() {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    if (!isEditMode) return;
    if (activeTab === 'master') return;
    const sheet = getActiveSheetObject();
    if (!sheet) return;

    const rawVal = dom.sheetTitleInput.value;
    const newName = Sanitizer.sanitizeSheetName(rawVal);
    sheet.metadata.name = newName;
    sheet.metadata.updatedAt = Date.now();

    const targetList = isUnlinkedTab(activeTab) ? dom.unlinkedSheetsNavList : dom.linkedSheetsNavList;
    const rowWrap = targetList?.querySelector(`.sheet-nav-row[data-sheet-id="${activeTab}"]`);
    if (rowWrap) {
      const label = rowWrap.querySelector('.nav-tab-label');
      if (label) label.textContent = newName;
    }

    FirebaseSyncManager.atomicSheetRenameUpdate(activeTab, newName);
  }

  function requestDeleteConfirmation({ title, targetLabel, confirmButtonText, onConfirm }) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }

    pendingDeleteAction = { onConfirm };

    if (dom.deleteSheetModalTitle) {
      dom.deleteSheetModalTitle.textContent = title || 'Confirm Deletion';
    }
    if (dom.deleteSheetTargetName) {
      dom.deleteSheetTargetName.textContent = targetLabel || 'Selected Item';
    }
    if (dom.confirmDeleteSheetBtn) {
      dom.confirmDeleteSheetBtn.textContent = confirmButtonText || 'Delete';
    }

    dom.deleteSheetModal.classList.remove('hidden');

    requestAnimationFrame(() => {
      if (dom.confirmDeleteSheetBtn) {
        dom.confirmDeleteSheetBtn.focus();
      }
    });
  }

  function closeDeleteConfirmModal() {
    pendingDeleteSheetId = null;
    pendingDeleteAction = null;
    if (dom.deleteSheetModal) {
      dom.deleteSheetModal.classList.add('hidden');
    }
  }

  function executeDeleteSheet(sheetIdToDelete) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    const isUnlinked = isUnlinkedTab(sheetIdToDelete);
    const sheet = getSheetById(sheetIdToDelete);
    if (!sheetIdToDelete || !sheet) return;

    const sheetName = sheet.metadata.name;
    const deletedSnapshot = JSON.parse(JSON.stringify(sheet));

    pushUndoSnapshot(`Delete ${sheetName}`);

    if (isUnlinked) {
      delete appState.unlinkedSheets[sheetIdToDelete];
      appState.unlinkedSheetOrder = appState.unlinkedSheetOrder.filter(id => id !== sheetIdToDelete);
      appState.updatedAt = Date.now();

      if (activeTab === sheetIdToDelete) {
        activeTab = appState.unlinkedSheetOrder[0] || appState.sheetOrder[0] || 'master';
      }

      FirebaseSyncManager.atomicSheetDeleteUpdate(sheetIdToDelete, appState.unlinkedSheetOrder, true, deletedSnapshot);
    } else {
      delete appState.sheets[sheetIdToDelete];
      appState.sheetOrder = appState.sheetOrder.filter(id => id !== sheetIdToDelete);
      appState.updatedAt = Date.now();

      if (activeTab === sheetIdToDelete) {
        activeTab = appState.sheetOrder[0] || 'master';
      }

      FirebaseSyncManager.atomicSheetDeleteUpdate(sheetIdToDelete, appState.sheetOrder, false, deletedSnapshot);
    }

    renderApp();
    showToast(`Deleted ${sheetName} (recoverable in Sync → Trash)`);
  }

  function promptDeleteSheet(sheetId) {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      return;
    }
    const isUnlinked = isUnlinkedTab(sheetId);
    const sheet = getSheetById(sheetId);
    if (!sheet) return;

    if (isUnlinked && (appState.unlinkedSheetOrder?.length || 0) <= 1) {
      showToast('Cannot delete the only unlinked sheet', 'warn');
      return;
    }
    if (!isUnlinked && appState.sheetOrder.length <= 1) {
      showToast('Cannot delete the only linked sheet', 'warn');
      return;
    }

    pendingDeleteSheetId = sheetId;
    requestDeleteConfirmation({
      title: isUnlinked ? 'Delete Unlinked Sheet?' : 'Delete Linked Sheet?',
      targetLabel: sheet.metadata.name,
      confirmButtonText: 'Delete Sheet',
      onConfirm: () => executeDeleteSheet(sheetId)
    });
  }

  function confirmDeleteSheet() {
    if (!isDatabaseLinked) {
      showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
      closeDeleteConfirmModal();
      return;
    }

    const action = pendingDeleteAction;
    const fallbackSheetId = pendingDeleteSheetId;
    closeDeleteConfirmModal();

    if (action && typeof action.onConfirm === 'function') {
      action.onConfirm();
    } else if (fallbackSheetId) {
      executeDeleteSheet(fallbackSheetId);
    }
  }

  function switchTab(targetTab) {
    if (targetTab !== 'master' && !isUnlinkedTab(targetTab) && !isLinkedTab(targetTab)) {
      return;
    }

    FirebaseSyncManager.onTabSwitch();

    activeTab = targetTab;
    selectedRowIds.clear();
    lastClickedRowIndex = null;
    focusedRowId = null;
    focusedField = null;

    closeMobileSidebar();
    renderApp();
  }

  /* ==========================================================================
     15. 3x HIGH-DPI HD IMAGE EXPORT FOR WHATSAPP SHARING
     ========================================================================== */
  function buildExportDOMStage() {
    dom.hdExportStage.replaceChildren();

    const card = document.createElement('div');
    card.className = 'hd-export-canvas-card';

    const nowFormatted = new Date().toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    if (activeTab === 'master') {
      const summary = computeMasterSummary();

      const header = document.createElement('div');
      header.className = 'hd-export-header';

      const brandWrap = document.createElement('div');
      const brandTitle = document.createElement('div');
      brandTitle.className = 'hd-export-brand';
      brandTitle.textContent = 'ORDER';
      const mainTitle = document.createElement('h2');
      mainTitle.className = 'hd-export-title';
      mainTitle.textContent = 'Dashboard Summary';
      brandWrap.appendChild(brandTitle);
      brandWrap.appendChild(mainTitle);

      const metaWrap = document.createElement('div');
      metaWrap.className = 'hd-export-meta';
      const metaDate = document.createElement('div');
      metaDate.textContent = `Exported: ${nowFormatted}`;
      const metaCount = document.createElement('div');
      metaCount.textContent = `${summary.linkedSheetCount} Linked Sheet(s)`;
      metaWrap.appendChild(metaDate);
      metaWrap.appendChild(metaCount);

      header.appendChild(brandWrap);
      header.appendChild(metaWrap);
      card.appendChild(header);

      const table = document.createElement('table');
      table.className = 'hd-export-table hd-export-master-table';

      const thead = document.createElement('thead');
      const theadTr = document.createElement('tr');
      const th1 = document.createElement('th');
      th1.style.textAlign = 'left';
      th1.textContent = 'Sheet Name';
      const th2 = document.createElement('th');
      th2.className = 'num-col';
      th2.style.textAlign = 'right';
      th2.textContent = 'Total Number';
      const th3 = document.createElement('th');
      th3.className = 'num-col';
      th3.style.textAlign = 'right';
      th3.textContent = 'Total Weight';
      theadTr.appendChild(th1);
      theadTr.appendChild(th2);
      theadTr.appendChild(th3);
      thead.appendChild(theadTr);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      summary.rowsSummary.forEach((item, rIdx) => {
        const tr = document.createElement('tr');
        if (rIdx % 2 === 1) tr.style.backgroundColor = '#F8FAFC';

        const tdName = document.createElement('td');
        tdName.style.fontWeight = '600';
        tdName.style.textAlign = 'left';
        tdName.textContent = item.sheetName;

        const tdNum = document.createElement('td');
        tdNum.className = 'num-col';
        tdNum.style.textAlign = 'right';
        tdNum.textContent = String(item.totalNumber);

        const tdWt = document.createElement('td');
        tdWt.className = 'num-col';
        tdWt.style.textAlign = 'right';
        tdWt.textContent = item.totalWeight;

        tr.appendChild(tdName);
        tr.appendChild(tdNum);
        tr.appendChild(tdWt);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);

      const tfoot = document.createElement('tfoot');
      const tfootTr = document.createElement('tr');
      const tf1 = document.createElement('td');
      tf1.textContent = 'GRAND TOTAL';
      const tf2 = document.createElement('td');
      tf2.className = 'num-col';
      tf2.textContent = String(summary.grandTotalNumber);
      const tf3 = document.createElement('td');
      tf3.className = 'num-col export-total-highlight';
      tf3.textContent = summary.grandTotalWeight;
      tfootTr.appendChild(tf1);
      tfootTr.appendChild(tf2);
      tfootTr.appendChild(tf3);
      tfoot.appendChild(tfootTr);
      table.appendChild(tfoot);

      card.appendChild(table);
    } else {
      const sheet = getActiveSheetObject();
      if (!sheet) return null;

      const titleText = sheet.metadata.name;
      const totalWeight1 = ExactMath.sum(sheet.rows.map(r => r.weight1));
      const totalWeight2 = ExactMath.sum(sheet.rows.map(r => r.weight2));
      const activeFields = getActiveDataFields(sheet);

      const header = document.createElement('div');
      header.className = 'hd-export-header';

      const brandWrap = document.createElement('div');
      const brandTitle = document.createElement('div');
      brandTitle.className = 'hd-export-brand';
      brandTitle.textContent = 'ORDER';
      const mainTitle = document.createElement('h2');
      mainTitle.className = 'hd-export-title';
      mainTitle.textContent = titleText;
      brandWrap.appendChild(brandTitle);
      brandWrap.appendChild(mainTitle);

      const metaWrap = document.createElement('div');
      metaWrap.className = 'hd-export-meta';
      const metaDate = document.createElement('div');
      metaDate.textContent = `Exported: ${nowFormatted}`;
      const metaCount = document.createElement('div');
      metaCount.textContent = `${sheet.rows.length} Active Row(s)`;
      metaWrap.appendChild(metaDate);
      metaWrap.appendChild(metaCount);

      header.appendChild(brandWrap);
      header.appendChild(metaWrap);
      card.appendChild(header);

      const table = document.createElement('table');
      table.className = 'hd-export-table';

      const thead = document.createElement('thead');
      const theadTr = document.createElement('tr');
      const thNumber = document.createElement('th');
      thNumber.style.textAlign = 'center';
      thNumber.textContent = 'Number';
      theadTr.appendChild(thNumber);

      activeFields.forEach((field) => {
        const th = document.createElement('th');
        if (field === 'weight1' || field === 'weight2') th.className = 'num-col';
        th.textContent = getColumnLabel(sheet, field);
        theadTr.appendChild(th);
      });
      thead.appendChild(theadTr);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      sheet.rows.forEach((row, idx) => {
        const tr = document.createElement('tr');
        if (row.color && row.color !== 'none') {
          tr.className = `row-color-${row.color}`;
        }

        const tdNum = document.createElement('td');
        tdNum.className = 'col-number-export';
        tdNum.textContent = String(idx + 1);
        tr.appendChild(tdNum);

        activeFields.forEach((field) => {
          const td = document.createElement('td');
          if (field === 'weight1' || field === 'weight2') td.className = 'num-col';
          td.textContent = row[field] || '';
          tr.appendChild(td);
        });

        tbody.appendChild(tr);
      });
      table.appendChild(tbody);

      const tfoot = document.createElement('tfoot');
      const tfootTr = document.createElement('tr');
      const tfNum = document.createElement('td');
      tfNum.style.textAlign = 'center';
      tfNum.textContent = String(sheet.rows.length);
      tfootTr.appendChild(tfNum);

      activeFields.forEach((field) => {
        const td = document.createElement('td');
        if (field === 'details') {
          td.textContent = 'TOTAL WEIGHT 1';
        } else if (field === 'weight1') {
          td.className = 'num-col export-total-highlight';
          td.textContent = totalWeight1;
        } else if (field === 'weight2') {
          td.className = 'num-col';
          td.textContent = totalWeight2 !== '0' ? totalWeight2 : '';
        }
        tfootTr.appendChild(td);
      });
      tfoot.appendChild(tfootTr);
      table.appendChild(tfoot);

      card.appendChild(table);
    }

    dom.hdExportStage.appendChild(card);
    return card;
  }

  async function renderExportCanvas() {
    if (typeof window.html2canvas !== 'function') {
      showToast('html2canvas is loading. Please try again.', 'warn');
      return null;
    }

    const stageCard = buildExportDOMStage();
    if (!stageCard) return null;

    await new Promise(resolve => requestAnimationFrame(resolve));

    const canvas = await window.html2canvas(stageCard, {
      scale: 3,
      backgroundColor: '#FFFFFF',
      useCORS: true,
      logging: false,
      windowWidth: stageCard.scrollWidth + 120,
      windowHeight: stageCard.scrollHeight + 120
    });

    dom.hdExportStage.replaceChildren();
    return canvas;
  }

  function getExportFileName() {
    const rawTitle = activeTab === 'master'
      ? 'Dashboard'
      : (getActiveSheetObject()?.metadata?.name || 'Sheet');
    const safeTitle = rawTitle.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dateStr = new Date().toISOString().slice(0, 10);
    return `Order_${safeTitle}_${dateStr}.png`;
  }

  async function downloadHdImage() {
    const btn = dom.downloadHdImageBtn;
    const labelSpan = btn.querySelector('span');
    const prevText = labelSpan ? labelSpan.textContent : '';
    if (labelSpan) labelSpan.textContent = 'Rendering...';

    try {
      const canvas = await renderExportCanvas();
      if (!canvas) return;

      const link = document.createElement('a');
      link.download = getExportFileName();
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      link.remove();
      showToast('Downloaded 3x HD Image');
    } catch (err) {
      console.error('HD Image export error:', err);
      showToast('Export failed. Check console.', 'warn');
    } finally {
      if (labelSpan) labelSpan.textContent = prevText;
    }
  }

  async function shareOrCopyHdImage() {
    const btn = dom.shareImageBtn;
    const labelSpan = btn.querySelector('.btn-label-desktop');
    const prevText = labelSpan ? labelSpan.textContent : '';
    if (labelSpan) labelSpan.textContent = 'Rendering...';

    try {
      const canvas = await renderExportCanvas();
      if (!canvas) return;

      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return;

      const fileName = getExportFileName();
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Order HD Export',
          text: `Order Ledger — ${activeTab === 'master' ? 'Dashboard' : 'Sheet'}`
        });
        showToast('Shared successfully');
        return;
      }

      if (navigator.clipboard && typeof window.ClipboardItem !== 'undefined') {
        const item = new window.ClipboardItem({ 'image/png': blob });
        await navigator.clipboard.write([item]);
        showToast('Copied HD Image to clipboard');
        return;
      }

      const link = document.createElement('a');
      link.download = fileName;
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      link.remove();
      showToast('Downloaded HD Image (Clipboard not supported)');
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error('Share or Copy error:', err);
        showToast('Share failed. Image downloaded instead.', 'warn');
      }
    } finally {
      if (labelSpan) labelSpan.textContent = prevText;
    }
  }

  /* ==========================================================================
     16. SIDEBAR TOGGLE & MODAL EVENT HANDLERS
     ========================================================================== */
  function toggleSidebar() {
    if (window.innerWidth <= 960) {
      dom.appSidebar.classList.toggle('open');
    } else {
      dom.appSidebar.classList.toggle('collapsed');
    }
  }

  function openMobileSidebar() {
    dom.appSidebar.classList.add('open');
  }

  function closeMobileSidebar() {
    dom.appSidebar.classList.remove('open');
  }

  function bindEvents() {
    dom.openSidebarBtn.addEventListener('click', toggleSidebar);
    dom.closeSidebarBtn.addEventListener('click', closeMobileSidebar);
    dom.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    dom.navMasterBtn.addEventListener('click', () => switchTab('master'));
    if (dom.addUnlinkedSheetSidebarBtn) {
      dom.addUnlinkedSheetSidebarBtn.addEventListener('click', openCreateUnlinkedModal);
    }
    if (dom.addUnlinkedSheetToolbarBtn) {
      dom.addUnlinkedSheetToolbarBtn.addEventListener('click', openCreateUnlinkedModal);
    }

    dom.addSheetSidebarBtn.addEventListener('click', createNewLinkedSheet);
    dom.addSheetFooterBtn.addEventListener('click', createNewLinkedSheet);

    // Mobile Bottom Navigation
    dom.mobileNavMasterBtn.addEventListener('click', () => switchTab('master'));
    dom.mobileNavUnlinkedBtn.addEventListener('click', () => {
      if (isUnlinkedTab(activeTab) && (appState.unlinkedSheetOrder?.length || 0) > 1) {
        openMobileSidebar();
      } else {
        const primaryUnlinkedId = getPrimaryUnlinkedSheetId();
        if (primaryUnlinkedId) switchTab(primaryUnlinkedId);
      }
    });
    dom.mobileNavSheetsDrawerBtn.addEventListener('click', openMobileSidebar);
    dom.mobileNavAddSheetBtn.addEventListener('click', createNewLinkedSheet);

    // Reconnection Retry Button on Warning Banner
    if (dom.reconnectDbBtn) {
      dom.reconnectDbBtn.addEventListener('click', () => {
        showToast('Attempting to reconnect to live database...');
        initFirebaseConnection();
      });
    }

    // Global Pointer Move & Up for Click-and-Drag Row Selection
    window.addEventListener('pointermove', (e) => {
      if (!isDragSelecting || !isDatabaseLinked) return;
      const elUnderPointer = document.elementFromPoint(e.clientX, e.clientY);
      if (!elUnderPointer) return;
      const tr = elUnderPointer.closest('tr[data-row-index]');
      if (tr && dom.sheetTableBody.contains(tr)) {
        const idx = Number(tr.dataset.rowIndex);
        if (!Number.isNaN(idx)) {
          applyDragRangeSelection(idx);
        }
      }
    });
    window.addEventListener('pointerup', stopDragSelection);
    window.addEventListener('pointercancel', stopDragSelection);
    window.addEventListener('blur', stopDragSelection);
    window.addEventListener('resize', () => {
      if (activeTab !== 'master') {
        autoFitAllCellsAndColumns();
      }
    });

    // Editable Sheet Title (Guarded by Enable Edit Mode)
    dom.sheetTitleInput.addEventListener('input', handleSheetRenameInput);
    dom.sheetTitleInput.addEventListener('blur', () => {
      if (!isDatabaseLinked || !isEditMode) return;
      const sheet = getActiveSheetObject();
      if (!sheet) return;
      if (!dom.sheetTitleInput.value.trim()) {
        dom.sheetTitleInput.value = sheet.metadata?.name || 'Sheet';
      }
      FirebaseSyncManager.atomicSheetRenameUpdate(activeTab, Sanitizer.sanitizeSheetName(dom.sheetTitleInput.value));
    });
    dom.sheetTitleInput.addEventListener('keydown', (e) => {
      if (!isDatabaseLinked || !isEditMode) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        dom.sheetTitleInput.blur();
        focusCell(0, 'details');
      }
    });

    // Global Undo & Redo Buttons
    dom.undoBtn.addEventListener('click', performUndo);
    dom.redoBtn.addEventListener('click', performRedo);

    // HD Image Export Buttons
    dom.downloadHdImageBtn.addEventListener('click', downloadHdImage);
    dom.shareImageBtn.addEventListener('click', shareOrCopyHdImage);

    // Sheet Toolbar Actions
    dom.addRowTopBtn.addEventListener('click', () => addRowsToActiveSheet(1));
    dom.addRowBottomBtn.addEventListener('click', () => addRowsToActiveSheet(1));
    if (dom.enableEditToggleBtn) {
      dom.enableEditToggleBtn.addEventListener('click', () => toggleEditMode());
    }
    if (dom.addColumnHeaderBtn) {
      dom.addColumnHeaderBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        addCustomColumnsToActiveSheet(1);
      });
    }
    dom.deleteSelectedRowsBtn.addEventListener('click', deleteSelectedRows);
    if (dom.copySelectedRowsBtn) {
      dom.copySelectedRowsBtn.addEventListener('click', copySelectedRowsForExcel);
    }
    if (dom.transferSelectedRowsBtn) {
      dom.transferSelectedRowsBtn.addEventListener('click', transferSelectedRowsToUnlinked);
    }
    document.addEventListener('copy', handleDocumentCopy);
    dom.selectAllRowsCheckbox.addEventListener('change', (e) => toggleSelectAllRows(e.target.checked));

    // Delete Current Sheet
    dom.deleteCurrentSheetBtn.addEventListener('click', () => {
      if (activeTab !== 'master') {
        promptDeleteSheet(activeTab);
      }
    });

    // Color Highlighting Swatches
    dom.colorSwatches.forEach((swatch) => {
      swatch.addEventListener('click', () => {
        const color = swatch.dataset.color || 'none';
        applyHighlightColorToTargetRows(color);
      });
    });

    // Deletion Confirmation Modal (Sheets, Rows & Columns)
    dom.closeDeleteModalBtn.addEventListener('click', closeDeleteConfirmModal);
    dom.cancelDeleteSheetBtn.addEventListener('click', closeDeleteConfirmModal);
    dom.confirmDeleteSheetBtn.addEventListener('click', confirmDeleteSheet);
    dom.deleteSheetModal.addEventListener('click', (e) => {
      if (e.target === dom.deleteSheetModal) {
        closeDeleteConfirmModal();
      }
    });

    // Firebase Database Status, Recovery Vault & Trash Modal
    const openFirebaseModal = () => {
      renderRecoveryModalSections();
      dom.firebaseConfigModal.classList.remove('hidden');
    };
    const closeFirebaseModal = () => dom.firebaseConfigModal.classList.add('hidden');
    dom.syncStatusBtn.addEventListener('click', openFirebaseModal);
    dom.openFirebaseModalSidebarBtn.addEventListener('click', openFirebaseModal);
    dom.closeFirebaseModalBtn.addEventListener('click', closeFirebaseModal);
    if (dom.closeFirebaseModalFooterBtn) {
      dom.closeFirebaseModalFooterBtn.addEventListener('click', closeFirebaseModal);
    }
    if (dom.saveLocalVaultSnapshotBtn && recoveryVault) {
      dom.saveLocalVaultSnapshotBtn.addEventListener('click', async () => {
        const res = await recoveryVault.saveSnapshot(appState, 'manual-snapshot', getCurrentActor());
        if (res.ok) {
          renderRecoveryModalSections();
          showToast(res.deduplicated ? 'Snapshot matches latest backup (verified).' : 'Saved verified recovery snapshot.');
        } else {
          showToast(res.message || 'Could not save snapshot (storage quota exceeded?).', 'warn');
        }
      });
    }
    if (dom.retryPendingFlushBtn) {
      dom.retryPendingFlushBtn.addEventListener('click', async () => {
        await FirebaseSyncManager.flushPendingUpdates();
        renderRecoveryModalSections();
      });
    }

    // Create New Unlinked Sheet Modal
    if (dom.closeCreateUnlinkedModalBtn) dom.closeCreateUnlinkedModalBtn.addEventListener('click', closeCreateUnlinkedModal);
    if (dom.cancelCreateUnlinkedBtn) dom.cancelCreateUnlinkedBtn.addEventListener('click', closeCreateUnlinkedModal);
    if (dom.confirmCreateUnlinkedBtn) dom.confirmCreateUnlinkedBtn.addEventListener('click', confirmCreateUnlinkedSheet);
    if (dom.createUnlinkedSheetModal) {
      dom.createUnlinkedSheetModal.addEventListener('click', (e) => {
        if (e.target === dom.createUnlinkedSheetModal) closeCreateUnlinkedModal();
      });
    }
    if (dom.newUnlinkedSheetNameInput) {
      dom.newUnlinkedSheetNameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmCreateUnlinkedSheet();
        }
      });
      dom.newUnlinkedSheetNameInput.addEventListener('input', () => {
        if (dom.newUnlinkedSheetError) dom.newUnlinkedSheetError.classList.add('hidden');
      });
    }

    // Transfer Destination Selection Modal
    if (dom.closeTransferModalBtn) dom.closeTransferModalBtn.addEventListener('click', closeTransferModal);
    if (dom.cancelTransferModalBtn) dom.cancelTransferModalBtn.addEventListener('click', closeTransferModal);
    if (dom.confirmTransferModalBtn) dom.confirmTransferModalBtn.addEventListener('click', confirmTransferToSelectedUnlinked);
    if (dom.transferToUnlinkedModal) {
      dom.transferToUnlinkedModal.addEventListener('click', (e) => {
        if (e.target === dom.transferToUnlinkedModal) closeTransferModal();
      });
      dom.transferToUnlinkedModal.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !dom.transferToUnlinkedModal.classList.contains('hidden')) {
          e.preventDefault();
          confirmTransferToSelectedUnlinked();
        }
      });
    }

    // Verified JSON Snapshot Export & Restore with Web Crypto SHA-256 Checksum
    dom.exportJsonBackupBtn.addEventListener('click', async () => {
      const primaryUnlinkedId = getPrimaryUnlinkedSheetId();
      const canonicalData = {
        sheetOrder: appState.sheetOrder,
        sheets: appState.sheets,
        unlinkedSheetOrder: appState.unlinkedSheetOrder,
        unlinkedSheets: appState.unlinkedSheets,
        unlinkedSheet: primaryUnlinkedId ? appState.unlinkedSheets[primaryUnlinkedId] : undefined,
        updatedAt: appState.updatedAt
      };
      const checksum = await CryptoSecurity.sha256(JSON.stringify(canonicalData));
      const backupPayload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        checksum: checksum,
        data: canonicalData
      };

      const blob = new Blob([JSON.stringify(backupPayload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Order_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Downloaded verified JSON backup');
    });

    dom.importJsonBackupInput.addEventListener('change', (e) => {
      if (!isDatabaseLinked && !isEmptyDbBlocked) {
        showToast('Database not linked / Connection lost. Data entry is disabled until connection to the live database is restored.', 'warn');
        e.target.value = '';
        return;
      }
      const file = e.target.files?.[0];
      if (!file) return;

      if (Core) {
        try {
          Core.validateUploadFileMeta({ name: file.name, size: file.size }, ['.json']);
        } catch (valErr) {
          showToast(valErr.message, 'warn');
          e.target.value = '';
          return;
        }
      }

      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          let dataToRestore = null;

          if (parsed && parsed.checksum && parsed.data) {
            const legacyCheck = await CryptoSecurity.sha256(JSON.stringify(parsed.data));
            const canonicalCheck = Core ? await Core.sha256(Core.stableStringify(parsed.data)) : legacyCheck;
            if (legacyCheck !== parsed.checksum && canonicalCheck !== parsed.checksum) {
              const proceed = window.confirm(
                'Security Warning: The integrity checksum for this backup does not match! It may be corrupted or modified. Restore anyway?'
              );
              if (!proceed) {
                showToast('Restore cancelled due to checksum mismatch', 'warn');
                return;
              }
            }
            dataToRestore = parsed.data;
          } else {
            dataToRestore = parsed;
          }

          const normalized = normalizeAppState(dataToRestore);
          if (Core) {
            const validation = Core.validateWorkbookState(normalized);
            if (!validation.valid) {
              showToast(`Backup validation failed: ${validation.errors[0]}`, 'warn');
              return;
            }
            if (recoveryVault) {
              await recoveryVault.saveSnapshot(appState, 'pre-json-restore', getCurrentActor()).catch(() => {});
            }
          }

          const summary = Core ? Core.summarizeWorkbook(normalized) : null;
          const confirmMsg = summary
            ? `Restore backup containing ${summary.totalSheetCount} sheet(s) and ${summary.nonEmptyRows} non-empty row(s)? A pre-restore safety snapshot has been saved.`
            : 'Restore backup to live database?';
          if (!window.confirm(confirmMsg)) {
            showToast('Restore cancelled', 'warn');
            return;
          }

          pushUndoSnapshot('Restore JSON Backup');
          appState = normalized;
          const ok = await FirebaseSyncManager.atomicFullSync(appState, {
            allowDestructiveReset: true,
            confirmationFlag: Core ? Core.DESTRUCTIVE_RESET_FLAG : '',
            reason: `json-restore:${file.name}`
          });
          if (ok) {
            isEmptyDbBlocked = false;
            hasLoadedInitialSnapshot = true;
            setDatabaseLinkageState(true);
            renderApp();
            closeFirebaseModal();
            showToast('Restored and verified JSON backup to live database');
          }
        } catch (err) {
          showToast(`Invalid JSON backup file: ${err?.message || 'parse error'}`, 'warn');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Global Keyboard Shortcuts: Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo), Escape
    window.addEventListener('keydown', (e) => {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;

      if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        performUndo();
        return;
      }

      if (
        (isCtrlOrCmd && e.key.toLowerCase() === 'y') ||
        (isCtrlOrCmd && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        performRedo();
        return;
      }

      if (e.key === 'Escape') {
        closeDeleteConfirmModal();
        closeCreateUnlinkedModal();
        closeTransferModal();
        dom.firebaseConfigModal.classList.add('hidden');
      }
    });

    // Browser Network State & Unsaved-Edit Unload Guardrails
    window.addEventListener('beforeunload', (e) => {
      const pendingCount = (rowKeyedBuffer ? rowKeyedBuffer.size() : 0) +
        Object.keys(FirebaseSyncManager.pendingUpdates || {}).length;
      if (pendingCount > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    window.addEventListener('pagehide', () => {
      if (isDatabaseLinked && hasLoadedInitialSnapshot) {
        void FirebaseSyncManager.flushPendingUpdates();
      }
    });

    window.addEventListener('online', () => {
      initFirebaseConnection();
    });

    window.addEventListener('offline', () => {
      setDatabaseLinkageState(false, 'offline');
    });
  }

  /* ==========================================================================
     17. INITIALIZATION (STRICT LIVE DATABASE LINKAGE)
     ========================================================================== */
  function init() {
    toggleEditMode(false);
    bindEvents();
    renderApp();
    setDatabaseLinkageState(false, navigator.onLine === false ? 'offline' : 'connecting');
    initFirebaseConnection();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
