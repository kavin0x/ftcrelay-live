/** Wilson score interval lower bound. A 1/1 record does not outrank a 40/50 record. */
export function wilsonLowerBound(up: number, down: number, z = 1.96): number {
  const n = up + down;
  if (n <= 0) return 0;
  const phat = up / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = phat + z2 / (2 * n);
  const margin = z * Math.sqrt((phat * (1 - phat) + z2 / (4 * n)) / n);
  return (centre - margin) / denom;
}

export type MentorTier = "NEW" | "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";

export function tierForHours(hours: number, qualityOpen: boolean): MentorTier {
  if (!qualityOpen) return hours >= 5 ? "BRONZE" : "NEW";
  if (hours >= 100) return "PLATINUM";
  if (hours >= 50) return "GOLD";
  if (hours >= 20) return "SILVER";
  if (hours >= 5) return "BRONZE";
  return "NEW";
}

export function rankScore(input: {
  up: number;
  down: number;
  completionRate: number;
  responseHours: number;
  repeatRate: number;
  verifiedHours: number;
  ratedSessions: number;
}): number {
  const helpful = input.ratedSessions < 5 ? 0.5 : wilsonLowerBound(input.up, input.down);
  const response = 1 / (1 + Math.max(0, input.responseHours) / 24);
  const volume = Math.log10(1 + Math.max(0, input.verifiedHours));
  return (
    helpful * 40 +
    clamp01(input.completionRate) * 20 +
    response * 15 +
    clamp01(input.repeatRate) * 15 +
    volume * 10
  );
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export const TOPICS = [
  "Java",
  "Onshape",
  "Drive train",
  "Autonomous",
  "Outreach",
  "Scouting",
  "Strategy",
  "Judging",
  "Electronics",
  "Control systems",
] as const;
