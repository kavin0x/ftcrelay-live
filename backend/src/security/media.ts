import {
  MAX_RECORDING_DURATION_SECONDS,
  MIN_BYTES_PER_RECORDING_SECOND,
} from "./config";

export type MediaCheck =
  | { ok: true }
  | { ok: false; reason: string };

/** Server-side integrity beyond client-reported duration. */
export function validateRecordingMedia(
  bytes: Uint8Array,
  claimedDurationSeconds: number,
): MediaCheck {
  if (claimedDurationSeconds < 0 || claimedDurationSeconds > MAX_RECORDING_DURATION_SECONDS) {
    return { ok: false, reason: "Invalid claimed duration" };
  }
  if (bytes.byteLength === 0) {
    return { ok: false, reason: "Empty recording" };
  }
  const minBytes = claimedDurationSeconds * MIN_BYTES_PER_RECORDING_SECOND;
  if (bytes.byteLength < minBytes) {
    return {
      ok: false,
      reason: "Recording file too small for claimed duration",
    };
  }
  return { ok: true };
}

export function validateRecordingMediaBySize(
  byteSize: number,
  claimedDurationSeconds: number,
): MediaCheck {
  if (
    claimedDurationSeconds < 0 ||
    claimedDurationSeconds > MAX_RECORDING_DURATION_SECONDS
  ) {
    return { ok: false, reason: "Invalid claimed duration" };
  }
  if (byteSize === 0) {
    return { ok: false, reason: "Empty recording" };
  }
  const minBytes = claimedDurationSeconds * MIN_BYTES_PER_RECORDING_SECOND;
  if (byteSize < minBytes) {
    return {
      ok: false,
      reason: "Recording file too small for claimed duration",
    };
  }
  return { ok: true };
}