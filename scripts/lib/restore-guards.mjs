// Guards for scripts/restore-firestore.mjs.
//
// A restore is the one operation in this repository that can destroy live data, so every check that
// stands between a mistyped environment variable and a production write lives here. This module has
// no network access and no side effects, so the checks can be tested directly and cheaply
// (tests/restore-guards.test.mjs) instead of being trusted because they look right.
//
// The four rules, in the order they are applied:
//   1. the target project is named explicitly and is never production;
//   2. the scope is named explicitly and exists in the dump;
//   3. CONFIRM_RESTORE spells out the target and the scope, exactly;
//   4. a scratch write lands under _restore_… and never on the source collection.

export const PRODUCTION_PROJECTS = Object.freeze(['pharmandi']);
export const SCRATCH_PREFIX = '_restore_';
export const SCOPE_ALL = 'all';

export class GuardError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GuardError';
    this.code = code;
  }
}

const PROJECT_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const SCOPE_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]*(\/[A-Za-z0-9_][A-Za-z0-9_-]*)*$/;
const SCRATCH_RE = /^_restore_[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function requireTargetProject(value) {
  const project = String(value ?? '').trim();
  if (!project) {
    throw new GuardError(
      'TARGET_PROJECT_MISSING',
      'TARGET_PROJECT is required. A restore never infers its target: name the project you mean to write into (for example pharmandi-staging).',
    );
  }
  if (PRODUCTION_PROJECTS.includes(project.toLowerCase())) {
    throw new GuardError(
      'TARGET_IS_PRODUCTION',
      `refusing to restore into "${project}": a production project is never a restore target (${PRODUCTION_PROJECTS.join(', ')}). Restore into a staging project and compare there.`,
    );
  }
  if (!PROJECT_RE.test(project)) {
    throw new GuardError('TARGET_PROJECT_INVALID', `"${project}" is not a Google Cloud project id.`);
  }
  return project;
}

export function requireScope(value) {
  const scope = String(value ?? '').trim();
  if (!scope) {
    throw new GuardError('SCOPE_MISSING', 'SCOPE is required: a collection path, or "all" for a full restore.');
  }
  if (scope === SCOPE_ALL) return SCOPE_ALL;
  if (!SCOPE_RE.test(scope)) {
    throw new GuardError('SCOPE_INVALID', `"${scope}" is not a Firestore collection path.`);
  }
  return scope;
}

export function requireConfirm(value, project, scope) {
  const expected = `restore ${project} ${scope}`;
  if (String(value ?? '') !== expected) {
    throw new GuardError(
      'CONFIRM_MISMATCH',
      `CONFIRM_RESTORE must be exactly "${expected}". Nothing was read and nothing was written.`,
    );
  }
  return expected;
}

export function resolveScratch(value, sourceCollection, now = new Date()) {
  const given = String(value ?? '');
  const scratch = given || `${SCRATCH_PREFIX}${now.toISOString().replace(/[:.]/g, '-')}`;
  if (!SCRATCH_RE.test(scratch)) {
    throw new GuardError(
      'SCRATCH_INVALID',
      `SCRATCH must match ${SCRATCH_PREFIX}… so a drill cannot write onto a live collection path (got "${scratch}").`,
    );
  }
  if (sourceCollection && scratch === sourceCollection) {
    throw new GuardError('SCRATCH_IS_SOURCE', `SCRATCH "${scratch}" is the collection being restored.`);
  }
  return scratch;
}

// Every collection in the dump is checked before a single document is written. A dump that is
// internally inconsistent is a corrupt backup, and finding that out halfway through a restore is
// the worst possible moment.
export function validateCollections(collections) {
  if (!Array.isArray(collections) || collections.length === 0) {
    throw new GuardError('DUMP_EMPTY', 'the dump lists no collections; refusing to restore from it.');
  }
  const seen = new Set();
  let documents = 0;
  for (const c of collections) {
    const path = String(c?.path ?? '');
    if (!SCOPE_RE.test(path)) {
      throw new GuardError('DUMP_COLLECTION_INVALID', `dump entry has an invalid collection path: ${JSON.stringify(c?.path)}`);
    }
    if (seen.has(path)) {
      throw new GuardError('DUMP_COLLECTION_DUPLICATE', `the dump lists "${path}" twice.`);
    }
    seen.add(path);
    if (!Number.isInteger(c.count) || c.count < 0) {
      throw new GuardError('DUMP_COUNT_INVALID', `"${path}" carries no document count.`);
    }
    if (!Array.isArray(c.documents)) {
      throw new GuardError('DUMP_DOCUMENTS_MISSING', `"${path}" carries no documents array.`);
    }
    if (c.documents.length !== c.count) {
      throw new GuardError(
        'DUMP_COUNT_MISMATCH',
        `"${path}" claims ${c.count} documents but carries ${c.documents.length}.`,
      );
    }
    for (const doc of c.documents) {
      const id = String(doc?.name ?? '').split('/').filter(Boolean).pop();
      if (!id) throw new GuardError('DUMP_DOCUMENT_INVALID', `"${path}" has a document with no id.`);
    }
    documents += c.count;
  }
  return { collections: collections.length, documents };
}

export function selectScope(collections, scope) {
  if (scope === SCOPE_ALL) return collections.slice();
  const hit = collections.find((c) => c.path === scope);
  if (!hit) {
    const available = collections.map((c) => `${c.path} (${c.count})`).join(', ') || 'none';
    throw new GuardError('SCOPE_NOT_IN_DUMP', `"${scope}" is not in this backup. Available: ${available}`);
  }
  return [hit];
}

// A full restore writes to real collection paths, so it may only run against collections that hold
// nothing. This is what makes "restore everything" safe to offer at all: if anything is already
// there, the restore refuses before writing rather than merging over it.
export async function assertTargetEmpty(collections, listDocumentIds) {
  const occupied = [];
  for (const c of collections) {
    const ids = await listDocumentIds(c.path);
    if (ids.length) occupied.push(`${c.path} (${ids.length === 1 ? 'holds documents' : `${ids.length}+ documents`})`);
  }
  if (occupied.length) {
    throw new GuardError(
      'TARGET_NOT_EMPTY',
      `a full restore needs empty collections; these already hold data: ${occupied.join(', ')}. Nothing was written.`,
    );
  }
  return true;
}

// The single entry point the CLI uses. Everything above is applied in one place so there is no
// second, weaker code path that could reach a write.
export function planRestore(env, dump, now = new Date()) {
  const project = requireTargetProject(env.TARGET_PROJECT);

  const sourceProject = String(dump?.project ?? '');
  if (sourceProject && sourceProject.toLowerCase() === project.toLowerCase()) {
    throw new GuardError(
      'TARGET_IS_SOURCE_PROJECT',
      `the dump came from "${sourceProject}" and the target is the same project. A restore never writes into the database it was taken from.`,
    );
  }

  const scope = requireScope(env.SCOPE ?? env.COLLECTION);
  requireConfirm(env.CONFIRM_RESTORE, project, scope);

  const checked = validateCollections(dump?.collections);
  const selected = selectScope(dump.collections, scope);

  const mode = scope === SCOPE_ALL ? 'inplace' : 'scratch';
  const scratch = mode === 'scratch' ? resolveScratch(env.SCRATCH, selected[0].path, now) : null;

  return {
    project,
    sourceProject,
    scope,
    mode,
    scratch,
    collections: selected,
    dump: { collections: checked.collections, documents: checked.documents },
  };
}
