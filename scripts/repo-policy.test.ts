import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const ROOT = join(import.meta.dir, "..");

function readJson(rel: string) {
  return JSON.parse(readFileSync(join(ROOT, rel), "utf8")) as Record<
    string,
    unknown
  >;
}

const FORBIDDEN_RUNTIME_DEPS = [
  "express",
  "better-sqlite3",
  "ioredis",
  "postgres",
  "ws",
  "dotenv",
];

describe("repo policy", () => {
  test("root packageManager is bun", () => {
    const root = readJson("package.json") as { packageManager?: string };
    expect(root.packageManager?.startsWith("bun@")).toBe(true);
  });

  test("backend does not use blocklisted Node-only stacks from agent boilerplate", () => {
    const pkg = readJson("backend/package.json") as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = {
      ...pkg.dependencies,
      ...pkg.devDependencies,
    };
    for (const name of FORBIDDEN_RUNTIME_DEPS) {
      expect(deps[name], name).toBeUndefined();
    }
    expect(deps.pg, "node driver for Vercel Postgres").toBeTruthy();
  });

  test("no duplicate backend CLAUDE.md (use .cursor/rules only)", () => {
    let claudeExists = false;
    try {
      readFileSync(join(ROOT, "backend/CLAUDE.md"));
      claudeExists = true;
    } catch {
      claudeExists = false;
    }
    expect(claudeExists).toBe(false);
  });

  test("frontend test script uses vitest (not misread backend bun-only rule)", () => {
    const pkg = readJson("frontend/package.json") as { scripts?: { test?: string } };
    expect(pkg.scripts?.test).toContain("vitest");
  });

  test("node_modules are not tracked in git", () => {
    const proc = Bun.spawnSync({
      cmd: ["git", "ls-files"],
      cwd: ROOT,
      stdout: "pipe",
    });
    const files = new TextDecoder().decode(proc.stdout).split("\n").filter(Boolean);
    const bad = files.filter((path) => /(^|\/)node_modules\//.test(path));
    expect(bad).toEqual([]);
  });

  test("CI runs backend tests, frontend tests, lint, and build", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toContain("bun test");
    expect(ci).toContain("bun run lint");
    expect(ci).toContain("bun run build");
  });
});