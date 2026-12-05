import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { eq, lt } from "drizzle-orm";
import type { Database } from "./db";
import { sessionsAuth, users } from "./db/schema";

export type User = typeof users.$inferSelect;

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = "ftc_session";
export const CSRF_COOKIE = "ftc_csrf";

type RequestBag = { cookies: string[] };

export const requestStore = new AsyncLocalStorage<RequestBag>();

export function pushCookie(value: string) {
  const bag = requestStore.getStore();
  if (!bag) throw new Error("No request scope for cookie");
  bag.cookies.push(value);
}

export async function hashPassword(password: string): Promise<string> {
  if (typeof Bun !== "undefined" && Bun.password) {
    return Bun.password.hash(password, { algorithm: "argon2id" });
  }
  const { hash } = await import("@node-rs/argon2");
  return hash(password);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof Bun !== "undefined" && Bun.password) {
    return Bun.password.verify(password, stored);
  }
  const { verify } = await import("@node-rs/argon2");
  return verify(password, stored);
}

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function randomHex(bytes = 32): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("hex");
}

function cookie(name: string, value: string, maxAge: number, httpOnly: boolean): string {
  const parts = [
    `${name}=${value}`,
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (httpOnly) parts.push("HttpOnly");
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return rest.join("=");
  }
  return null;
}

export async function createSession(db: Database, userId: string): Promise<string> {
  const raw = randomHex();
  await db.insert(sessionsAuth).values({
    id: crypto.randomUUID(),
    tokenHash: hashToken(raw),
    userId,
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
  });
  const maxAge = Math.floor(TOKEN_TTL_MS / 1000);
  pushCookie(cookie(SESSION_COOKIE, raw, maxAge, true));
  pushCookie(cookie(CSRF_COOKIE, randomHex(16), maxAge, false));
  return raw;
}

export function clearSessionCookies() {
  pushCookie(cookie(SESSION_COOKIE, "", 0, true));
  pushCookie(cookie(CSRF_COOKIE, "", 0, false));
}

export async function userFromRequest(db: Database, request: Request): Promise<User | null> {
  const raw = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!raw) return null;
  const tokenHash = hashToken(raw);
  const [session] = await db
    .select()
    .from(sessionsAuth)
    .where(eq(sessionsAuth.tokenHash, tokenHash));
  if (!session || session.expiresAt.getTime() < Date.now()) return null;
  const [user] = await db.select().from(users).where(eq(users.id, session.userId));
  if (!user || user.deactivatedAt) return null;
  return user;
}

export function requireUser(user: User | null): User {
  if (!user) throw new Error("UNAUTHORIZED");
  return user;
}

export function requireRole(user: User, ...roles: User["role"][]): User {
  if (!roles.includes(user.role)) throw new Error("FORBIDDEN");
  return user;
}

export function assertCsrf(request: Request) {
  const cookieToken = readCookie(request.headers.get("cookie"), CSRF_COOKIE);
  const header = request.headers.get("x-ftcrelay-csrf");
  if (!cookieToken || !header || cookieToken !== header) {
    throw new Error("CSRF");
  }
}

export async function revokeSessionToken(db: Database, raw: string | null) {
  if (!raw) return;
  await db.delete(sessionsAuth).where(eq(sessionsAuth.tokenHash, hashToken(raw)));
}

export async function purgeExpiredSessions(db: Database): Promise<void> {
  await db.delete(sessionsAuth).where(lt(sessionsAuth.expiresAt, new Date()));
}

export async function revokeAllUserSessions(db: Database, userId: string): Promise<void> {
  await db.delete(sessionsAuth).where(eq(sessionsAuth.userId, userId));
}

export const PUBLIC_MUTATIONS = new Set(["signup", "login", "resetPassword", "requestPasswordReset"]);
