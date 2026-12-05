import { readFile, writeFile } from "node:fs/promises";
import { issueSignedToken, presignUrl } from "@vercel/blob";
import { newRecordingStorageKey, recordingFilePath } from "../security/paths";
import { MAX_UPLOAD_BYTES } from "../security/config";
import { sha256Hex } from "../crypto";

export type UploadIntent = {
  storageKey: string;
  uploadUrl: string | null;
  expiresAt: string | null;
};

const UPLOAD_TTL_MS = 60 * 60 * 1000;

function blobToken(): string | undefined {
  return process.env.BLOB_READ_WRITE_TOKEN?.trim() || undefined;
}

export async function createRecordingUploadIntent(
  meetingId: string,
): Promise<UploadIntent> {
  const storageKey = newRecordingStorageKey(meetingId);
  const token = blobToken();
  if (!token) {
    return { storageKey, uploadUrl: null, expiresAt: null };
  }
  const validUntil = Date.now() + UPLOAD_TTL_MS;
  const signedToken = await issueSignedToken({
    pathname: storageKey,
    operations: ["put"],
    token,
    maximumSizeInBytes: MAX_UPLOAD_BYTES,
    validUntil,
  });
  const { presignedUrl } = await presignUrl(signedToken, {
    operation: "put",
    pathname: storageKey,
    access: "private",
    maximumSizeInBytes: MAX_UPLOAD_BYTES,
    validUntil,
    allowOverwrite: true,
  });
  return {
    storageKey,
    uploadUrl: presignedUrl,
    expiresAt: new Date(validUntil).toISOString(),
  };
}

export async function recordingByteSize(
  recordingsDir: string,
  storageKey: string,
): Promise<number> {
  const token = blobToken();
  if (token) {
    try {
      const { head } = await import("@vercel/blob");
      const meta = await head(storageKey, { token });
      return meta.size;
    } catch {
      // fall through to local file when testing without blob object
    }
  }
  const path = recordingFilePath(recordingsDir, storageKey);
  if (typeof Bun !== "undefined") {
    const file = Bun.file(path);
    if (!(await file.exists())) {
      throw new Error("Recording file not found");
    }
    return file.size;
  }
  const bytes = await readFile(path);
  return bytes.byteLength;
}

export async function readRecordingBytes(
  recordingsDir: string,
  storageKey: string,
  maxBytes = MAX_UPLOAD_BYTES,
): Promise<Uint8Array> {
  const token = blobToken();
  if (token) {
    const { get } = await import("@vercel/blob");
    const result = await get(storageKey, { token, access: "private" });
    if (!result || result.statusCode !== 200) throw new Error("Recording file not found");
    const bytes = new Uint8Array(await new Response(result.stream).arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new Error("Recording file too large");
    }
    return bytes;
  }
  const path = recordingFilePath(recordingsDir, storageKey);
  let bytes: Uint8Array;
  if (typeof Bun !== "undefined") {
    const file = Bun.file(path);
    if (!(await file.exists())) {
      throw new Error("Recording file not found");
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    bytes = new Uint8Array(await readFile(path));
  }
  if (bytes.byteLength > maxBytes) {
    throw new Error("Recording file too large");
  }
  return bytes;
}

export async function writeRecordingBytes(
  recordingsDir: string,
  storageKey: string,
  bytes: Uint8Array,
): Promise<void> {
  const path = recordingFilePath(recordingsDir, storageKey);
  if (typeof Bun !== "undefined") {
    await Bun.write(path, bytes);
    return;
  }
  await writeFile(path, bytes);
}

export async function sha256ForRecording(
  recordingsDir: string,
  storageKey: string,
): Promise<string> {
  const bytes = await readRecordingBytes(recordingsDir, storageKey);
  return sha256Hex(bytes);
}

export async function adminRecordingResponse(
  recordingsDir: string,
  storageKey: string,
): Promise<Response | null> {
  const token = blobToken();
  if (token) {
    const { get } = await import("@vercel/blob");
    const result = await get(storageKey, { token, access: "private" });
    if (!result || result.statusCode !== 200) return null;
    return new Response(result.stream, {
      headers: { "Content-Type": result.headers.get("content-type") ?? "application/octet-stream" },
    });
  }
  const path = recordingFilePath(recordingsDir, storageKey);
  if (typeof Bun !== "undefined") {
    const file = Bun.file(path);
    if (!(await file.exists())) return null;
    return new Response(file);
  }
  const bytes = await readFile(path);
  return new Response(bytes);
}