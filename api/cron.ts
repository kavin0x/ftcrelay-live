import { initAppData } from "../backend/src/db";
import { runReminders } from "../backend/src/reminders";

export const config = { runtime: "nodejs" };

export default async function handler(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("FORBIDDEN", { status: 403 });
  }
  const { db } = await initAppData();
  const sent = await runReminders(db);
  console.log(JSON.stringify({ level: "info", msg: "reminders", sent, time: new Date().toISOString() }));
  return Response.json({ ok: true, sent });
}
