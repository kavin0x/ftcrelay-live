import { describe, expect, test } from "bun:test";
import { draftProfile, safetyFlags, summarizeLocally } from "./domain/ai";
import { mentorAutoActive, shouldAutoPause, shouldSpotAudit } from "./domain/automation";
import { canShareField, offPlatformLeak } from "./domain/contact";
import { evidenceBand, evidenceScore } from "./domain/evidence";
import { nextPipelineStep, transcriptSignals } from "./domain/pipeline";
import { rotatingCode, rotatingCodeValid } from "./domain/qr";
import { rankScore, tierForHours, wilsonLowerBound } from "./domain/ranking";
import { openSlots } from "./domain/slots";

describe("ranking", () => {
  test("wilson lower bound prefers a larger sample", () => {
    expect(wilsonLowerBound(1, 0)).toBeLessThan(wilsonLowerBound(40, 10));
    expect(wilsonLowerBound(0, 0)).toBe(0);
  });

  test("tiers follow verified hours and a quality gate", () => {
    expect(tierForHours(4, true)).toBe("NEW");
    expect(tierForHours(5, true)).toBe("BRONZE");
    expect(tierForHours(20, true)).toBe("SILVER");
    expect(tierForHours(50, true)).toBe("GOLD");
    expect(tierForHours(100, true)).toBe("PLATINUM");
    expect(tierForHours(100, false)).toBe("BRONZE");
  });

  test("rank score hides a tiny sample inside a neutral helpfulness prior", () => {
    const fresh = rankScore({ up: 1, down: 0, completionRate: 1, responseHours: 2, repeatRate: 1, verifiedHours: 1, ratedSessions: 1 });
    const proven = rankScore({ up: 40, down: 2, completionRate: 1, responseHours: 2, repeatRate: 1, verifiedHours: 1, ratedSessions: 42 });
    expect(proven).toBeGreaterThan(fresh);
  });
});

describe("open slots", () => {
  test("returns weekday windows and skips a booked hour, including across a DST week", () => {
    const rules = [{ weekday: 1, startMinute: 15 * 60, endMinute: 18 * 60 }];
    const rangeStart = new Date("2026-03-09T00:00:00Z");
    const rangeEnd = new Date("2026-03-10T00:00:00Z");
    const slots = openSlots({
      rules,
      exceptions: [],
      busy: [{ start: new Date("2026-03-09T20:00:00Z"), end: new Date("2026-03-09T21:00:00Z") }],
      timeZone: "America/New_York",
      rangeStart,
      rangeEnd,
      durationMinutes: 60,
      minNoticeMs: 0,
      now: new Date("2026-03-01T00:00:00Z"),
      stepMinutes: 60,
    });
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.some((slot) => slot.toISOString() === "2026-03-09T20:00:00.000Z")).toBe(false);
    const dst = openSlots({
      rules: [{ weekday: 0, startMinute: 15 * 60, endMinute: 18 * 60 }],
      exceptions: [{ day: "2026-03-08", available: false, startMinute: null, endMinute: null }],
      busy: [],
      timeZone: "America/New_York",
      rangeStart: new Date("2026-03-08T00:00:00Z"),
      rangeEnd: new Date("2026-03-09T00:00:00Z"),
      durationMinutes: 30,
      minNoticeMs: 0,
      now: new Date("2026-03-01T00:00:00Z"),
    });
    expect(dst).toEqual([]);
  });
});

describe("evidence", () => {
  test("in-app attendance and a matching recording clears the auto-verify line", () => {
    const score = evidenceScore({
      platform: "LIVEKIT",
      attendanceOverlap: true,
      recordingMatches: true,
      twoSpeakers: true,
      menteeConfirmed: true,
      durationWithin10: false,
      transcriptOnTopic: false,
      notDuplicate: false,
      uploadDuringWindow: false,
      bothQrScans: false,
      geofence: false,
      photo: false,
      notesLong: false,
    });
    expect(score).toBe(100);
    expect(evidenceBand(score)).toBe("VERIFIED");
    expect(evidenceBand(60)).toBe("QUEUE");
    expect(evidenceBand(20)).toBe("REJECT");
  });

  test("a colluding pair with only a mismatched upload stays under the line", () => {
    const score = evidenceScore({
      platform: "EXTERNAL",
      attendanceOverlap: false,
      recordingMatches: false,
      twoSpeakers: false,
      menteeConfirmed: false,
      durationWithin10: false,
      transcriptOnTopic: false,
      notDuplicate: false,
      uploadDuringWindow: false,
      bothQrScans: false,
      geofence: false,
      photo: false,
      notesLong: false,
    });
    expect(evidenceBand(score)).toBe("REJECT");
  });
});

describe("contact and codes", () => {
  test("a minor cannot hand an adult a phone number", () => {
    expect(canShareField({ sharerIsMinor: true, recipientIsAdult: true, field: "phone" }).ok).toBe(false);
    expect(canShareField({ sharerIsMinor: true, recipientIsAdult: true, field: "discord" }).ok).toBe(true);
    expect(canShareField({ sharerIsMinor: false, recipientIsAdult: true, field: "email" }).ok).toBe(true);
  });

  test("chat text that carries a phone or email is treated as a leak", () => {
    expect(offPlatformLeak("text me at 415-555-1212")).toBe(true);
    expect(offPlatformLeak("see you in the pit")).toBe(false);
  });

  test("rotating codes expire outside the step window", () => {
    const secret = "session-secret";
    const now = Date.parse("2026-06-01T12:00:00Z");
    const code = rotatingCode(secret, now);
    expect(rotatingCodeValid(secret, code, now)).toBe(true);
    expect(rotatingCodeValid(secret, code, now + 120_000)).toBe(false);
  });
});

describe("automation, notes, and pipeline", () => {
  test("mentor auto-approval needs a verified adult-or-guardian profile", () => {
    const ready = { emailVerified: true, age: 19, guardianOk: false, bioLength: 90, topicCount: 2, availabilityCount: 1 };
    expect(mentorAutoActive(ready)).toBe(true);
    expect(mentorAutoActive({ ...ready, emailVerified: false })).toBe(false);
    expect(mentorAutoActive({ ...ready, age: 16, guardianOk: false })).toBe(false);
  });

  test("two recent downvotes pause requests; one does not", () => {
    expect(shouldAutoPause([{ down: true, safety: false }, { down: false, safety: false }])).toBe(false);
    expect(shouldAutoPause([{ down: true, safety: false }, { down: true, safety: false }])).toBe(true);
    expect(shouldAutoPause([{ down: false, safety: true }])).toBe(true);
  });

  test("spot audit is stable for an id", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(shouldSpotAudit(id)).toBe(shouldSpotAudit(id));
  });

  test("local summary pulls action lines and flags safety without calling a model", () => {
    const notes = summarizeLocally("We fixed the autonomous loop.\n- next: retune the slides");
    expect(notes.actions.length).toBe(1);
    expect(safetyFlags("move this chat to telegram")).toEqual(["off-platform"]);
    expect(draftProfile(["Java mentor", "Three years on 12345"]).headline).toBe("Java mentor");
  });

  test("pipeline walks in order and reads two speakers", () => {
    expect(nextPipelineStep(["finalize", "hash"])).toBe("probe");
    expect(nextPipelineStep([...["finalize", "hash", "probe", "transcribe", "signals", "summarize", "notify"]])).toBeNull();
    const signals = transcriptSignals([
      { speaker: "A", text: "hello team", startSec: 0 },
      { speaker: "B", text: "hello back", startSec: 2 },
    ]);
    expect(signals.twoSpeakers).toBe(true);
    expect(signals.speechShare).toBeGreaterThan(0);
  });
});
