import { and, eq, gte, lt, lte } from "drizzle-orm";
import type { Database } from "./db";
import { connections, meetings, notifications } from "./db/schema";

async function notify(db: Database, userId: string, kind: string, body: string, href: string) {
  await db.insert(notifications).values({
    id: crypto.randomUUID(),
    userId,
    kind,
    body,
    href,
    createdAt: new Date(),
  });
}

/** Daily Vercel Cron entry. Hobby plans only allow one run per day. Writes in-app reminders. */
export async function runReminders(db: Database, now = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + 26 * 60 * 60 * 1000);
  const rows = await db
    .select()
    .from(meetings)
    .where(
      and(
        eq(meetings.status, "SCHEDULED"),
        gte(meetings.scheduledStart, now),
        lte(meetings.scheduledStart, soon),
      ),
    );
  let sent = 0;
  for (const meeting of rows) {
    const delta = meeting.scheduledStart.getTime() - now.getTime();
    const href = `/meetings/${meeting.id}`;
    const dayWindow = delta <= 25 * 60 * 60 * 1000 && delta >= 23 * 60 * 60 * 1000;
    const hourWindow = delta <= 70 * 60 * 1000 && delta >= 50 * 60 * 1000;
    if (dayWindow && !meeting.reminderDaySent) {
      const body = "A mentoring session is about a day away.";
      await notify(db, meeting.mentorId, "REMINDER_24H", body, href);
      await notify(db, meeting.menteeId, "REMINDER_24H", body, href);
      await db.update(meetings).set({ reminderDaySent: true }).where(eq(meetings.id, meeting.id));
      sent += 2;
    }
    if (hourWindow && !meeting.reminderHourSent) {
      const body = "A mentoring session starts within the hour.";
      await notify(db, meeting.mentorId, "REMINDER_1H", body, href);
      await notify(db, meeting.menteeId, "REMINDER_1H", body, href);
      await db.update(meetings).set({ reminderHourSent: true }).where(eq(meetings.id, meeting.id));
      sent += 2;
    }
  }
  const cutoff = new Date(now.getTime() - 72 * 60 * 60 * 1000);
  const stale = await db.select().from(connections).where(and(eq(connections.status, "REQUESTED"), lt(connections.createdAt, cutoff)));
  for (const row of stale) {
    await db.update(connections).set({
      status: "DECLINED",
      declineReason: "Request expired after 72 hours",
      updatedAt: now,
      waitlisted: false,
    }).where(eq(connections.id, row.id));
    await notify(db, row.menteeId, "CONNECTION", "Your mentor request expired. Try another mentor.", "/mentors");
  }
  return sent;
}
