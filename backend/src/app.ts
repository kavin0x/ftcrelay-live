import { createYoga } from "graphql-yoga";
import { eq } from "drizzle-orm";
import { requestStore, purgeExpiredSessions, userFromRequest } from "./auth";
import { initAppData } from "./db";
import { connections, meetings, recordings, storedFiles } from "./db/schema";
import { schema, assertUploadAllowed } from "./schema";
import type { GraphQLContext } from "./context";
import { securityGraphQLPlugins } from "./security/graphql";
import { recordingFilePath } from "./security/paths";
import { applyGlobalRateLimit, corsHeaders, securityHeaders } from "./security/server";
import { isProduction } from "./security/config";
import { adminRecordingResponse, writeRecordingBytes } from "./storage/recordings";
import { runReminders } from "./reminders";

type AppState = {
  yoga: ReturnType<typeof createYoga<GraphQLContext>>;
  db: Awaited<ReturnType<typeof initAppData>>["db"];
  recordingsDir: string;
};

let ready: Promise<AppState> | undefined;

async function boot(): Promise<AppState> {
  const { db, recordingsDir } = await initAppData();
  await purgeExpiredSessions(db);
  const yoga = createYoga<GraphQLContext>({
    schema,
    maskedErrors: isProduction(),
    graphqlEndpoint: "/graphql",
    plugins: securityGraphQLPlugins(),
    context: async ({ request }): Promise<GraphQLContext> => {
      const user = await userFromRequest(db, request);
      return { db, recordingsDir, user, request };
    },
  });
  return { yoga, db, recordingsDir };
}

export async function getApp(): Promise<AppState> {
  if (!ready) ready = boot();
  return ready;
}

export function resetAppForTests() {
  ready = undefined;
}

function logEvent(level: string, msg: string, extra?: Record<string, unknown>) {
  console.log(JSON.stringify({ level, msg, ...extra, time: new Date().toISOString() }));
}

async function canReadKey(app: AppState, request: Request, key: string): Promise<boolean> {
  const user = await userFromRequest(app.db, request);
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  const [recording] = await app.db.select().from(recordings).where(eq(recordings.storageKey, key));
  if (recording) {
    const [meeting] = await app.db.select().from(meetings).where(eq(meetings.id, recording.meetingId));
    return Boolean(meeting && (meeting.mentorId === user.id || meeting.menteeId === user.id));
  }
  const [file] = await app.db.select().from(storedFiles).where(eq(storedFiles.storageKey, key));
  if (!file || file.status !== "READY") return false;
  if (file.ownerId === user.id) return true;
  if (file.connectionId) {
    const [connection] = await app.db.select().from(connections).where(eq(connections.id, file.connectionId));
    return Boolean(connection && (connection.mentorId === user.id || connection.menteeId === user.id));
  }
  if (file.meetingId) {
    const [meeting] = await app.db.select().from(meetings).where(eq(meetings.id, file.meetingId));
    return Boolean(meeting && (meeting.mentorId === user.id || meeting.menteeId === user.id));
  }
  return false;
}

async function handleInner(request: Request): Promise<Response> {
  const app = await getApp();
  const extra = corsHeaders(request.headers.get("Origin"));
  if (request.method === "OPTIONS") {
    securityHeaders(extra);
    return new Response(null, { status: 204, headers: extra });
  }
  const url = new URL(request.url);

  if (url.pathname === "/api/cron" && request.method === "GET") {
    const secret = process.env.CRON_SECRET;
    const header = request.headers.get("authorization");
    if (!secret || header !== `Bearer ${secret}`) {
      return new Response("FORBIDDEN", { status: 403, headers: extra });
    }
    const sent = await runReminders(app.db);
    logEvent("info", "reminders", { sent });
    return Response.json({ ok: true, sent }, { headers: extra });
  }

  if ((url.pathname.startsWith("/recordings/") || url.pathname.startsWith("/files/")) && request.method === "GET") {
    const key = decodeURIComponent(url.pathname.split("/").slice(2).join("/"));
    try {
      recordingFilePath(app.recordingsDir, key);
    } catch {
      return new Response("Not found", { status: 404, headers: extra });
    }
    if (!(await canReadKey(app, request, key))) {
      return new Response("FORBIDDEN", { status: 403, headers: extra });
    }
    const body = await adminRecordingResponse(app.recordingsDir, key);
    if (!body) return new Response("Not found", { status: 404, headers: extra });
    securityHeaders(extra);
    extra.forEach((value, name) => body.headers.set(name, value));
    return body;
  }

  if (url.pathname === "/upload" && request.method === "POST") {
    const userCtx: GraphQLContext = {
      db: app.db,
      recordingsDir: app.recordingsDir,
      user: await userFromRequest(app.db, request),
      request,
    };
    try {
      const form = await request.formData();
      const storageKey = String(form.get("storageKey") ?? "");
      const file = form.get("file");
      await assertUploadAllowed(userCtx, storageKey);
      if (!(file instanceof Blob)) throw new Error("Missing file");
      const bytes = new Uint8Array(await file.arrayBuffer());
      await writeRecordingBytes(app.recordingsDir, storageKey, bytes);
      return Response.json({ ok: true }, { headers: extra });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload failed";
      const status = message === "UNAUTHORIZED" || message === "CSRF" ? 401 : message === "FORBIDDEN" ? 403 : 400;
      return Response.json({ error: message }, { status, headers: extra });
    }
  }

  try {
    await applyGlobalRateLimit(app.db, request);
  } catch {
    const headers = new Headers({ "Retry-After": "60" });
    extra.forEach((value, key) => headers.set(key, value));
    securityHeaders(headers);
    return new Response("Too Many Requests", { status: 429, headers });
  }

  const response = await app.yoga.fetch(request);
  extra.forEach((value, key) => response.headers.set(key, value));
  const bag = requestStore.getStore();
  for (const cookie of bag?.cookies ?? []) response.headers.append("set-cookie", cookie);
  securityHeaders(response.headers);
  return response;
}

export async function handleHttpRequest(request: Request): Promise<Response> {
  return requestStore.run({ cookies: [] }, () => handleInner(request));
}

export function scheduleSessionPurge(): void {
  void getApp().then(({ db }) => {
    setInterval(() => {
      void purgeExpiredSessions(db);
    }, 60 * 60 * 1000).unref?.();
  });
}
