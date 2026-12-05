import { mkdirSync } from "node:fs";
import { sql } from "drizzle-orm";
import { eq } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { BunSQLDatabase } from "drizzle-orm/bun-sql";
import { hashPassword } from "./auth";
import { resolvePaths } from "./config";
import { assertProductionBootSafety } from "./security/config";
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_ADMIN_NAME,
} from "./defaults";
import { migrationStatements } from "./db-migrations";
import * as schema from "./db/schema";

export type Database =
  | PgliteDatabase<typeof schema>
  | NodePgDatabase<typeof schema>
  | BunSQLDatabase<typeof schema>;

async function applyMigrations(db: Database) {
  for (const statement of migrationStatements()) {
    await db.execute(sql.raw(statement));
  }
}

export async function createMemoryDatabase(): Promise<{
  db: Database;
  close: () => Promise<void>;
}> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await applyMigrations(db);
  return { db, close: () => client.close() };
}

async function openPostgres(url: string): Promise<Database> {
  if (typeof Bun !== "undefined" && Bun.SQL) {
    const { drizzle } = await import("drizzle-orm/bun-sql");
    const db = drizzle(url, { schema });
    await applyMigrations(db);
    return db;
  }
  const pg = (await import("pg")).default;
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new pg.Pool({ connectionString: url });
  const db = drizzle(pool, { schema });
  await applyMigrations(db);
  return db;
}

async function openLocalFile(): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { join } = await import("node:path");
  const { root } = resolvePaths();
  const dir = join(root, "data", "pglite");
  mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  await applyMigrations(db);
  return db;
}

let singleton: Promise<{ db: Database; recordingsDir: string }> | undefined;

export async function initAppData() {
  if (!singleton) {
    singleton = (async () => {
      const url = process.env.DATABASE_URL?.trim();
      const db = url ? await openPostgres(url) : await openLocalFile();
      const { recordingsDir } = resolvePaths();
      mkdirSync(recordingsDir, { recursive: true });
      await seedAdmin(db);
      return { db, recordingsDir };
    })();
  }
  return singleton;
}

export function resetAppDataForTests() {
  singleton = undefined;
}

export async function seedAdmin(db: Database) {
  assertProductionBootSafety();
  const email = (process.env.ADMIN_EMAIL ?? DEFAULT_ADMIN_EMAIL).toLowerCase();
  const isProd = process.env.NODE_ENV === "production";
  const password =
    process.env.ADMIN_PASSWORD ?? (isProd ? undefined : "admin-change-me");
  if (!password) throw new Error("ADMIN_PASSWORD is required");
  const [existing] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email));
  if (!existing) {
    await db.insert(schema.users).values({
      id: crypto.randomUUID(),
      email,
      passwordHash: await hashPassword(password),
      name: process.env.ADMIN_NAME ?? DEFAULT_ADMIN_NAME,
      role: "ADMIN",
      timezone: "UTC",
      isMinor: false,
      createdAt: new Date(),
    });
  }
}

export async function pingDatabase(db: Database): Promise<void> {
  await db.execute(sql`select 1`);
}
