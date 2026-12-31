// The copy stage remembers which files it put in dist so it can prune ones that are gone.
// A build killed while writing that file leaves it truncated or empty, and the next build then
// died on "Unexpected end of JSON input" - a red that says nothing about the code. Unreadable
// means absent: the stage copies everything and rewrites the list.
import { readFileSync, existsSync } from 'node:fs';

export function readCopyManifest(path) {
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
