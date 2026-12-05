import type { Database } from "../db";
import { consumeRateLimit, clientKey } from "./rate-limit";

const GLOBAL_RATE = Number(process.env.GLOBAL_RATE_LIMIT ?? 300);
const GLOBAL_WINDOW = Number(process.env.GLOBAL_RATE_WINDOW_MS ?? 60_000);

export async function applyGlobalRateLimit(db: Database, request: Request): Promise<void> {
  await consumeRateLimit(db, clientKey(request, "global"), GLOBAL_RATE, GLOBAL_WINDOW);
}

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function configuredOrigins(): Set<string> {
  const fromEnv =
    process.env.ALLOWED_ORIGINS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) ?? [];
  const set = new Set(fromEnv);
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    set.add(`https://${vercelUrl}`);
    set.add(`http://${vercelUrl}`);
  }
  return set;
}

function isAllowedOrigin(origin: string): boolean {
  if (LOCAL_ORIGIN.test(origin)) return true;
  return configuredOrigins().has(origin);
}

export function corsHeaders(origin: string | null): Headers {
  const headers = new Headers();
  if (origin && isAllowedOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "content-type, authorization");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Vary", "Origin");
  }
  return headers;
}

export function securityHeaders(headers: Headers): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'",
  );
  headers.set(
    "Permissions-Policy",
    "geolocation=(), microphone=(), camera=()",
  );
}