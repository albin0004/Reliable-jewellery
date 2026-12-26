#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const VERSION_PATH = path.join(ROOT, 'version.json');
const INDEX_PATH = path.join(ROOT, 'index.html');
const SW_PATH = path.join(ROOT, 'sw.js');

const INDEX_VERSION_RE = /(<span[^>]*id="appVersion"[^>]*>)([^<]*)(<\/span>)/;
const SW_CACHE_RE = /(const\s+CACHE_NAME\s*=\s*['"]reliable-jewellery-v)(\d+)(['"])/;

function runGit(args, options = {}) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options
  }).trim();
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getVersionInfo() {
  const data = readJson(VERSION_PATH);
  const build = Number(data.build);
  if (!Number.isInteger(build) || build < 1) {
    throw new Error(`Invalid build number in version.json: ${data.build}`);
  }
  return {
    version: `v${build}`,
    build,
    updatedAt: data.updatedAt || null
  };
}

function writeVersionJson(build, updatedAt = new Date().toISOString()) {
  const payload = {
    version: `v${build}`,
    build,
    updatedAt
  };
  fs.writeFileSync(VERSION_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return payload;
}

function updateTargetsToBuild(build) {
  const versionStr = `v${build}`;
  const changed = [];

  const indexContent = fs.readFileSync(INDEX_PATH, 'utf8');
  if (!INDEX_VERSION_RE.test(indexContent)) {
    throw new Error('Could not find <span id="appVersion">...</span> in index.html');
  }
  const updatedIndex = indexContent.replace(INDEX_VERSION_RE, `$1${versionStr}$3`);
  if (updatedIndex !== indexContent) {
    fs.writeFileSync(INDEX_PATH, updatedIndex, 'utf8');
    changed.push('index.html');
  }

  const swContent = fs.readFileSync(SW_PATH, 'utf8');
  if (!SW_CACHE_RE.test(swContent)) {
    throw new Error("Could not find CACHE_NAME = 'reliable-jewellery-v<N>' in sw.js");
  }
  const updatedSw = swContent.replace(SW_CACHE_RE, `$1${build}$3`);
  if (updatedSw !== swContent) {
    fs.writeFileSync(SW_PATH, updatedSw, 'utf8');
    changed.push('sw.js');
  }

  return changed;
}

function checkSync() {
  const info = getVersionInfo();
  const raw = readJson(VERSION_PATH);
  const indexContent = fs.readFileSync(INDEX_PATH, 'utf8');
  const swContent = fs.readFileSync(SW_PATH, 'utf8');

  const indexMatch = indexContent.match(INDEX_VERSION_RE);
  const swMatch = swContent.match(SW_CACHE_RE);

  const errors = [];
  if (raw.version !== info.version) {
    errors.push(`version.json version "${raw.version}" does not match build ${info.build} (expected "${info.version}")`);
  }
  if (!indexMatch) {
    errors.push('Missing <span id="appVersion">...</span> in index.html');
  } else if (indexMatch[2] !== info.version) {
    errors.push(`index.html #appVersion is "${indexMatch[2]}" (expected "${info.version}")`);
  }
  if (!swMatch) {
    errors.push("Missing CACHE_NAME = 'reliable-jewellery-v<N>' in sw.js");
  } else if (`v${swMatch[2]}` !== info.version) {
    errors.push(`sw.js CACHE_NAME is "v${swMatch[2]}" (expected "${info.version}")`);
  }

  if (errors.length > 0) {
    console.error('❌ [Version] Version mismatch detected:');
    for (const err of errors) {
      console.error(`   - ${err}`);
    }
    process.exit(1);
  }

  console.log(`✅ [Version] All files synced at ${info.version} (build ${info.build}).`);
}

function dryRun() {
  const info = getVersionInfo();
  const nextBuild = info.build + 1;
  const indexContent = fs.readFileSync(INDEX_PATH, 'utf8');
  const swContent = fs.readFileSync(SW_PATH, 'utf8');

  if (!INDEX_VERSION_RE.test(indexContent)) {
    throw new Error('Could not find <span id="appVersion">...</span> in index.html');
  }
  if (!SW_CACHE_RE.test(swContent)) {
    throw new Error("Could not find CACHE_NAME = 'reliable-jewellery-v<N>' in sw.js");
  }

  console.log(`ℹ️ [Version] Dry run: ${info.version} -> v${nextBuild} (no files modified).`);
}

function isInProgressGitOp() {
  try {
    const gitDir = runGit(['rev-parse', '--git-dir']);
    const resolvedGitDir = path.resolve(ROOT, gitDir);
    const markers = ['REBASE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge', 'rebase-apply'];
    return markers.some((marker) => fs.existsSync(path.join(resolvedGitDir, marker)));
  } catch {
    return false;
  }
}

function getStagedFiles() {
  const out = runGit(['diff', '--cached', '--name-only']);
  if (!out) return [];
  return out.split(/\r?\n/).map((f) => f.trim()).filter(Boolean);
}

function getHeadVersionBuild() {
  try {
    const raw = runGit(['show', 'HEAD:version.json']);
    const parsed = JSON.parse(raw);
    const build = Number(parsed.build);
    return Number.isInteger(build) && build >= 1 ? build : null;
  } catch {
    return null;
  }
}

function runPreCommit() {
  if (process.env.SKIP_VERSION_BUMP === '1') {
    return;
  }
  if (isInProgressGitOp()) {
    return;
  }

  const staged = getStagedFiles();
  if (staged.length === 0) {
    return;
  }
  if (staged.length === 1 && staged[0] === 'version.json') {
    return;
  }

  const current = getVersionInfo();
  const headBuild = getHeadVersionBuild();

  if (headBuild !== null && current.build > headBuild) {
    const changed = updateTargetsToBuild(current.build);
    if (changed.length > 0) {
      runGit(['add', ...changed]);
    }
    return;
  }

  if (headBuild === null && staged.includes('version.json')) {
    const changed = updateTargetsToBuild(current.build);
    if (changed.length > 0) {
      runGit(['add', ...changed]);
    }
    return;
  }

  const nextBuild = (headBuild !== null ? Math.max(current.build, headBuild) : current.build) + 1;
  writeVersionJson(nextBuild);
  updateTargetsToBuild(nextBuild);
  runGit(['add', 'version.json', 'index.html', 'sw.js']);
  console.log(`✅ [Version] Auto-bumped dashboard version to v${nextBuild}`);
}

function runBump() {
  const current = getVersionInfo();
  const nextBuild = current.build + 1;
  writeVersionJson(nextBuild);
  updateTargetsToBuild(nextBuild);
  console.log(`✅ [Version] Bumped dashboard version to v${nextBuild}`);
}

function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--check')) {
    checkSync();
  } else if (args.has('--dry-run')) {
    dryRun();
  } else if (args.has('--pre-commit')) {
    runPreCommit();
  } else {
    runBump();
  }
}

try {
  main();
} catch (err) {
  console.error(`❌ [Version] ${err.message}`);
  process.exit(1);
}
