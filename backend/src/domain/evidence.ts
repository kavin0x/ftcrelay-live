export type SessionPlatform = "LIVEKIT" | "EXTERNAL" | "IN_PERSON";

export type EvidenceInput = {
  platform: SessionPlatform;
  attendanceOverlap: boolean;
  recordingMatches: boolean;
  twoSpeakers: boolean;
  menteeConfirmed: boolean;
  durationWithin10: boolean;
  transcriptOnTopic: boolean;
  notDuplicate: boolean;
  uploadDuringWindow: boolean;
  bothQrScans: boolean;
  geofence: boolean;
  photo: boolean;
  notesLong: boolean;
};

export type EvidenceBand = "VERIFIED" | "QUEUE" | "REJECT";

/** Points match the session-proof rubric. The caller still applies admin overrides. */
export function evidenceScore(input: EvidenceInput): number {
  let score = 0;
  if (input.platform === "LIVEKIT") {
    if (input.attendanceOverlap) score += 50;
    if (input.recordingMatches) score += 25;
    if (input.twoSpeakers) score += 15;
    if (input.menteeConfirmed) score += 10;
  } else if (input.platform === "IN_PERSON") {
    if (input.bothQrScans) score += 40;
    if (input.geofence) score += 20;
    if (input.photo) score += 15;
    if (input.menteeConfirmed) score += 15;
    if (input.notesLong) score += 10;
  } else {
    if (input.durationWithin10) score += 35;
    if (input.transcriptOnTopic && input.twoSpeakers) score += 25;
    if (input.menteeConfirmed) score += 20;
    if (input.notDuplicate) score += 10;
    if (input.uploadDuringWindow) score += 10;
  }
  return Math.max(0, Math.min(100, score));
}

export function evidenceBand(score: number): EvidenceBand {
  if (score >= 85) return "VERIFIED";
  if (score >= 50) return "QUEUE";
  return "REJECT";
}
