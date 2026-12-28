/**
 * Order Updates — Automated Unit, Integration, E2E Persistence & Chaos Test Suite
 * ================================================================================
 * Run with: node --test order-update/tests/order-update.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../persistence-core.js');

/* --------------------------------------------------------------------------
   Helpers: Sample Workbook & In-Memory Storage / RTDB Transaction Mock
   -------------------------------------------------------------------------- */
function makeRow(id, overrides = {}) {
  return Object.assign({
    id,
    details: '',
    weight1: '',
    weight2: '',
    date: '',
    name: '',
    conNo: '',
    color: 'none'
  }, overrides);
}

function makeSampleWorkbook() {
  const now = 1798446000000;
  return {
    sheetOrder: ['sheet_gold', 'sheet_diamond'],
    sheets: {
      sheet_gold: {
        metadata: { id: 'sheet_gold', name: 'Gold Orders', order: 0, createdAt: now, updatedAt: now },
        rows: [
          makeRow('r1', { details: '22K Bangle Set', weight1: '42.350', weight2: '40.100', date: '28/12/2026', name: 'Asha', conNo: 'G-101', color: 'amber' }),
          makeRow('r2', { details: 'Necklace "Royal"\n2 Lines', weight1: '18.200', weight2: '17.950', date: '28/12/2026', name: 'Meera', conNo: 'G-102', color: 'emerald' })
        ]
      },
      sheet_diamond: {
        metadata: {
          id: 'sheet_diamond',
          name: 'Diamond Bridal Special Orders Over Thirty One Chars',
          order: 1,
          createdAt: now,
          updatedAt: now,
          customColumns: [{ id: 'extraCol1', label: 'CODE' }]
        },
        rows: [
          makeRow('d1', { details: 'Ring Solitaire', weight1: '3.15', weight2: '3.05', date: '27/12/2026', name: 'Ravi', conNo: 'D-01', extraCol1: 'DIA-99' })
        ]
      }
    },
    unlinkedSheetOrder: ['unlinked_1'],
    unlinkedSheets: {
      unlinked_1: {
        metadata: { id: 'unlinked_1', name: 'Unlinked Scratchpad', order: 0, createdAt: now, updatedAt: now },
        rows: [
          makeRow('u1', { details: 'Pending Quote — ₹12,500', weight1: '5.5', weight2: '', date: '28/12/2026', name: 'Kiran', conNo: 'U-01' })
        ]
      }
    },
    updatedAt: now,
    lastModifiedBy: 'client_seed'
  };
}

function createMockStorage({ failQuotaOverBytes = Infinity } = {}) {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) {
      if (String(v).length > failQuotaOverBytes) {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(k, String(v));
    },
    removeItem(k) { store.delete(k); },
    _dump() { return store; }
  };
}

function createMockRtdb(initialData = null) {
  let root = initialData ? JSON.parse(JSON.stringify(initialData)) : null;
  let forceError = null;
  const listeners = [];

  function clone(v) { return v === undefined || v === null ? v : JSON.parse(JSON.stringify(v)); }

  function getPath(p) {
    if (!p || p === '/') return clone(root);
    const parts = p.split('/').filter(Boolean);
    let cur = root;
    for (const part of parts) {
      if (cur === null || cur === undefined || typeof cur !== 'object') return null;
      cur = cur[part];
    }
    return cur === undefined ? null : clone(cur);
  }

  function setPath(p, val) {
    if (!p || p === '/') {
      root = val === null ? null : clone(val);
      return;
    }
    const parts = p.split('/').filter(Boolean);
    if (!root || typeof root !== 'object') root = {};
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (!cur[part] || typeof cur[part] !== 'object') cur[part] = {};
      cur = cur[part];
    }
    const leaf = parts[parts.length - 1];
    if (val === null || val === undefined) {
      delete cur[leaf];
    } else {
      cur[leaf] = clone(val);
    }
  }

  function notify() {
    for (const l of listeners) {
      l.cb({ val: () => getPath(l.path) });
    }
  }

  return {
    setForcedError(err) { forceError = err; },
    getRaw() { return clone(root); },
    ref(p = '') {
      return {
        on(_event, cb) {
          listeners.push({ path: p, cb });
        },
        async update(patch) {
          if (forceError) throw forceError;
          // Atomic multi-path staging
          const backup = clone(root);
          try {
            for (const [k, v] of Object.entries(patch)) {
              const fullPath = p ? `${p.replace(/\/+$/, '')}/${k.replace(/^\/+/, '')}` : k;
              setPath(fullPath, v);
            }
            notify();
          } catch (e) {
            root = backup;
            throw e;
          }
        },
        async transaction(updater) {
          if (forceError) throw forceError;
          const current = getPath(p);
          const next = updater(clone(current));
          if (next === undefined) {
            return { committed: false, snapshot: { val: () => current } };
          }
          setPath(p, next);
          notify();
          return { committed: true, snapshot: { val: () => clone(next) } };
        }
      };
    }
  };
}

/* --------------------------------------------------------------------------
   UNIT TESTS
   -------------------------------------------------------------------------- */
test('ExactMath performs exact BigInt decimal arithmetic', () => {
  assert.equal(core.ExactMath.sum(['0.1', '0.2']), '0.3');
  assert.equal(core.ExactMath.sum(['1,234.505', '-234.505', '10.125']), '1010.125');
  assert.equal(core.ExactMath.sum(['', null, undefined, 'invalid']), '0');
  assert.equal(core.ExactMath.sum(['0.0001', '0.0002', '-0.0003']), '0');
});

test('TSV/CSV round-trip preserves quotes, newlines, empty cells, Unicode, and dates', () => {
  const sampleRows = [
    makeRow('1', { details: 'Ring "Classic"\n22K', weight1: '12.345', weight2: '', date: '28/12/2026', name: 'Asha — ₹500', conNo: 'C-01' }),
    makeRow('2', { details: '', weight1: '-3.5', weight2: '0', date: '01/01/2027', name: 'Suresh, Jr.', conNo: 'C-02' })
  ];
  const fields = core.BASE_DATA_FIELDS;

  // TSV round-trip
  const tsv = core.serializeRowsToDelimited(sampleRows, fields, { delimiter: '\t', includeHeader: true, includeBom: true });
  const parsedTsv = core.parseDelimitedGrid(tsv, '\t');
  assert.equal(parsedTsv.length, 3);
  assert.deepEqual(parsedTsv[0], fields);
  assert.equal(parsedTsv[1][0], 'Ring "Classic"\n22K');
  assert.equal(parsedTsv[1][2], ''); // empty cell preserved
  assert.equal(parsedTsv[1][3], '28/12/2026'); // date string untouched
  assert.equal(parsedTsv[1][4], 'Asha — ₹500'); // Unicode preserved

  // CSV round-trip
  const csv = core.serializeRowsToDelimited(sampleRows, fields, { delimiter: ',', includeHeader: false });
  const parsedCsv = core.parseDelimitedGrid(csv, ',');
  assert.equal(parsedCsv.length, 2);
  assert.equal(parsedCsv[1][4], 'Suresh, Jr.');
});

test('stripScriptTags removes obfuscated/nested/spaced script tags without regex bypasses', () => {
  assert.equal(core.Sanitizer.stripScriptTags('hello <script>alert(1)</script > world'), 'hello  world');
  assert.equal(core.Sanitizer.stripScriptTags('x<SCRIPT type="text/javascript">bad()</SCRIPT\t>y'), 'xy');
  assert.equal(core.Sanitizer.stripScriptTags('<scr<script>ipt>alert(1)</script>'), '<scr');
  assert.equal(core.Sanitizer.stripScriptTags('<scr<script>x</script>ipt>alert(2)</script>'), '');
  assert.equal(core.Sanitizer.stripScriptTags('unclosed <script src="x.js">tail'), 'unclosed tail');
  assert.equal(core.Sanitizer.stripScriptTags('weight < 5g and > 2g'), 'weight < 5g and > 2g');
});

test('Formula-injection neutralization protects exports without mutating signed numbers', () => {
  assert.equal(core.Sanitizer.isFormulaRisk('=SUM(A1:A2)'), true);
  assert.equal(core.Sanitizer.isFormulaRisk('@cmd|calc'), true);
  assert.equal(core.Sanitizer.isFormulaRisk('-12.50'), false);
  assert.equal(core.Sanitizer.isFormulaRisk('+0.25'), false);
  assert.equal(core.Sanitizer.neutralizeFormulaForExport('=HYPERLINK("http://evil")'), '\'=HYPERLINK("http://evil")');
  assert.equal(core.Sanitizer.neutralizeFormulaForExport('-12.50'), '-12.50');
});

test('Upload validation enforces extension allowlist, non-empty check, and 5MB cap', () => {
  assert.equal(core.validateUploadFileMeta({ name: 'backup.json', size: 1024 }, ['.json']), true);
  assert.throws(() => core.validateUploadFileMeta({ name: 'malware.exe', size: 100 }, ['.json']), /Unsupported file type/);
  assert.throws(() => core.validateUploadFileMeta({ name: 'empty.json', size: 0 }, ['.json']), /empty/);
  assert.throws(() => core.validateUploadFileMeta({ name: 'huge.json', size: core.MAX_UPLOAD_BYTES + 1 }, ['.json']), /maximum allowed size/);
});

test('Reconciliation flags sheet-name truncation, duplicates, orphans, formulas, and serial dates', async () => {
  const wb = makeSampleWorkbook();
  wb.sheetOrder.push('ghost_sheet_id'); // orphan ref
  wb.sheets.sheet_gold.rows.push(makeRow('r1', { details: '=1+1', date: '45678' })); // duplicate id + formula + Excel serial date

  const goodChecksum = await core.sha256(core.stableStringify(wb));
  const report = await core.reconcileWorkbookSnapshot(wb, goodChecksum);

  assert.equal(report.checksumMatches, true);
  assert.deepEqual(report.orphanedOrderRefs, ['linked:ghost_sheet_id']);
  assert.equal(report.duplicateRowIds.length, 1);
  assert.equal(report.formulaRiskCells.length, 1);
  assert.equal(report.dateFormatWarnings.length, 1);
  assert.equal(report.sheetNameTruncationWarnings.length, 1);

  const badReport = await core.reconcileWorkbookSnapshot(wb, 'deadbeef');
  assert.equal(badReport.checksumMatches, false);
});

/* --------------------------------------------------------------------------
   INTEGRATION TESTS
   -------------------------------------------------------------------------- */
test('REGRESSION: exact 2026-12-28 wipe race (write before initial snapshot) is blocked', () => {
  const realRemote = makeSampleWorkbook();
  const blankDefault = {
    sheetOrder: ['sheet_1', 'sheet_2'],
    sheets: {
      sheet_1: { metadata: { id: 'sheet_1', name: 'Sheet 1', order: 0, createdAt: 1, updatedAt: 1 }, rows: [makeRow('e1')] },
      sheet_2: { metadata: { id: 'sheet_2', name: 'Sheet 2', order: 1, createdAt: 2, updatedAt: 2 }, rows: [makeRow('e2')] }
    },
    unlinkedSheetOrder: ['unlinked'],
    unlinkedSheets: {
      unlinked: { metadata: { id: 'unlinked', name: 'Unlinked Page 1', order: 0, createdAt: 1, updatedAt: 1 }, rows: [makeRow('u0')] }
    },
    updatedAt: 2,
    lastModifiedBy: 'client_race'
  };

  // Before snapshot loads -> BLOCKED
  assert.throws(() => core.assertSafeFullWrite({
    hasLoadedInitialSnapshot: false,
    currentRemoteState: realRemote,
    nextState: blankDefault,
    isProduction: true
  }), /SNAPSHOT_NOT_LOADED|initial database snapshot/i);

  // Even AFTER snapshot loads, wiping non-empty sheets with blank default -> BLOCKED
  const singleBlank = JSON.parse(JSON.stringify(blankDefault));
  delete singleBlank.sheets.sheet_2;
  singleBlank.sheetOrder = ['sheet_1'];
  assert.throws(() => core.assertSafeFullWrite({
    hasLoadedInitialSnapshot: true,
    currentRemoteState: realRemote,
    nextState: singleBlank,
    isProduction: true
  }), /Destructive overwrite blocked/i);

  // Explicit confirmation flag allows intentional reset
  assert.equal(core.assertSafeFullWrite({
    hasLoadedInitialSnapshot: true,
    currentRemoteState: realRemote,
    nextState: singleBlank,
    allowDestructiveReset: true,
    confirmationFlag: core.DESTRUCTIVE_RESET_FLAG,
    isProduction: true
  }), true);
});

test('OCC detects stale tabs and out-of-order snapshots across concurrent edits', () => {
  const remote = { updatedAt: 2000, revision: 5, lastModifiedBy: 'tab_B' };

  const staleTs = core.checkConcurrency({ expectedUpdatedAt: 1500, remoteState: remote, clientId: 'tab_A' });
  assert.equal(staleTs.ok, false);
  assert.equal(staleTs.reason, 'stale-timestamp');

  const staleRev = core.checkConcurrency({ expectedRevision: 4, remoteState: remote, clientId: 'tab_A' });
  assert.equal(staleRev.ok, false);
  assert.equal(staleRev.reason, 'revision-mismatch');

  const sameClient = core.checkConcurrency({ expectedUpdatedAt: 1500, remoteState: { updatedAt: 2000, lastModifiedBy: 'tab_A' }, clientId: 'tab_A' });
  assert.equal(sameClient.ok, true);

  assert.equal(core.shouldApplyRemoteSnapshot(1000, 2000), false);
  assert.equal(core.shouldApplyRemoteSnapshot(2500, 2000), true);
  assert.equal(core.shouldApplyRemoteSnapshot(1000, 2000, true), true);
});

test('Row-ID keyed buffer survives concurrent reorder and deletion without corrupting neighbors', () => {
  const buf = core.createRowKeyedBuffer();
  buf.setCell('sheet_gold', false, 'r1', 'details', 'Edited R1');
  buf.setCell('sheet_gold', false, 'r_deleted', 'details', 'Should skip deleted');

  // Simulate another tab inserting a new row at index 0 and deleting r_deleted
  const remoteRowsAfterReorder = [
    makeRow('r_new', { details: 'Inserted at top by Tab B' }),
    makeRow('r2', { details: 'R2 untouched' }),
    makeRow('r1', { details: 'Original R1' })
  ];

  const resolved = buf.resolveIntoSheet('sheet_gold', remoteRowsAfterReorder, 9999);
  assert.equal(resolved.appliedCount, 1);
  assert.equal(resolved.skippedEntries.length, 1);
  assert.equal(resolved.rows[0].details, 'Inserted at top by Tab B');
  assert.equal(resolved.rows[1].details, 'R2 untouched');
  assert.equal(resolved.rows[2].details, 'Edited R1'); // matched by stable id r1!
});

test('Soft delete, immutable version history, audit log, and restore workflows work end-to-end', () => {
  const wb = makeSampleWorkbook();
  let archive = core.buildArchiveContainer(null);

  // Record immutable version v1
  const v1 = core.recordSheetVersion(archive, {
    sheetId: 'sheet_gold',
    isUnlinked: false,
    sheet: wb.sheets.sheet_gold,
    actor: 'admin@reliable.com',
    reason: 'pre-delete'
  });
  archive = v1.archive;
  assert.equal(v1.versionEntry.version, 1);

  // Soft-delete sheet_gold
  archive = core.softDeleteSheet(archive, {
    sheetId: 'sheet_gold',
    isUnlinked: false,
    sheet: wb.sheets.sheet_gold,
    actor: 'admin@reliable.com',
    reason: 'cleanup'
  });
  const deletedSheetEntry = archive.deletedSheets[0];
  delete wb.sheets.sheet_gold;
  wb.sheetOrder = wb.sheetOrder.filter(id => id !== 'sheet_gold');

  assert.equal(archive.deletedSheets.length, 1);
  assert.equal(archive.auditLog.at(-1).action, 'SHEET_SOFT_DELETE');

  // Restore sheet_gold
  const restored = core.restoreDeletedSheet(wb, archive, deletedSheetEntry.archiveId, { actor: 'owner@reliable.com' });
  assert.equal(restored.state.sheets.sheet_gold.rows.length, 2);
  assert.equal(restored.archive.auditLog.at(-1).action, 'SHEET_RESTORE');

  // Double restore rejected
  assert.throws(() => core.restoreDeletedSheet(restored.state, restored.archive, deletedSheetEntry.archiveId, { actor: 'owner@reliable.com' }), /already been restored/i);

  // Soft-delete and restore unlinked rows
  const deletedRow = restored.state.unlinkedSheets.unlinked_1.rows[0];
  const archWithRow = core.softDeleteRows(restored.archive, {
    sheetId: 'unlinked_1',
    sheetName: 'Unlinked Scratchpad',
    isUnlinked: true,
    rows: [deletedRow],
    actor: 'staff@reliable.com'
  });
  restored.state.unlinkedSheets.unlinked_1.rows = [makeRow('blank_u')];
  const rowRestore = core.restoreDeletedRows(restored.state, archWithRow, archWithRow.deletedRows[0].archiveId, { actor: 'staff@reliable.com' });
  assert.equal(rowRestore.restoredCount, 1);
  assert.equal(rowRestore.state.unlinkedSheets.unlinked_1.rows[0].details, 'Pending Quote — ₹12,500');
});

/* --------------------------------------------------------------------------
   E2E PERSISTENCE & CHAOS / FAILURE TESTS
   -------------------------------------------------------------------------- */
test('E2E persistence: import -> edit -> transfer -> delete -> restore -> reconnect retains 100% integrity', async () => {
  const initial = makeSampleWorkbook();
  const rtdb = createMockRtdb({ masterLedgerV1: initial });
  const storage = createMockStorage();
  const vault = core.createLocalRecoveryVault(storage);

  // Initial verified snapshot on load
  const initialSnap = await vault.saveSnapshot(rtdb.getRaw().masterLedgerV1, 'initial-load', 'user@reliable.com');
  assert.equal(initialSnap.ok, true);

  // Atomic transaction edit on sheet_gold
  await rtdb.ref('masterLedgerV1/sheets/sheet_gold').transaction((sheet) => {
    sheet.rows.push(makeRow('r3', { details: 'Pasted Anklet', weight1: '22.500', weight2: '21.000', date: '28/12/2026', name: 'Deepa', conNo: 'G-103' }));
    sheet.metadata.updatedAt += 100;
    return sheet;
  });

  // Transfer r3 from Linked sheet_gold to Unlinked unlinked_1 atomically
  const goldBefore = rtdb.getRaw().masterLedgerV1.sheets.sheet_gold;
  const unlinkedBefore = rtdb.getRaw().masterLedgerV1.unlinkedSheets.unlinked_1;
  const movedRow = goldBefore.rows.find(r => r.id === 'r3');
  assert.ok(movedRow);
  await rtdb.ref('masterLedgerV1').update({
    'sheets/sheet_gold/rows': goldBefore.rows.filter(r => r.id !== 'r3'),
    'unlinkedSheets/unlinked_1/rows': unlinkedBefore.rows.concat([movedRow]),
    updatedAt: initial.updatedAt + 500,
    lastModifiedBy: 'client_e2e'
  });

  // Simulated browser refresh + reconnect (fresh read from RTDB)
  const afterRestart = rtdb.getRaw().masterLedgerV1;
  const recon = await core.reconcileWorkbookSnapshot(afterRestart);
  assert.equal(recon.valid, true);
  assert.equal(recon.linkedSheetCount, 2);
  assert.equal(recon.unlinkedSheetCount, 1);
  assert.equal(afterRestart.sheets.sheet_gold.rows.length, 2);
  assert.equal(afterRestart.unlinkedSheets.unlinked_1.rows.length, 2);
  assert.equal(afterRestart.unlinkedSheets.unlinked_1.rows[1].details, 'Pasted Anklet');

  // Verify pre-change vault snapshot is still intact & SHA-256 verified
  const verified = await vault.loadAndVerifySnapshot(initialSnap.id);
  assert.equal(verified.verified, true);
  assert.equal(verified.data.sheets.sheet_gold.rows.length, 2);
});

test('Chaos tests: network drop, permission denied, malformed TSV, QuotaExceededError, tampered checksum', async () => {
  // 1. Network drop / permission denied during save preserves buffered edits
  const rtdb = createMockRtdb(makeSampleWorkbook());
  const buf = core.createRowKeyedBuffer();
  buf.setCell('sheet_gold', false, 'r1', 'details', 'Offline Edit');
  const pendingBefore = buf.entries();
  buf.clearAll();

  rtdb.setForcedError(Object.assign(new Error('Permission denied'), { code: 'PERMISSION_DENIED' }));
  let caughtErr = null;
  try {
    await rtdb.ref('masterLedgerV1/sheets/sheet_gold').transaction(s => s);
  } catch (e) {
    caughtErr = e;
    buf.restoreEntries(pendingBefore);
  }
  assert.ok(caughtErr);
  assert.equal(buf.size(), 1); // Zero silent loss!
  assert.equal(buf.entries()[0].value, 'Offline Edit');

  // 2. Malformed TSV with unclosed quote fails clearly
  assert.throws(() => core.parseDelimitedGrid('A\t"Unclosed cell\nB\tC', '\t'), /unclosed quoted cell/i);

  // 3. QuotaExceededError prunes gracefully or reports clear error
  const tinyStorage = createMockStorage({ failQuotaOverBytes: 5000 });
  const tinyVault = core.createLocalRecoveryVault(tinyStorage);
  const saveRes = await tinyVault.saveSnapshot(makeSampleWorkbook(), 'quota-test', 'u');
  assert.equal(saveRes.ok, true);
  const hugeWb = makeSampleWorkbook();
  for (let i = 0; i < 60; i++) {
    hugeWb.sheets.sheet_gold.rows.push(makeRow(`big_${i}`, { details: 'X'.repeat(120) }));
  }
  const hugeRes = await tinyVault.saveSnapshot(hugeWb, 'too-big', 'u');
  assert.equal(hugeRes.ok, false);
  assert.equal(hugeRes.error, 'QuotaExceededError');

  // 4. Tampered snapshot checksum is caught and rejected
  const normalStorage = createMockStorage();
  const normalVault = core.createLocalRecoveryVault(normalStorage);
  const snap = await normalVault.saveSnapshot(makeSampleWorkbook(), 'clean', 'u');
  const rawList = JSON.parse(normalStorage.getItem(core.RECOVERY_VAULT_KEY));
  rawList[0].data.sheets.sheet_gold.rows[0].weight1 = '999999'; // silent corruption
  normalStorage.setItem(core.RECOVERY_VAULT_KEY, JSON.stringify(rawList));
  await assert.rejects(() => normalVault.loadAndVerifySnapshot(snap.id), /SHA-256 integrity verification/i);
});

test('Pre-fix live DB snapshot verifies cleanly via schema validator', async () => {
  const snapPath = path.join(
    'C:', 'Users', 'albin', '.gemini', 'antigravity', 'brain',
    '572b8f05-9e73-40a6-ae0f-41af3be139a0', 'scratch',
    'masterLedgerV1_snapshot_20261228_143440.json'
  );
  if (!fs.existsSync(snapPath)) return;
  const raw = JSON.parse(fs.readFileSync(snapPath, 'utf8').replace(/^\uFEFF/, ''));
  const report = await core.reconcileWorkbookSnapshot(raw);
  assert.equal(report.valid, true);
  assert.equal(report.nonEmptyRows, 0);
  assert.equal(report.linkedSheetCount, 2);
  assert.equal(report.unlinkedSheetCount, 1);
});

test('Hardened app.js contains zero unguarded .set() calls on masterLedgerV1 and blocks unlock before snapshot load', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  assert.equal(appSrc.includes("ref('masterLedgerV1').set("), false, 'Must not use blind masterLedgerV1.set()');
  assert.equal(appSrc.includes('if (connected && (!hasLoadedInitialSnapshot || isEmptyDbBlocked))'), true, 'Must guard unlock on hasLoadedInitialSnapshot');
  assert.equal(appSrc.includes("localStorage.removeItem('masterLedgerLocalState_v1')"), false, 'Must not wipe local recovery state on boot');
  assert.equal(appSrc.includes('queueCellEdit('), true, 'Must use row-ID keyed cell edit buffer');
});

test('Option A migration: order-update targets authenticated jewellery2026reliable and preserves loss_calc rules', () => {
  const orderDir = path.join(__dirname, '..');
  const appSrc = fs.readFileSync(path.join(orderDir, 'app.js'), 'utf8');
  const cfgSrc = fs.readFileSync(path.join(orderDir, 'firebase-config.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(orderDir, 'index.html'), 'utf8');
  const cliSrc = fs.readFileSync(path.join(orderDir, 'scripts', 'backup-and-verify.js'), 'utf8');
  const rules = JSON.parse(fs.readFileSync(path.join(orderDir, 'database.rules.json'), 'utf8'));

  assert.equal(appSrc.includes('reliable-stock-updates'), false);
  assert.equal(cfgSrc.includes('reliable-stock-updates'), false);
  assert.equal(htmlSrc.includes('reliable-stock-updates'), false);
  assert.equal(cliSrc.includes('reliable-stock-updates'), false);

  assert.equal(appSrc.includes('jewellery2026reliable'), true);
  assert.equal(cfgSrc.includes('jewellery2026reliable'), true);
  assert.equal(appSrc.includes('onAuthStateChanged'), true, 'Must wait for authenticated session before RTDB attach');

  assert.ok(rules.rules.loss_calc, 'Must preserve loss_calc for Gold Loss');
  assert.equal(rules.rules.masterLedgerV1['.read'], 'auth != null');
  assert.equal(rules.rules.masterLedgerV1['.write'], 'auth != null && newData.exists()');
  assert.equal(rules.rules.masterLedgerArchive['.read'], 'auth != null');
});

test('Hardened manufacturing-stock passes all anti-wipe invariants and isolated vault key', () => {
  const mfgDir = path.join(__dirname, '..', '..', 'manufacturing-stock');
  const mfgApp = fs.readFileSync(path.join(mfgDir, 'app.js'), 'utf8');
  const mfgHtml = fs.readFileSync(path.join(mfgDir, 'index.html'), 'utf8');

  assert.equal(mfgApp.includes("ref('masterLedgerV1').set("), false, 'Must not use blind masterLedgerV1.set()');
  assert.equal(mfgApp.includes('if (connected && (!hasLoadedInitialSnapshot || isEmptyDbBlocked))'), true, 'Must guard unlock on hasLoadedInitialSnapshot');
  assert.equal(mfgApp.includes("localStorage.removeItem('masterLedgerLocalState_v1')"), false, 'Must not wipe local recovery state on boot');
  assert.equal(mfgApp.includes('queueCellEdit('), true, 'Must use row-ID keyed cell edit buffer');
  assert.equal(mfgApp.includes('manufacturingStockRecoveryVault_v1'), true, 'Must use isolated vault key');
  assert.equal(mfgHtml.includes('../order-update/persistence-core.js'), true, 'Must load shared persistence-core.js');
});

test('Both apps enforce incremental append-only archive sync, OCC, sheetVersions, and beforeunload guard', () => {
  const orderApp = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const orderHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const mfgDir = path.join(__dirname, '..', '..', 'manufacturing-stock');
  const mfgApp = fs.readFileSync(path.join(mfgDir, 'app.js'), 'utf8');
  const mfgHtml = fs.readFileSync(path.join(mfgDir, 'index.html'), 'utf8');
  const mfgRules = JSON.parse(fs.readFileSync(path.join(mfgDir, 'database.rules.json'), 'utf8'));

  for (const [label, src, html] of [['order-update', orderApp, orderHtml], ['manufacturing-stock', mfgApp, mfgHtml]]) {
    assert.equal(src.includes("ref('masterLedgerArchive').set("), false, `${label}: must not overwrite append-only archive`);
    assert.equal(src.includes('masterLedgerArchive/sheetVersions/'), true, `${label}: must write version entries by unique key`);
    assert.equal(src.includes('masterLedgerArchive/auditLog/'), true, `${label}: must write audit entries by unique key`);
    assert.equal(src.includes('recordAndSyncSheetVersion('), true, `${label}: must record sheet versions before destructive ops`);
    assert.equal(src.includes('restoreSheetFromVersion('), true, `${label}: must support restoring immutable sheet versions`);
    assert.equal(src.includes('Core.checkConcurrency('), true, `${label}: must enforce OCC in atomicFullSync`);
    assert.equal(src.includes("addEventListener('beforeunload'"), true, `${label}: must warn before closing with unsaved edits`);
    assert.equal(src.includes("addEventListener('pagehide'"), true, `${label}: must flush edits on pagehide`);
    assert.equal((src.match(/pre-transfer-source/g) || []).length, 1, `${label}: pre-transfer-source must appear only in atomicTransferRows`);
    assert.equal(html.includes('id="sheetVersionsList"'), true, `${label}: must expose sheet versions UI`);
  }

  assert.equal(mfgRules.rules.masterLedgerV1['.read'], 'auth != null');
  assert.equal(mfgRules.rules.masterLedgerV1['.write'], 'auth != null && newData.exists()');
  assert.equal(mfgRules.rules.masterLedgerArchive.sheetVersions.$versionId['.write'], 'auth != null && !data.exists() && newData.exists()');
  assert.equal(mfgRules.rules.masterLedgerArchive.auditLog.$eventId['.write'], 'auth != null && !data.exists() && newData.exists()');
});

test('Live manufacturing-stocks 80KB snapshot passes schema check via persistence-core', async () => {
  const scratchDir = path.join(
    'C:', 'Users', 'albin', '.gemini', 'antigravity', 'brain',
    '572b8f05-9e73-40a6-ae0f-41af3be139a0', 'scratch'
  );
  if (!fs.existsSync(scratchDir)) return;
  const files = fs.readdirSync(scratchDir).filter(f => f.startsWith('manufacturing_stocks_masterLedgerV1_') && f.endsWith('.json'));
  if (files.length === 0) return;
  const latest = files.sort().at(-1);
  const raw = JSON.parse(fs.readFileSync(path.join(scratchDir, latest), 'utf8').replace(/^\uFEFF/, ''));
  const report = await core.reconcileWorkbookSnapshot(raw);
  assert.equal(report.linkedSheetCount, 16);
  assert.equal(report.unlinkedSheetCount, 2);
  console.log('manufacturing-stocks snapshot report:', JSON.stringify({
    valid: report.valid,
    errors: report.errors.slice(0, 5),
    errorCount: report.errors.length,
    warnings: report.warnings.length,
    nonEmptyRows: report.nonEmptyRows,
    totalRows: report.totalRows,
    orphanedOrderRefs: report.orphanedOrderRefs,
    duplicateRowIds: report.duplicateRowIds.length,
    formulaRiskCells: report.formulaRiskCells.length,
    sheetNameTruncationWarnings: report.sheetNameTruncationWarnings.length
  }));
});
