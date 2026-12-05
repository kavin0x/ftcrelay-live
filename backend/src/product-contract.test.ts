import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  MAX_UPLOAD_BYTES,
  MIN_BYTES_PER_RECORDING_SECOND,
  MIN_PASSWORD_LENGTH,
  WEAK_ADMIN_PASSWORDS,
  assertProductionBootSafety,
} from "./security/config";

const schemaTs = readFileSync(join(import.meta.dir, "schema.ts"), "utf8");

describe("product contract (enforced, not prose docs)", () => {
  test("GraphQL Role enum is MENTEE, MENTOR, ADMIN only", () => {
    const m = schemaTs.match(
      /enumType\("Role"[\s\S]*?values:\s*\[([^\]]+)\]/,
    );
    expect(m?.[1]).toBeTruthy();
    const values = m![1]!
      .replace(/"/g, "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(values.sort()).toEqual(["ADMIN", "MENTEE", "MENTOR"]);
  });

  test("production admin password policy", () => {
    const prev = process.env.NODE_ENV;
    const pass = process.env.ADMIN_PASSWORD;
    process.env.NODE_ENV = "production";

    process.env.ADMIN_PASSWORD = "short";
    expect(() => assertProductionBootSafety()).toThrow(/16 characters/);

    expect(WEAK_ADMIN_PASSWORDS.has("admin-change-me")).toBe(true);

    process.env.ADMIN_PASSWORD = "valid-admin-pass-16";
    expect(() => assertProductionBootSafety()).not.toThrow();

    if (pass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = pass;
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;
  });

  test("documented security defaults match config module", () => {
    expect(MAX_UPLOAD_BYTES).toBe(512 * 1024 * 1024);
    expect(MIN_BYTES_PER_RECORDING_SECOND).toBe(400);
    expect(MIN_PASSWORD_LENGTH).toBe(8);
  });
});