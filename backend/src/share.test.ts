import { afterEach, expect, test } from "bun:test";
import { createTestServer, gql } from "./test-harness";

let dispose: (() => Promise<void>) | undefined;
afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

const signupMutation = `mutation($email: String!, $password: String!, $name: String!, $role: Role!, $birthday: String!) {
  signup(email: $email, password: $password, name: $name, role: $role, birthday: $birthday) { user { id } }
}`;

test("accounts under 13 are refused and a reset request does not reveal missing emails", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const child = await gql(server.yoga, signupMutation, {
    email: `child-${crypto.randomUUID()}@t.dev`,
    password: "password1",
    name: "Young Kid",
    role: "MENTEE",
    birthday: "2016-06-01",
  });
  expect(child.errors?.[0]?.message).toContain("13");
  const reset = await gql(server.yoga, `mutation($email: String!) { requestPasswordReset(email: $email) }`, {
    email: `missing-${crypto.randomUUID()}@t.dev`,
  });
  expect(reset.errors).toBeUndefined();
  expect(reset.data?.requestPasswordReset).toBe(true);
});

test("a minor cannot share a phone number with an adult mentor", async () => {
  const server = await createTestServer();
  dispose = server.dispose;
  const menteeJar = new Map<string, string>();
  const mentorJar = new Map<string, string>();
  const menteeEmail = `teen-${crypto.randomUUID()}@t.dev`;
  const mentorEmail = `adult-${crypto.randomUUID()}@t.dev`;
  const mentee = await gql(server.yoga, signupMutation, {
    email: menteeEmail, password: "password1", name: "Teen Mentee", role: "MENTEE", birthday: "2012-01-01",
  }, menteeJar);
  const mentor = await gql(server.yoga, signupMutation, {
    email: mentorEmail, password: "password1", name: "Adult Mentor", role: "MENTOR", birthday: "1990-01-01",
  }, mentorJar);
  expect(mentee.errors).toBeUndefined();
  expect(mentor.errors).toBeUndefined();
  const mentorId = (mentor.data?.signup as { user: { id: string } }).user.id;
  const profile = await gql(
    server.yoga,
    `mutation { createMentorProfile(bio: "Teaching drive trains and Java for new teams.", headline: "Drive", topics: ["Java"]) { userId } }`,
    {},
    mentorJar,
  );
  expect(profile.errors).toBeUndefined();
  const { adminJar } = await import("./test-harness");
  const admin = await adminJar(server.yoga, server.db);
  await gql(server.yoga, `mutation($id: ID!) { approveMentor(userId: $id, status: ACTIVE) }`, { id: mentorId }, admin);
  await gql(
    server.yoga,
    `mutation { setAvailability(weekdays: [0,1,2,3,4,5,6], startMinutes: [0,0,0,0,0,0,0], endMinutes: [1440,1440,1440,1440,1440,1440,1440]) { id } }`,
    {},
    mentorJar,
  );
  const intro = await gql(
    server.yoga,
    `mutation($id: ID!) { requestConnection(mentorId: $id, intro: "We need help with Java.") { id } }`,
    { id: mentorId },
    menteeJar,
  );
  expect(intro.errors).toBeUndefined();
  const connectionId = (intro.data?.requestConnection as { id: string }).id;
  await gql(server.yoga, `mutation($id: ID!) { respondConnection(id: $id, accept: true) { status } }`, { id: connectionId }, mentorJar);
  const phone = await gql(
    server.yoga,
    `mutation($id: ID!) { shareContact(connectionId: $id, field: "phone", value: "415-555-1212") }`,
    { id: connectionId },
    menteeJar,
  );
  expect(phone.errors?.[0]?.message).toContain("phone");
  const discord = await gql(
    server.yoga,
    `mutation($id: ID!) { shareContact(connectionId: $id, field: "discord", value: "team-pit") }`,
    { id: connectionId },
    menteeJar,
  );
  expect(discord.errors).toBeUndefined();
});
