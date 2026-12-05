import {
  validateRecordingMedia,
  validateRecordingMediaBySize,
  type MediaCheck,
} from "./security/media";

export type ReviewDecision = "ACCEPT" | "REJECT" | "QUEUE";

export type ReviewResult = {
  decision: ReviewDecision;
  confidence: number;
  reasons: string[];
  minutes: number;
};

const SLACK_BEFORE_SEC = 60;
const SLACK_AFTER_SEC = 10 * 60;
const HARD_REJECT_DELTA_SEC = 15 * 60;

export type MeetingClock = {
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
};

function meetingLengthSec(meeting: MeetingClock): number | null {
  if (meeting.status !== "ENDED" || !meeting.startedAt || !meeting.endedAt) return null;
  const len = Math.floor((meeting.endedAt.getTime() - meeting.startedAt.getTime()) / 1000);
  return len > 0 ? len : null;
}

export function reviewRecording(
  meeting: MeetingClock,
  input: { durationSeconds: number | null; byteSize: number; fileBytes?: Uint8Array },
): ReviewResult {
  let media: MediaCheck = { ok: true };
  if (input.fileBytes) {
    media = validateRecordingMedia(input.fileBytes, input.durationSeconds ?? 0);
  } else {
    media = validateRecordingMediaBySize(input.byteSize, input.durationSeconds ?? 0);
  }
  if (!media.ok) {
    return { decision: "REJECT", confidence: 0.92, reasons: [media.reason], minutes: 0 };
  }

  const meetingLen = meetingLengthSec(meeting);
  if (meetingLen === null || meetingLen > 8 * 60 * 60) {
    return {
      decision: "REJECT",
      confidence: 0.95,
      reasons: ["Meeting is not ended with a valid length"],
      minutes: 0,
    };
  }

  if (input.durationSeconds == null) {
    return {
      decision: "QUEUE",
      confidence: 0.4,
      reasons: ["Could not read a duration from the recording file"],
      minutes: 0,
    };
  }

  const delta = Math.abs(input.durationSeconds - meetingLen);
  if (delta > HARD_REJECT_DELTA_SEC) {
    return {
      decision: "REJECT",
      confidence: 0.9,
      reasons: [`Recording differs from the checked-in meeting by ${delta}s`],
      minutes: 0,
    };
  }

  const minAllowed = meetingLen - SLACK_BEFORE_SEC;
  const maxAllowed = meetingLen + SLACK_AFTER_SEC;
  if (input.durationSeconds >= minAllowed && input.durationSeconds <= maxAllowed) {
    return {
      decision: "ACCEPT",
      confidence: 0.92,
      reasons: ["Recording duration matches the checked-in meeting"],
      minutes: Math.floor(meetingLen / 60),
    };
  }

  return {
    decision: "QUEUE",
    confidence: 0.6,
    reasons: ["Recording duration is outside the automatic slack window"],
    minutes: 0,
  };
}

export function decisionToRecordingStatus(
  decision: ReviewDecision,
): "VERIFIED" | "REJECTED" | "QUEUED" {
  if (decision === "ACCEPT") return "VERIFIED";
  if (decision === "REJECT") return "REJECTED";
  return "QUEUED";
}
