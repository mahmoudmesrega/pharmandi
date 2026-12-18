// A path that comes from the environment is a path a test harness chose, not one the product trusts. These
// scripts are developer tools, so the rule is simple and loud: the resolved path must stay inside the
// repository. Anything that climbs out is refused rather than read, which also keeps a mistyped variable from
// pointing a test at a directory that has nothing to do with this project.
//
// 18 Dec 2026, CodeQL path-injection triage: this replaces `resolve(process.env.PM_SITE_DIR || 'dist')` in
// the browser tests. Same default, same meaning, plus a check that the result is under the repository root.
import { resolve, sep } from 'node:path';

export const REPO_ROOT = resolve(new URL('../..', import.meta.url).pathname);

export function confinePath(value, fallback = 'dist', root = REPO_ROOT) {
  const target = resolve(root, value || fallback);
  const inside = target === root || target.startsWith(root + sep);
  if (!inside) {
    throw new Error('refusing a path outside the repository: ' + target);
  }
  return target;
}
