import { mkdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import { assertUuid } from "./config";

export function ensureRecordingsRoot(recordingsDir: string): string {
  const root = resolve(recordingsDir);
  mkdirSync(root, { recursive: true });
  return root;
}

export function assertSafeStorageKey(storageKey: string): void {
  const base = basename(storageKey);
  if (!storageKey || base !== storageKey || storageKey.includes("..") || storageKey.includes("/") || storageKey.includes("\\")) {
    throw new Error("Invalid storage key");
  }
}

/** Resolve a storage file name (basename only) inside recordingsDir. */
export function recordingFilePath(recordingsDir: string, storageKey: string): string {
  const root = ensureRecordingsRoot(recordingsDir);
  assertSafeStorageKey(storageKey);
  const full = resolve(root, storageKey);
  if (!full.startsWith(`${root}/`) && full !== root) {
    throw new Error("Invalid storage path");
  }
  return full;
}

export function newRecordingStorageKey(meetingId: string): string {
  assertUuid(meetingId, "meetingId");
  return `${meetingId}-${crypto.randomUUID()}.webm`;
}

export function newFileStorageKey(ownerId: string): string {
  assertUuid(ownerId, "ownerId");
  return `${ownerId}-${crypto.randomUUID()}.bin`;
}

export function assertRecordingStorageKeyForMeeting(storageKey: string, meetingId: string): void {
  assertUuid(meetingId, "meetingId");
  assertSafeStorageKey(storageKey);
  if (!storageKey.startsWith(`${meetingId}-`)) {
    throw new Error("Storage key does not match meeting");
  }
}
