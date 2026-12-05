import { describe, expect, test } from "bun:test";
import { craftWebmDuration, webmDurationSeconds } from "./media-duration";

describe("webm duration", () => {
  test("reads a crafted duration element", () => {
    const seconds = webmDurationSeconds(craftWebmDuration(90));
    expect(seconds).not.toBeNull();
    expect(Math.round(seconds!)).toBe(90);
  });

  test("returns null when the element is absent", () => {
    expect(webmDurationSeconds(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});
