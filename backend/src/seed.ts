/**
 * Opt-in demo mentors for local clicking. Refuses production.
 *   SEED_DEMO=1 bun run --cwd backend src/seed.ts
 */
import { eq } from "drizzle-orm";
import { hashPassword } from "./auth";
import { initAppData } from "./db";
import { mentorProfiles, users } from "./db/schema";

const PEOPLE = [
  { email: "seed-mentor-java@ftcrelay.local", name: "Priya Shah", topics: ["Java", "Autonomous"], city: "Austin" },
  { email: "seed-mentor-cad@ftcrelay.local", name: "Evan Brooks", topics: ["Onshape", "Drive train"], city: "Columbus" },
  { email: "seed-mentor-outreach@ftcrelay.local", name: "Lina Ortega", topics: ["Outreach", "Judging"], city: "San Jose" },
];

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed production");
  if (process.env.SEED_DEMO !== "1") throw new Error("Set SEED_DEMO=1");
  const { db } = await initAppData();
  const passwordHash = await hashPassword("SeedMentor1");
  for (const person of PEOPLE) {
    const [existing] = await db.select().from(users).where(eq(users.email, person.email));
    if (existing) continue;
    const id = crypto.randomUUID();
    await db.insert(users).values({
      id,
      email: person.email,
      passwordHash,
      name: person.name,
      role: "MENTOR",
      birthday: "2002-04-04",
      timezone: "America/Chicago",
      isMinor: false,
      createdAt: new Date(),
    });
    await db.insert(mentorProfiles).values({
      userId: id,
      headline: `${person.topics[0]} for FTC teams`,
      bio: `${person.name} helps teams with ${person.topics.join(" and ")}. Sessions stay on the calendar and hours are verified from the recording.`,
      topics: JSON.stringify(person.topics),
      languages: JSON.stringify(["English"]),
      yearsExperience: 3,
      teamInfo: "",
      city: person.city,
      formats: "BOTH",
      accepting: true,
      capacity: 3,
      meetingLink: "",
      timezone: "America/Chicago",
      status: "ACTIVE",
    });
  }
  console.log("seeded");
}

if (import.meta.main) {
  await main();
}
