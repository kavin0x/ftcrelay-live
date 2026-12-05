import { eq } from "drizzle-orm";
import type { Database } from "../db";
import { rateLimits } from "../db/schema";
import { RATE_WINDOW_MS } from "./config";

export async function consumeRateLimit(
  db: Database,
  key: string,
  limit: number,
  windowMs = RATE_WINDOW_MS,
): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    const [bucket] = await tx.select().from(rateLimits).where(eq(rateLimits.key, key));
    if (!bucket || now.getTime() >= bucket.resetAt.getTime()) {
      const resetAt = new Date(now.getTime() + windowMs);
      if (!bucket) {
        await tx.insert(rateLimits).values({ key, count: 1, resetAt });
      } else {
        await tx.update(rateLimits).set({ count: 1, resetAt }).where(eq(rateLimits.key, key));
      }
      return;
    }
    if (bucket.count >= limit) throw new Error("RATE_LIMITED");
    await tx
      .update(rateLimits)
      .set({ count: bucket.count + 1 })
      .where(eq(rateLimits.key, key));
  });
}

function trustClientIp(): boolean {
  return (
    process.env.TRUST_PROXY === "1" ||
    Boolean(process.env.VERCEL) ||
    Boolean(process.env.VERCEL_URL)
  );
}

export function clientKey(request: Request, scope: string): string {
  if (!trustClientIp()) return `${scope}:direct`;
  const forwarded = request.headers.get("x-forwarded-for");
  const ip =
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "direct";
  return `${scope}:${ip}`;
}

export async function clearRateLimitsForTests(db: Database): Promise<void> {
  await db.delete(rateLimits);
}
