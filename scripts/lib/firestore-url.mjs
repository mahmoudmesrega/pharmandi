// Where the Firestore REST calls go.
//
// Production uses the public endpoint. FIRESTORE_EMULATOR_HOST points the same code at the local
// emulator (or a test double), which is what lets the restore path be exercised end to end without
// touching a real project. The emulator accepts any bearer, so no credential is needed there.

export const databaseId = (env = process.env) => env.FIRESTORE_DATABASE || '(default)';

export const emulatorMode = (env = process.env) => Boolean(env.FIRESTORE_EMULATOR_HOST);

export function firestoreBase(project, env = process.env) {
  const database = encodeURIComponent(databaseId(env));
  const suffix = `/v1/projects/${project}/databases/${database}/documents`;
  const host = env.FIRESTORE_EMULATOR_HOST;
  return host ? `http://${host}${suffix}` : `https://firestore.googleapis.com${suffix}`;
}
