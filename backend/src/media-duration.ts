/** Best-effort WebM Info/Duration (ID 0x4489). Value is milliseconds at the default timecode scale. */
export function webmDurationSeconds(bytes: Uint8Array): number | null {
  const limit = Math.min(bytes.length - 11, 2_000_000);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] !== 0x44 || bytes[i + 1] !== 0x89) continue;
    const marker = bytes[i + 2];
    if (marker === undefined || (marker & 0x80) === 0) continue;
    const size = marker & 0x7f;
    if (size !== 4 && size !== 8) continue;
    if (i + 3 + size > bytes.length) continue;
    const view = new DataView(bytes.buffer, bytes.byteOffset + i + 3, size);
    const value = size === 8 ? view.getFloat64(0, false) : view.getFloat32(0, false);
    if (!Number.isFinite(value) || value <= 0 || value > 24 * 60 * 60 * 1000) continue;
    return value / 1000;
  }
  return null;
}

export function craftWebmDuration(seconds: number): Uint8Array {
  const ms = seconds * 1000;
  const bytes = new Uint8Array(16);
  bytes[0] = 0x44;
  bytes[1] = 0x89;
  bytes[2] = 0x88;
  new DataView(bytes.buffer).setFloat64(3, ms, false);
  return bytes;
}
