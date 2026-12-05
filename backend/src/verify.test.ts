import { describe, expect, test } from "bun:test";
import { reviewRecording } from "./verify";

const meeting = {
  status: "ENDED",
  startedAt: new Date("2025-01-01T12:00:00Z"),
  endedAt: new Date("2025-01-01T13:00:00Z"),
};

describe("reviewRecording", () => {
  test("accepts when the file duration matches the checked-in meeting", () => {
    const result = reviewRecording(meeting, {
      durationSeconds: 3580,
      byteSize: 3600 * 400,
    });
    expect(result.decision).toBe("ACCEPT");
    expect(result.minutes).toBe(60);
  });

  test("rejects a file that is too small for its duration", () => {
    const result = reviewRecording(meeting, { durationSeconds: 3600, byteSize: 10 });
    expect(result.decision).toBe("REJECT");
  });

  test("queues a file whose duration cannot be read", () => {
    const result = reviewRecording(meeting, { durationSeconds: null, byteSize: 3600 * 400 });
    expect(result.decision).toBe("QUEUE");
  });

  test("rejects a duration far from the meeting", () => {
    const result = reviewRecording(meeting, { durationSeconds: 60, byteSize: 3600 * 400 });
    expect(result.decision).toBe("REJECT");
  });
});
