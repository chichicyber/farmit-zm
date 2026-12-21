#!/usr/bin/env node
/**
 * Runs the Firestore rules tests in the emulator: npm run test:rules
 *
 * On Windows the emulator's Java process can outlive `firebase emulators:exec`, which makes
 * the next run fail with "port taken". Afterwards this stops it, but only a process that is
 * listening on the emulator port and is the Firestore emulator.
 */

import { execSync, spawnSync } from 'node:child_process';

const PORT = 8080; // firebase.json > emulators.firestore.port

const result = spawnSync(
  'npx',
  ['firebase', 'emulators:exec', '--only', 'firestore', '--project', 'demo-farmit', '"node --test tests/firestore.rules.test.mjs"'],
  { stdio: 'inherit', shell: true }
);

if (process.platform === 'win32') {
  try {
    const ps = [
      `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue`,
      `| ForEach-Object { $p = $_.OwningProcess;`,
      `if ((Get-CimInstance Win32_Process -Filter "ProcessId=$p").CommandLine -match 'cloud-firestore-emulator')`,
      `{ Stop-Process -Id $p -Force } }`,
    ].join(' ');
    execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, { stdio: 'ignore' });
  } catch {
    // Nothing left running, or not allowed to look: either way the tests have finished.
  }
}

process.exit(result.status ?? 1);
