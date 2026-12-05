import { z } from "zod";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./security/config";

export const emailSchema = z.email().max(200);
export const passwordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH);
export const nameSchema = z.string().trim().min(2).max(80);
export const birthdaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const timezoneSchema = z.string().trim().min(1).max(80);

export function parseEmail(value: string): string {
  return emailSchema.parse(value.trim().toLowerCase());
}

export function ageYears(birthday: string, now = new Date()): number {
  const born = new Date(`${birthday}T00:00:00Z`);
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const month = now.getUTCMonth() - born.getUTCMonth();
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age;
}

export function isMinorBirthday(birthday: string, now = new Date()): boolean {
  const born = new Date(`${birthday}T00:00:00Z`);
  if (Number.isNaN(born.getTime()) || born.getTime() > now.getTime()) {
    throw new Error("Birthday is not valid");
  }
  const adult = new Date(born);
  adult.setUTCFullYear(adult.getUTCFullYear() + 18);
  return now.getTime() < adult.getTime();
}

export const ALLOWED_FILE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/zip",
  "video/webm",
  "video/mp4",
]);

export function assertFileType(contentType: string) {
  if (!ALLOWED_FILE_TYPES.has(contentType)) {
    throw new Error("File type is not allowed");
  }
}
