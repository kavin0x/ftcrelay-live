import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const root = join(import.meta.dir, "..", "..");

describe("launch checklist", () => {
  test("vercel config keeps the CSP, the cron, and the SPA rewrite", () => {
    const vercel = readFileSync(join(root, "vercel.ts"), "utf8");
    expect(vercel).toContain("Content-Security-Policy");
    expect(vercel).toContain("crons");
    expect(vercel).toContain("/api/cron");
    expect(vercel).toContain("frame-ancestors 'none'");
  });

  test("env example stays on services a Vercel project can run without a custom domain", () => {
    const env = readFileSync(join(root, ".env.example"), "utf8");
    expect(env).toContain("BLOB_READ_WRITE_TOKEN");
    expect(env).toContain("CRON_SECRET");
    expect(env).toContain("AI_GATEWAY_URL");
    for (const key of ["RESEND_API_KEY", "TURNSTILE_SECRET", "LIVEKIT_API_KEY", "R2_BUCKET"]) {
      expect(env, key).not.toContain(key);
    }
  });

  test("cron is once a day so a Hobby deployment is accepted", () => {
    const vercel = readFileSync(join(root, "vercel.ts"), "utf8");
    expect(vercel).toContain('schedule: "0 13 * * *"');
    expect(vercel).not.toContain("0 * * * *");
  });
});
