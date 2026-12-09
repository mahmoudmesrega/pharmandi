#!/usr/bin/env node
// The restore guards, runnable on their own.
//
// The restore workflow runs this in a job of its own, before any credential is minted, so a
// mis-typed dispatch fails in seconds and cannot reach Google at all. It is the same module the
// restore itself uses, so the two cannot drift apart.
//
// Environment: TARGET_PROJECT, SCOPE (or COLLECTION), CONFIRM_RESTORE, SCRATCH (optional).
// Exit: 0 the environment is acceptable; 2 refused, with the reason on stderr.

import { GuardError, requireConfirm, requireScope, requireTargetProject, resolveScratch } from './lib/restore-guards.mjs';

try {
  const project = requireTargetProject(process.env.TARGET_PROJECT);
  const scope = requireScope(process.env.SCOPE ?? process.env.COLLECTION);
  requireConfirm(process.env.CONFIRM_RESTORE, project, scope);
  const scratch = scope === 'all' ? null : resolveScratch(process.env.SCRATCH, scope);
  console.log(`accepted: restore ${project} ${scope}${scratch ? ` into ${scratch}` : ' at the dump collection paths'}`);
} catch (err) {
  if (err instanceof GuardError) {
    console.error(`refused (${err.code}): ${err.message}`);
    process.exit(2);
  }
  throw err;
}
