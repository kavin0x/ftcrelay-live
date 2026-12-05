import { createHmac } from "node:crypto";

/** Six-digit code that rotates every step. Valid for the current step and one step either side. */
export function rotatingCode(secret: string, nowMs: number, stepSec = 30): string {
  const counter = Math.floor(nowMs / 1000 / stepSec);
  const mac = createHmac("sha256", secret).update(String(counter)).digest();
  const n = mac.readUInt32BE(0) % 1_000_000;
  return String(n).padStart(6, "0");
}

export function rotatingCodeValid(secret: string, code: string, nowMs: number, stepSec = 30): boolean {
  const trimmed = code.trim();
  return [-1, 0, 1].some((offset) => rotatingCode(secret, nowMs + offset * stepSec * 1000, stepSec) === trimmed);
}
