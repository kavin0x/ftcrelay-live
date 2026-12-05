const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function assertUuid(value: string, label = "id"): void {
  if (!isUuid(value)) throw new Error(`Invalid ${label}`);
}

export const MAX_UPLOAD_BYTES = Number(
  process.env.MAX_UPLOAD_BYTES ?? 512 * 1024 * 1024,
);

export const MIN_BYTES_PER_RECORDING_SECOND = Number(
  process.env.MIN_BYTES_PER_RECORDING_SECOND ?? 400,
);

export const MAX_RECORDING_DURATION_SECONDS = 8 * 60 * 60;

export const LOGIN_RATE_LIMIT = Number(process.env.LOGIN_RATE_LIMIT ?? 20);
export const SIGNUP_RATE_LIMIT = Number(process.env.SIGNUP_RATE_LIMIT ?? 10);
export const UPLOAD_RATE_LIMIT = Number(process.env.UPLOAD_RATE_LIMIT ?? 30);

export const RATE_WINDOW_MS = Number(process.env.RATE_WINDOW_MS ?? 60_000);

export const GRAPHQL_MAX_DEPTH = Number(process.env.GRAPHQL_MAX_DEPTH ?? 12);

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

export const WEAK_ADMIN_PASSWORDS = new Set([
  "admin-change-me",
  "admin",
  "password",
  "changeme",
]);

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function assertProductionBootSafety(): void {
  if (!isProduction()) return;
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < 16) {
    throw new Error(
      "ADMIN_PASSWORD must be at least 16 characters in production",
    );
  }
  if (WEAK_ADMIN_PASSWORDS.has(password)) {
    throw new Error("ADMIN_PASSWORD is blocklisted in production");
  }
}