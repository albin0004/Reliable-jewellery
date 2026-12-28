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

async function runBackup(outDir) {
  const endpoint = `${DEFAULT_DB_URL.replace(/\/+$/, '')}/masterLedgerV1.json`;
  const authToken = process.env.FIREBASE_AUTH_TOKEN || '';
  const url = authToken ? `${endpoint}?auth=${encodeURIComponent(authToken)}` : endpoint;

  const res = await fetch(url, { headers: { 'Cache-Control': 'no-store' } });
  if (!res.ok) {
    throw new Error(`RTDB read failed with HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data || typeof data !== 'object') {
    throw new Error('RTDB returned null or non-object payload for masterLedgerV1.');
  }

  const report = await core.reconcileWorkbookSnapshot(data);
  const checksum = await core.sha256(core.stableStringify(data));
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');

  fs.mkdirSync(outDir, { recursive: true });
  const filename = `order_backup_${stamp}_${checksum.slice(0, 8)}.json`;
  const outPath = path.join(outDir, filename);

  const envelope = {
    version: 2,
    exportedAt: now.toISOString(),
    source: endpoint,
    checksum,
    summary: core.summarizeWorkbook(data),
    integrityReport: report,
    data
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
