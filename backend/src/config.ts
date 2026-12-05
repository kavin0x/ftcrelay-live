import { join } from "node:path";

export function resolvePaths() {
  const root = process.env.BACKEND_ROOT ?? join(import.meta.dir, "..");
  const sqlitePath =
    process.env.SQLITE_PATH ?? join(root, "data", "app.sqlite");
  const recordingsDir =
    process.env.RECORDINGS_DIR ?? join(root, "data", "recordings");
  return { root, sqlitePath, recordingsDir };
}