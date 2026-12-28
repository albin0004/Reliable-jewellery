#!/usr/bin/env node
/**
 * Order Updates — Automated Versioned Backup & Integrity Verification CLI
 * =========================================================================
 * Usage:
 *   node order-update/scripts/backup-and-verify.js backup [--out-dir <dir>]
 *   node order-update/scripts/backup-and-verify.js verify <backup.json>
 *
 * Strictly READ-ONLY against the live Firebase Realtime Database.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const core = require('../persistence-core.js');

const DEFAULT_DB_URL = process.env.ORDER_RTDB_URL || 'https://jewellery2026reliable-default-rtdb.asia-southeast1.firebasedatabase.app';
const DEFAULT_OUT_DIR = path.join(__dirname, '..', 'backups');

function sanitizeSheetForBackup(rawSheet, fallbackId) {
  const srcMeta = rawSheet && typeof rawSheet.metadata === 'object' ? rawSheet.metadata : {};
  const id = core.Sanitizer.sanitizeText(srcMeta.id || fallbackId, 100);
  const metadata = {
    id,
    name: core.Sanitizer.sanitizeSheetName(srcMeta.name || fallbackId),
    order: Number.isFinite(Number(srcMeta.order)) ? Number(srcMeta.order) : 0,
    createdAt: Number.isFinite(Number(srcMeta.createdAt)) ? Number(srcMeta.createdAt) : 0,
    updatedAt: Number.isFinite(Number(srcMeta.updatedAt)) ? Number(srcMeta.updatedAt) : 0
  };
  if (Array.isArray(srcMeta.customColumns)) {
    metadata.customColumns = srcMeta.customColumns
      .filter(c => c && typeof c === 'object' && core.EXTRA_COLUMN_SLOTS.includes(String(c.id)))
      .slice(0, core.MAX_CUSTOM_COLUMNS)
      .map(c => ({
        id: String(c.id),
        label: core.Sanitizer.sanitizeColumnLabel(c.label)
      }));
  }
  if (Array.isArray(srcMeta.columnOrder)) {
    const allowed = new Set(core.BASE_DATA_FIELDS.concat(core.EXTRA_COLUMN_SLOTS));
    metadata.columnOrder = srcMeta.columnOrder.map(String).filter(f => allowed.has(f));
  }
  if (srcMeta.columnLabels && typeof srcMeta.columnLabels === 'object') {
    const cleanLabels = {};
    for (const f of core.BASE_DATA_FIELDS) {
      if (typeof srcMeta.columnLabels[f] === 'string' && srcMeta.columnLabels[f].trim()) {
        cleanLabels[f] = core.Sanitizer.sanitizeColumnLabel(srcMeta.columnLabels[f]);
      }
    }
    if (Object.keys(cleanLabels).length > 0) metadata.columnLabels = cleanLabels;
  }

  const rawRows = Array.isArray(rawSheet?.rows)
    ? rawSheet.rows
    : (rawSheet?.rows && typeof rawSheet.rows === 'object' ? Object.values(rawSheet.rows) : []);
  const rows = rawRows.map((r, idx) => {
    const color = core.VALID_COLORS.includes(r?.color) ? r.color : 'none';
    const cleanRow = {
      id: core.Sanitizer.sanitizeText(r?.id || `row_${idx}`, 100),
      details: core.Sanitizer.sanitizeText(r?.details, 500),
      weight1: core.ExactMath.sanitizeNumericString(r?.weight1),
      weight2: core.ExactMath.sanitizeNumericString(r?.weight2),
      date: core.Sanitizer.sanitizeText(r?.date, 30),
      name: core.Sanitizer.sanitizeText(r?.name, 100),
      conNo: core.Sanitizer.sanitizeText(r?.conNo, 50),
      color
    };
    for (const slot of core.EXTRA_COLUMN_SLOTS) {
      if (typeof r?.[slot] === 'string') {
        cleanRow[slot] = core.Sanitizer.sanitizeText(r[slot], 500);
      }
    }
    return cleanRow;
  });
  return { metadata, rows };
}

function sanitizeWorkbookForBackup(raw) {
  const clean = {
    sheetOrder: Array.isArray(raw.sheetOrder) ? raw.sheetOrder.map(s => core.Sanitizer.sanitizeText(s, 100)).filter(Boolean) : [],
    sheets: {},
    unlinkedSheetOrder: Array.isArray(raw.unlinkedSheetOrder) ? raw.unlinkedSheetOrder.map(s => core.Sanitizer.sanitizeText(s, 100)).filter(Boolean) : [],
    unlinkedSheets: {},
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
    lastModifiedBy: core.Sanitizer.sanitizeText(raw.lastModifiedBy || 'unknown', 100)
  };
  if (raw.sheets && typeof raw.sheets === 'object') {
    for (const [id, sheet] of Object.entries(raw.sheets)) {
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
      const safeId = core.Sanitizer.sanitizeText(id, 100);
      if (safeId) clean.sheets[safeId] = sanitizeSheetForBackup(sheet, safeId);
    }
  }
  if (raw.unlinkedSheets && typeof raw.unlinkedSheets === 'object') {
    for (const [id, sheet] of Object.entries(raw.unlinkedSheets)) {
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
      const safeId = core.Sanitizer.sanitizeText(id, 100);
      if (safeId) clean.unlinkedSheets[safeId] = sanitizeSheetForBackup(sheet, safeId);
    }
  }
  return clean;
}

async function runBackup(outDir) {
  const endpoint = `${DEFAULT_DB_URL.replace(/\/+$/, '')}/masterLedgerV1.json`;
  const authToken = process.env.FIREBASE_AUTH_TOKEN || '';
  const url = authToken ? `${endpoint}?auth=${encodeURIComponent(authToken)}` : endpoint;

  const res = await fetch(url, { headers: { 'Cache-Control': 'no-store' } });
  if (!res.ok) {
    throw new Error(`RTDB read failed with HTTP ${res.status}`);
  }
  const rawData = await res.json();
  if (!rawData || typeof rawData !== 'object') {
    throw new Error('RTDB returned null or non-object payload for masterLedgerV1.');
  }

  // Strictly validate and rebuild an allowlisted workbook object before writing to disk
  const validatedData = sanitizeWorkbookForBackup(rawData);
  const report = await core.reconcileWorkbookSnapshot(validatedData);
  if (!report.valid) {
    throw new Error(`Refusing to persist invalid backup payload: ${report.errors[0]}`);
  }

  const checksum = await core.sha256(core.stableStringify(validatedData));
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');

  const safeOutDir = path.resolve(outDir);
  fs.mkdirSync(safeOutDir, { recursive: true });
  const filename = `order_backup_${stamp}_${checksum.slice(0, 8)}.json`;
  const outPath = path.resolve(safeOutDir, filename);
  if (!outPath.startsWith(safeOutDir + path.sep)) {
    throw new Error('Invalid backup output path.');
  }

  const envelope = {
    version: 2,
    exportedAt: now.toISOString(),
    source: DEFAULT_DB_URL,
    checksum,
    summary: core.summarizeWorkbook(validatedData),
    integrityReport: report,
    data: validatedData
  };

  fs.writeFileSync(outPath, JSON.stringify(envelope, null, 2), 'utf8');
  console.log(JSON.stringify({
    status: 'backup_created',
    file: outPath,
    checksum,
    valid: report.valid,
    summary: envelope.summary,
    warnings: report.warnings.length,
    errors: report.errors.length
  }, null, 2));
}

async function runVerify(filePath) {
  const abs = path.resolve(filePath);
  const raw = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(raw);
  const data = parsed && parsed.data ? parsed.data : parsed;
  const expectedChecksum = parsed && parsed.checksum ? parsed.checksum : null;
  const report = await core.reconcileWorkbookSnapshot(data, expectedChecksum);

  console.log(JSON.stringify(report, null, 2));
  if (!report.valid || report.checksumMatches === false) {
    process.exitCode = 1;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'backup';

  if (cmd === 'backup') {
    const outIdx = args.indexOf('--out-dir');
    const outDir = outIdx !== -1 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : DEFAULT_OUT_DIR;
    await runBackup(outDir);
  } else if (cmd === 'verify') {
    if (!args[1]) {
      throw new Error('Missing backup file path. Usage: verify <backup.json>');
    }
    await runVerify(args[1]);
  } else {
    throw new Error(`Unknown command "${cmd}". Use "backup" or "verify".`);
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
