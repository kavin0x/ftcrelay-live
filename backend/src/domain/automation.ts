export function mentorAutoActive(input: {
  emailVerified: boolean;
  age: number;
  guardianOk: boolean;
  bioLength: number;
  topicCount: number;
  availabilityCount: number;
}): boolean {
  if (!input.emailVerified) return false;
  if (input.age < 16) return false;
  if (input.age < 18 && !input.guardianOk) return false;
  if (input.bioLength < 80) return false;
  if (input.topicCount < 2) return false;
  if (input.availabilityCount < 1) return false;
  return true;
}

/** Two safety reports, or two downvotes, in the last five sessions pauses new requests. */
export function shouldAutoPause(recent: { down: boolean; safety: boolean }[]): boolean {
  const last = recent.slice(-5);
  const downs = last.filter((row) => row.down).length;
  const safety = last.filter((row) => row.safety).length;
  return safety >= 1 || downs >= 2;
}

/** Deterministic 5% sample so tests do not flake and the same session is always audited. */
export function shouldSpotAudit(id: string, rate = 0.05): boolean {
  let hash = 0;
  for (const char of id) hash = (Math.imul(hash, 33) + char.charCodeAt(0)) >>> 0;
  return hash % 1000 < Math.round(rate * 1000);
}
