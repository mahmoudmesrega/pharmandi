// Where this clone is, and the few paths every behaviour test needs.
//
// Why this file exists: the tests used to hard-code /tmp/rep, a directory that exists on one
// machine. In a clean clone they pointed at a rules file and a site directory that were not there,
// the emulator died, and every request then failed to connect - a red that said nothing about the
// rules or the page. Nothing here may name a path outside this repository or the machine's temp
// directory, and every value can still be overridden by an environment variable for a one-off run.
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const SITE_DIR = process.env.PM_SITE_DIR || join(REPO_ROOT, 'site');
export const DIST_DIR = process.env.PM_DIST_DIR || join(REPO_ROOT, 'dist');
export const RULES_FILE = process.env.PM_RULES || join(REPO_ROOT, 'firebase/firestore.rules');
export const OUT_DIR = process.env.PM_OUT_DIR || join(tmpdir(), 'pharmandi-test-out');

export const JAR = process.env.PM_FS_JAR || join(homedir(), '.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar');
export const JAVA = process.env.PM_JAVA || (existsSync('/usr/bin/java') ? '/usr/bin/java' : 'java');
export const CHROME = process.env.PM_CHROME
  || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
    .find((p) => existsSync(p))
  || 'google-chrome';

// A port nothing is listening on right now, chosen by the operating system. Tests that start a
// server or an emulator take one of these instead of a fixed number, so two runs never fight over
// the same port and nothing has to assume something is already listening.
export function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

// The emulator jar is not in the repository; the Firebase CLI downloads it on demand. Say so in one
// place instead of dying with a connection error three screens later.
export function requireJar() {
  if (!existsSync(JAR)) {
    console.error('no Firestore emulator jar at ' + JAR);
    console.error('get it with: npx --yes firebase-tools setup:emulators:firestore   (or set PM_FS_JAR)');
    process.exit(2);
  }
  return JAR;
}
