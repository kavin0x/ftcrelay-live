import { describe, expect, test } from "bun:test";
import { createMemoryDatabase } from "./db";
import { meetings, notifications, users } from "./db/schema";
import { runReminders } from "./reminders";

describe("in-app reminders", () => {
  test("notifies both people a day ahead and does not repeat", async () => {
    const opened = await createMemoryDatabase();
    const now = new Date("2026-06-01T12:00:00Z");
    const mentor = crypto.randomUUID();
    const mentee = crypto.randomUUID();
    await opened.db.insert(users).values([
      { id: mentor, email: "mentor@remind.local", passwordHash: "x", name: "Mentor", role: "MENTOR", timezone: "UTC", isMinor: false, createdAt: now },
      { id: mentee, email: "mentee@remind.local", passwordHash: "x", name: "Mentee", role: "MENTEE", timezone: "UTC", isMinor: false, createdAt: now },
    ]);
    await opened.db.insert(meetings).values({
      id: crypto.randomUUID(),
      mentorId: mentor,
      menteeId: mentee,
      mode: "ONLINE",
      status: "SCHEDULED",
      scheduledStart: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      scheduledEnd: new Date(now.getTime() + 25 * 60 * 60 * 1000),
    });
    expect(await runReminders(opened.db, now)).toBe(2);
    const rows = await opened.db.select().from(notifications);
    expect(rows.map((row) => row.kind)).toEqual(["REMINDER_24H", "REMINDER_24H"]);
    expect(await runReminders(opened.db, now)).toBe(0);
    await opened.close();
  });
});
