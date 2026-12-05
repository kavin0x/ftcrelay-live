process.env.NODE_ENV = "test";
process.env.MIN_BYTES_PER_RECORDING_SECOND = "1";
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "test-admin-password-16chars";
process.env.SIGNUP_RATE_LIMIT = "100000";
process.env.LOGIN_RATE_LIMIT = "100000";
process.env.UPLOAD_RATE_LIMIT = "100000";
process.env.GLOBAL_RATE_LIMIT = "1000000";

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createYoga } from "graphql-yoga";
import { eq } from "drizzle-orm";
import { CSRF_COOKIE, requestStore, userFromRequest } from "./auth";
import { createMemoryDatabase, seedAdmin, type Database } from "./db";
import { users } from "./db/schema";
import type { GraphQLContext } from "./context";
import { schema } from "./schema";
import { securityGraphQLPlugins } from "./security/graphql";

export async function createTestServer() {
  const dir = join(import.meta.dir, "..", "data", "test", crypto.randomUUID());
  mkdirSync(dir, { recursive: true });
  const recordingsDir = join(dir, "recordings");
  mkdirSync(recordingsDir, { recursive: true });
  const opened = await createMemoryDatabase();
  await seedAdmin(opened.db);
  const yoga = createYoga<GraphQLContext>({
    schema,
    maskedErrors: false,
    plugins: securityGraphQLPlugins(),
    context: async ({ request }): Promise<GraphQLContext> => ({
      db: opened.db,
      recordingsDir,
      user: await userFromRequest(opened.db, request),
      request,
    }),
  });
  return {
    yoga,
    db: opened.db,
    recordingsDir,
    dispose: async () => {
      await opened.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export type GqlResult = {
  data?: Record<string, unknown>;
  errors?: { message: string }[];
  cookie: string;
};

function cookieHeader(jar: Map<string, string>): string {
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

function storeCookies(jar: Map<string, string>, setCookies: string[]) {
  for (const raw of setCookies) {
    const [pair] = raw.split(";");
    const eqAt = pair?.indexOf("=") ?? -1;
    if (!pair || eqAt < 0) continue;
    const name = pair.slice(0, eqAt).trim();
    const value = pair.slice(eqAt + 1).trim();
    if (!value) jar.delete(name);
    else jar.set(name, value);
  }
}

export async function gql(
  yoga: ReturnType<typeof createYoga<GraphQLContext>>,
  query: string,
  variables?: Record<string, unknown>,
  jar: Map<string, string> = new Map(),
): Promise<GqlResult> {
  const cookie = cookieHeader(jar);
  const csrf = jar.get(CSRF_COOKIE);
  return requestStore.run({ cookies: [] }, async () => {
    const res = await yoga.fetch(
      new Request("http://localhost/graphql", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cookie ? { cookie } : {}),
          ...(csrf ? { "x-ftcrelay-csrf": csrf } : {}),
        },
        body: JSON.stringify({ query, variables }),
      }),
    );
    const bag = requestStore.getStore();
    storeCookies(jar, bag?.cookies ?? []);
    const json = (await res.json()) as { data?: Record<string, unknown>; errors?: { message: string }[] };
    return { ...json, cookie: cookieHeader(jar) };
  });
}

export async function signup(
  yoga: ReturnType<typeof createYoga<GraphQLContext>>,
  email: string,
  password: string,
  name: string,
  role: "MENTEE" | "MENTOR",
  jar: Map<string, string> = new Map(),
) {
  const res = await gql(
    yoga,
    `mutation($email: String!, $password: String!, $name: String!, $role: Role!, $birthday: String!) {
      signup(email: $email, password: $password, name: $name, role: $role, birthday: $birthday) { user { id role } }
    }`,
    { email, password, name, role, birthday: "2000-01-01" },
    jar,
  );
  if (res.errors?.length) throw new Error(res.errors[0]?.message);
  return { jar, user: (res.data?.signup as { user: { id: string; role: string } }).user };
}

export async function adminJar(yoga: ReturnType<typeof createYoga<GraphQLContext>>, db: Database) {
  const [admin] = await db.select().from(users).where(eq(users.role, "ADMIN"));
  if (!admin) throw new Error("admin missing");
  const jar = new Map<string, string>();
  const res = await gql(
    yoga,
    `mutation($email: String!, $password: String!) { login(email: $email, password: $password) { user { id } } }`,
    { email: admin.email, password: process.env.ADMIN_PASSWORD },
    jar,
  );
  if (res.errors?.length) throw new Error(res.errors[0]?.message);
  return jar;
}
