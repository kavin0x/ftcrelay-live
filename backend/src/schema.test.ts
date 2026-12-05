import { afterEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { writeFileSync } from "node:fs";
import { createTestServer, gql, signup } from "./test-harness";
import { craftWebmDuration } from "./media-duration";
import { meetings } from "./db/schema";
import { sha256Hex } from "./crypto";
import { recordingFilePath } from "./security/paths";

let dispose: (() => Promise<void>) | undefined;
afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

async function pair() {
  const server = await createTestServer();
  dispose = server.dispose;
  const mentee = await signup(server.yoga, `mentee-${crypto.randomUUID()}@t.dev`, "password1", "Ada Mentee", "MENTEE");
  const mentor = await signup(server.yoga, `mentor-${crypto.randomUUID()}@t.dev`, "password1", "Grace Mentor", "MENTOR");
  const profile = await gql(
    server.yoga,
    `mutation($bio: String!, $headline: String!, $topics: [String!]!) {
      createMentorProfile(bio: $bio, headline: $headline, topics: $topics) { userId status }
    }`,
    { bio: "I teach Java and control systems for FTC.", headline: "Java mentor", topics: ["Java"] },
    mentor.jar,
  );
  expect(profile.errors).toBeUndefined();
  const admin = await signup(server.yoga, `nope-${crypto.randomUUID()}@t.dev`, "password1", "Not Admin", "MENTEE");
  const adminLogin = await gql(
    server.yoga,
    `mutation { login(email: "admin@ftcrelay.local", password: "test-admin-password-16chars") { user { id role } } }`,
  );
  expect(adminLogin.data?.login).toBeTruthy();
  const approved = await gql(
    server.yoga,
    `mutation($id: ID!) { approveMentor(userId: $id, status: ACTIVE) }`,
    { id: mentor.user.id },
    adminLogin.cookie ? undefined : undefined,
  );
  return { server, mentee, mentor, adminJar: (await import("./test-harness")).adminJar, admin, approved };
}

test("login returns account not found with client code", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const res = await gql(
    server.yoga,
    `mutation { login(email: "missing@example.com", password: "password1") { user { id } } }`,
  );
  expect(res.errors?.[0]?.message).toBe("Account not found");
  expect((res.errors?.[0] as { extensions?: { code?: string } }).extensions?.code).toBe("ACCOUNT_NOT_FOUND");
});

test("signup normalizes email and rejects duplicates and admin role", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const email = `Case-${crypto.randomUUID()}@Example.com`;
  const first = await signup(server.yoga, email, "password1", "Ada", "MENTEE");
  expect(first.user.role).toBe("MENTEE");
  const dup = await gql(server.yoga, `mutation($email: String!) { signup(email: $email, password: "password1", name: "Ada", role: MENTEE, birthday: "2000-01-01") { user { id } } }`, { email: email.toLowerCase() });
  expect(dup.errors?.[0]?.message).toBe("Registration failed");
  const admin = await gql(server.yoga, `mutation { signup(email: "a@b.co", password: "password1", name: "Ada", role: ADMIN, birthday: "2000-01-01") { user { id } } }`);
  expect(admin.errors?.[0]?.message).toBe("Cannot sign up as admin");
  const me = await gql(server.yoga, `query { me { id email } }`, {}, first.jar);
  expect((me.data?.me as { email: string }).email).toBe(email.toLowerCase());
});

test("mutations require the csrf cookie after login", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const account = await signup(server.yoga, `csrf-${crypto.randomUUID()}@t.dev`, "password1", "Ada", "MENTEE");
  const stripped = new Map(account.jar);
  stripped.delete("ftc_csrf");
  const res = await gql(server.yoga, `mutation { logout }`, {}, stripped);
  expect(res.errors?.[0]?.message).toBe("CSRF");
});

test("a mentor cannot earn hours without the mentee checking in", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const mentee = await signup(server.yoga, `m-${crypto.randomUUID()}@t.dev`, "password1", "Ada", "MENTEE");
  const mentor = await signup(server.yoga, `g-${crypto.randomUUID()}@t.dev`, "password1", "Grace", "MENTOR");
  await gql(server.yoga, `mutation { createMentorProfile(bio: "Teaching autonomous routines.", headline: "Auto", topics: ["Java"]) { userId } }`, {}, mentor.jar);
  const { adminJar } = await import("./test-harness");
  const admin = await adminJar(server.yoga, server.db);
  await gql(server.yoga, `mutation($id: ID!) { approveMentor(userId: $id, status: ACTIVE) }`, { id: mentor.user.id }, admin);
  const rules = await gql(server.yoga, `mutation { setAvailability(weekdays: [0,1,2,3,4,5,6], startMinutes: [0,0,0,0,0,0,0], endMinutes: [1440,1440,1440,1440,1440,1440,1440]) { id } }`, {}, mentor.jar);
  expect(rules.errors).toBeUndefined();
  const intro = await gql(server.yoga, `mutation($id: ID!) { requestConnection(mentorId: $id, intro: "We need help with Java.") { id } }`, { id: mentor.user.id }, mentee.jar);
  const connectionId = (intro.data?.requestConnection as { id: string }).id;
  await gql(server.yoga, `mutation($id: ID!) { respondConnection(id: $id, accept: true) { status } }`, { id: connectionId }, mentor.jar);
  const start = new Date(Date.now() + 48 * 60 * 60 * 1000);
  start.setUTCHours(15, 0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const booked = await gql(
    server.yoga,
    `mutation($id: ID!, $start: DateTime!, $end: DateTime!) { bookMeeting(connectionId: $id, start: $start, end: $end, mode: ONLINE, repeatWeekly: 1) { id } }`,
    { id: connectionId, start: start.toISOString(), end: end.toISOString() },
    mentee.jar,
  );
  expect(booked.errors).toBeUndefined();
  const meetingId = (booked.data?.bookMeeting as { id: string }[])[0]!.id;
  await gql(server.yoga, `mutation($id: ID!) { respondMeeting(meetingId: $id, accept: true) { status } }`, { id: meetingId }, mentor.jar);
  await server.db.update(meetings).set({ scheduledStart: new Date(), scheduledEnd: new Date(Date.now() + 60 * 60 * 1000) }).where(eq(meetings.id, meetingId));
  const viewed = await gql(server.yoga, `query($id: ID!) { meeting(id: $id) { checkinCode } }`, { id: meetingId }, mentor.jar);
  const code = (viewed.data?.meeting as { checkinCode: string }).checkinCode;
  await gql(server.yoga, `mutation($id: ID!) { recordConsent(meetingId: $id) }`, { id: meetingId }, mentor.jar);
  await gql(server.yoga, `mutation($id: ID!) { recordConsent(meetingId: $id) }`, { id: meetingId }, mentee.jar);
  await gql(server.yoga, `mutation($id: ID!, $code: String!) { checkIn(meetingId: $id, code: $code) { status } }`, { id: meetingId, code }, mentor.jar);
  const solo = await gql(server.yoga, `mutation($id: ID!, $code: String!) { checkOut(meetingId: $id, code: $code) { status } }`, { id: meetingId, code }, mentor.jar);
  expect(solo.errors?.[0]?.message).toContain("Both people must check in");
});

test("finalize rejects a stranger, a missing file, and a bad hash", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const mentor = await signup(server.yoga, `rec-${crypto.randomUUID()}@t.dev`, "password1", "Grace", "MENTOR");
  const stranger = await signup(server.yoga, `str-${crypto.randomUUID()}@t.dev`, "password1", "Bea", "MENTEE");
  const meetingId = crypto.randomUUID();
  await server.db.insert(meetings).values({
    id: meetingId,
    connectionId: null,
    mentorId: mentor.user.id,
    menteeId: stranger.user.id,
    mode: "ONLINE",
    status: "ENDED",
    scheduledStart: new Date(Date.now() - 30_000),
    scheduledEnd: new Date(),
    startedAt: new Date(Date.now() - 30_000),
    endedAt: new Date(),
    meetingLink: "",
    locationName: "",
    locationAddress: "",
    locationNotes: "",
    checkinCode: "000000",
    mentorCheckedInAt: new Date(Date.now() - 30_000),
    menteeCheckedInAt: new Date(Date.now() - 3600_000),
    mentorCheckedOutAt: new Date(),
    menteeCheckedOutAt: new Date(),
    mentorConsentAt: new Date(),
    menteeConsentAt: new Date(),
    seriesId: null,
    reminderDaySent: false,
    reminderHourSent: false,
  });
  const { volunteerHours } = await import("./db/schema");
  await server.db.insert(volunteerHours).values({
    id: crypto.randomUUID(),
    meetingId,
    mentorId: mentor.user.id,
    minutes: 60,
    status: "PENDING",
    signedOffBy: null,
    signedOffAt: null,
  });
  const intent = await gql(server.yoga, `mutation($id: ID!) { recordingUploadRequest(meetingId: $id) { storageKey } }`, { id: meetingId }, mentor.jar);
  const storageKey = (intent.data?.recordingUploadRequest as { storageKey: string }).storageKey;
  const denied = await gql(
    server.yoga,
    `mutation($id: ID!, $key: String!, $sha: String!) { finalizeRecording(meetingId: $id, storageKey: $key, sha256: $sha) { verified } }`,
    { id: meetingId, key: storageKey, sha: "abc" },
    stranger.jar,
  );
  expect(denied.errors?.[0]?.message).toBe("FORBIDDEN");
  const missing = await gql(
    server.yoga,
    `mutation($id: ID!, $key: String!, $sha: String!) { finalizeRecording(meetingId: $id, storageKey: $key, sha256: $sha) { verified } }`,
    { id: meetingId, key: storageKey, sha: "abc" },
    mentor.jar,
  );
  expect(missing.errors?.[0]?.message).toContain("not found");
  const bytes = craftWebmDuration(30);
  const padded = new Uint8Array(20_000);
  padded.set(bytes);
  writeFileSync(recordingFilePath(server.recordingsDir, storageKey), padded);
  const bad = await gql(
    server.yoga,
    `mutation($id: ID!, $key: String!, $sha: String!) { finalizeRecording(meetingId: $id, storageKey: $key, sha256: $sha) { verified } }`,
    { id: meetingId, key: storageKey, sha: "deadbeef" },
    mentor.jar,
  );
  expect(bad.errors?.[0]?.message).toBe("sha256 mismatch");
  const ok = await gql(
    server.yoga,
    `mutation($id: ID!, $key: String!, $sha: String!) { finalizeRecording(meetingId: $id, storageKey: $key, sha256: $sha) { verified recordingStatus } }`,
    { id: meetingId, key: storageKey, sha: sha256Hex(padded) },
    mentor.jar,
  );
  expect(ok.errors).toBeUndefined();
  expect((ok.data?.finalizeRecording as { verified: boolean }).verified).toBe(true);
});

test("sign-off is refused twice and reports suspend a mentor", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const { adminJar } = await import("./test-harness");
  const admin = await adminJar(server.yoga, server.db);
  const mentor = await signup(server.yoga, `sus-${crypto.randomUUID()}@t.dev`, "password1", "Grace", "MENTOR");
  await gql(server.yoga, `mutation { createMentorProfile(bio: "Teaching drive trains in detail.", headline: "Drive", topics: ["CAD"]) { userId } }`, {}, mentor.jar);
  await gql(server.yoga, `mutation($id: ID!) { approveMentor(userId: $id, status: ACTIVE) }`, { id: mentor.user.id }, admin);
  const mentee = await signup(server.yoga, `rep-${crypto.randomUUID()}@t.dev`, "password1", "Ada", "MENTEE");
  const meetingId = crypto.randomUUID();
  await server.db.insert(meetings).values({
    id: meetingId,
    connectionId: null,
    mentorId: mentor.user.id,
    menteeId: mentee.user.id,
    mode: "ONLINE",
    status: "ENDED",
    scheduledStart: new Date(Date.now() - 3600_000),
    scheduledEnd: new Date(),
    startedAt: new Date(Date.now() - 3600_000),
    endedAt: new Date(),
    meetingLink: "",
    locationName: "",
    locationAddress: "",
    locationNotes: "",
    checkinCode: null,
    mentorCheckedInAt: new Date(Date.now() - 3600_000),
    menteeCheckedInAt: new Date(Date.now() - 3600_000),
    mentorCheckedOutAt: new Date(),
    menteeCheckedOutAt: new Date(),
    mentorConsentAt: new Date(),
    menteeConsentAt: new Date(),
    seriesId: null,
    reminderDaySent: false,
    reminderHourSent: false,
  });
  const rated = await gql(
    server.yoga,
    `mutation($id: ID!) { rateMentor(meetingId: $id, vote: DOWN, reason: "Showed up late and unprepared") { id } }`,
    { id: meetingId },
    mentee.jar,
  );
  const ratingId = (rated.data?.rateMentor as { id: string }).id;
  await gql(server.yoga, `mutation($id: ID!) { reviewDownvote(id: $id, disposition: ACTIONED) { reviewStatus } }`, { id: ratingId }, admin);
  const hidden = await gql(server.yoga, `query($id: ID!) { mentor(id: $id) { status } }`, { id: mentor.user.id });
  expect(hidden.data?.mentor).toBeNull();
  const { volunteerHours } = await import("./db/schema");
  const hourId = crypto.randomUUID();
  await server.db.insert(volunteerHours).values({
    id: hourId,
    meetingId,
    mentorId: mentor.user.id,
    minutes: 60,
    status: "VERIFIED",
    signedOffBy: null,
    signedOffAt: null,
  });
  const once = await gql(server.yoga, `mutation($ids: [ID!]!) { signOffHours(ids: $ids) { signedCount } }`, { ids: [hourId] }, admin);
  expect((once.data?.signOffHours as { signedCount: number }).signedCount).toBe(1);
  const twice = await gql(server.yoga, `mutation($ids: [ID!]!) { signOffHours(ids: $ids) { signedCount } }`, { ids: [hourId] }, admin);
  expect(twice.errors?.[0]?.message).toContain("VERIFIED");
});
