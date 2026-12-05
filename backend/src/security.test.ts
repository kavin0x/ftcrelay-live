import { describe, expect, test, afterEach } from "bun:test";
import { join } from "node:path";
import { createTestServer, gql } from "./test-harness";
import { recordingFilePath } from "./security/paths";
import { corsHeaders } from "./security/server";
import { clientKey } from "./security/rate-limit";
import { queryUsesIntrospection } from "./security/graphql";

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe("upload hardening", () => {
  test("registerRecording is not part of the API", async () => {
    const server = await createTestServer();
    dispose = server.dispose;
    const res = await gql(
      server.yoga,
      `mutation { registerRecording(meetingId: "00000000-0000-4000-8000-000000000000", durationSeconds: 1, claimedMinutes: 1, sha256: "x") { verified } }`,
    );
    expect(res.errors?.[0]?.message ?? "").toContain("registerRecording");
  });

  test("signup rejects short passwords", async () => {
    const server = await createTestServer();
    dispose = server.dispose;
    const res = await gql(
      server.yoga,
      `mutation { signup(email: "short@test.com", password: "short", name: "Sam", role: MENTEE, birthday: "2000-01-01") { user { id } } }`,
    );
    expect(res.errors?.[0]?.message).toContain("at least 8");
  });

  test("cors allows only local browser origins", () => {
    expect(corsHeaders("http://localhost:5173").get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(corsHeaders("https://evil.example").get("Access-Control-Allow-Origin")).toBeNull();
    expect(corsHeaders(null).get("Access-Control-Allow-Origin")).toBeNull();
  });

  test("client key ignores forwarded headers unless TRUST_PROXY is set", () => {
    const request = new Request("http://localhost/graphql", {
      headers: { "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8" },
    });
    const prev = process.env.TRUST_PROXY;
    delete process.env.TRUST_PROXY;
    expect(clientKey(request, "login")).toBe("login:direct");
    process.env.TRUST_PROXY = "1";
    expect(clientKey(request, "login")).toBe("login:1.2.3.4");
    if (prev === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prev;
  });

  test("introspection detection covers __type", () => {
    expect(queryUsesIntrospection(`{ __type(name: "User") { name } }`)).toBe(true);
    expect(queryUsesIntrospection(`{ me { id } }`)).toBe(false);
  });

  test("storage keys cannot traverse directories", () => {
    const root = join(import.meta.dir, "..", "data", "traversal-test");
    expect(() => recordingFilePath(root, "../etc/passwd")).toThrow();
  });
});
