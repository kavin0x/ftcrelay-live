import SchemaBuilder from "@pothos/core";
import { GraphQLError } from "graphql";
import { and, desc, eq, gt, ilike, inArray, isNull, lt, or, sql } from "drizzle-orm";
import {
  assertCsrf,
  clearSessionCookies,
  createSession,
  hashPassword,
  readCookie,
  requireRole,
  requireUser,
  revokeAllUserSessions,
  hashToken,
  revokeSessionToken,
  SESSION_COOKIE,
  verifyPassword,
} from "./auth";
import type { GraphQLContext } from "./context";
import { sha256Hex } from "./crypto";
import {
  actionItems,
  aiOutputs,
  attendanceEvents,
  auditLog,
  availabilityExceptions,
  availabilityRules,
  certificates,
  connections,
  contactCards,
  contactShares,
  meetings,
  menteeProfiles,
  mentorProfiles,
  messages,
  notes,
  notificationPrefs,
  notifications,
  ratings,
  recordings,
  reports,
  resetCodes,
  savedMentors,
  storedFiles,
  users,
  volunteerHours,
} from "./db/schema";
import { webmDurationSeconds } from "./media-duration";
import { runReminders } from "./reminders";
import {
  assertRecordingStorageKeyForMeeting,
  newFileStorageKey,
} from "./security/paths";
import {
  LOGIN_RATE_LIMIT,
  MAX_PASSWORD_LENGTH,
  MAX_UPLOAD_BYTES,
  MIN_PASSWORD_LENGTH,
  SIGNUP_RATE_LIMIT,
  UPLOAD_RATE_LIMIT,
} from "./security/config";
import { clientKey, consumeRateLimit } from "./security/rate-limit";
import {
  createRecordingUploadIntent,
  readRecordingBytes,
} from "./storage/recordings";
import {
  assertFileType,
  birthdaySchema,
  ageYears,
  isMinorBirthday,
  nameSchema,
  parseEmail,
  timezoneSchema,
} from "./validation";
import { decisionToRecordingStatus, reviewRecording } from "./verify";
import { canShareField, offPlatformLeak } from "./domain/contact";
import { evidenceScore } from "./domain/evidence";
import { shouldAutoPause, shouldSpotAudit } from "./domain/automation";
import { rotatingCode, rotatingCodeValid } from "./domain/qr";
import { openSlots } from "./domain/slots";
import { safetyFlags, summarizeSession } from "./domain/ai";

const FILE_LIMIT = 25 * 1024 * 1024;
const HOUR_GOAL = Number(process.env.HOUR_GOAL ?? 50);
const MIN_SESSION_MINUTES = Number(process.env.MIN_SESSION_MINUTES ?? 15);
const BLOCKING = ["REQUESTED", "SCHEDULED", "LIVE"] as const;

const builder = new SchemaBuilder<{
  Context: GraphQLContext;
  Scalars: { DateTime: { Input: Date; Output: Date } };
}>({});

builder.scalarType("DateTime", {
  serialize: (d) => d.toISOString(),
  parseValue: (v) => new Date(v as string),
});

function parseTopics(raw: string): string[] {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === "string").slice(0, 12);
  } catch {
    return [];
  }
}

function like(value: string): string {
  return `%${value.replace(/[\\%_]/g, "").slice(0, 80)}%`;
}

async function notify(ctx: GraphQLContext, userId: string, kind: string, body: string, href: string) {
  await ctx.db.insert(notifications).values({
    id: crypto.randomUUID(),
    userId,
    kind,
    body,
    href,
    createdAt: new Date(),
  });
}

async function audit(ctx: GraphQLContext, action: string, targetType: string, targetId: string, detail = "") {
  const actor = requireUser(ctx.user);
  await ctx.db.insert(auditLog).values({
    id: crypto.randomUUID(),
    actorId: actor.id,
    action,
    targetType,
    targetId,
    detail,
    createdAt: new Date(),
  });
}

function zoned(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday ?? "");
  return {
    weekday,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    day: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

async function activeMentor(ctx: GraphQLContext, mentorId: string) {
  const [profile] = await ctx.db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, mentorId));
  if (!profile || profile.status !== "ACTIVE") throw new Error("Mentor is not available");
  return profile;
}

async function participantMeeting(ctx: GraphQLContext, meetingId: string) {
  const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) throw new Error("Meeting not found");
  const user = requireUser(ctx.user);
  if (user.id !== meeting.mentorId && user.id !== meeting.menteeId && user.role !== "ADMIN") {
    throw new Error("FORBIDDEN");
  }
  return meeting;
}

function sixDigit(): string {
  return String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
}

function overlapMinutes(meeting: typeof meetings.$inferSelect): number {
  if (!meeting.mentorCheckedInAt || !meeting.menteeCheckedInAt || !meeting.mentorCheckedOutAt || !meeting.menteeCheckedOutAt) {
    return 0;
  }
  const start = Math.max(meeting.mentorCheckedInAt.getTime(), meeting.menteeCheckedInAt.getTime());
  const end = Math.min(meeting.mentorCheckedOutAt.getTime(), meeting.menteeCheckedOutAt.getTime());
  const raw = Math.max(0, Math.floor((end - start) / 60_000));
  const cap = Math.floor((meeting.scheduledEnd.getTime() - meeting.scheduledStart.getTime()) / 60_000) + 10;
  return Math.min(raw, cap);
}

async function slotIsOpen(ctx: GraphQLContext, mentorId: string, start: Date, end: Date, ignoreId?: string) {
  const profile = await activeMentor(ctx, mentorId);
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  if (minutes < 15 || minutes > 240) throw new Error("Sessions must be between 15 and 240 minutes");
  if (start.getTime() < Date.now() + 30 * 60_000) throw new Error("Book at least 30 minutes ahead");
  const rules = await ctx.db.select().from(availabilityRules).where(eq(availabilityRules.mentorId, mentorId));
  const exceptions = await ctx.db.select().from(availabilityExceptions).where(eq(availabilityExceptions.mentorId, mentorId));
  const open = zoned(start, profile.timezone);
  const close = zoned(new Date(end.getTime() - 60_000), profile.timezone);
  if (open.day !== close.day || open.weekday < 0) throw new Error("Session must fit in one day of the mentor's timezone");
  const dayOff = exceptions.find((row) => row.day === open.day);
  if (dayOff && !dayOff.available) throw new Error("Mentor is unavailable that day");
  const windows = dayOff?.available && dayOff.startMinute != null && dayOff.endMinute != null
    ? [{ startMinute: dayOff.startMinute, endMinute: dayOff.endMinute }]
    : rules.filter((rule) => rule.weekday === open.weekday);
  const fits = windows.some((rule) => open.minute >= rule.startMinute && close.minute < rule.endMinute);
  if (!fits) throw new Error("That time is outside the mentor's availability");
  const existing = await ctx.db.select().from(meetings).where(and(
    eq(meetings.mentorId, mentorId),
    inArray(meetings.status, [...BLOCKING]),
    lt(meetings.scheduledStart, end),
    gt(meetings.scheduledEnd, start),
  ));
  if (existing.some((row) => row.id !== ignoreId)) throw new Error("That time is already booked");
  return profile;
}

const RoleEnum = builder.enumType("Role", { values: ["MENTEE", "MENTOR", "ADMIN"] as const });
const MentorStatusEnum = builder.enumType("MentorStatus", { values: ["PENDING", "ACTIVE", "SUSPENDED"] as const });
const MeetingStatusEnum = builder.enumType("MeetingStatus", { values: ["REQUESTED", "SCHEDULED", "LIVE", "ENDED", "CANCELLED", "DECLINED"] as const });
const ModeEnum = builder.enumType("MeetingMode", { values: ["ONLINE", "IN_PERSON"] as const });
const VoteEnum = builder.enumType("Vote", { values: ["UP", "DOWN"] as const });
const ReviewStatusEnum = builder.enumType("ReviewStatus", { values: ["PENDING", "DISMISSED", "ACTIONED"] as const });
const RecordingStatusEnum = builder.enumType("RecordingStatus", { values: ["UPLOADED", "VERIFIED", "REJECTED", "QUEUED", "IN_REVIEW"] as const });
const HourStatusEnum = builder.enumType("VolunteerHourStatus", { values: ["PENDING", "VERIFIED", "SIGNED_OFF"] as const });
const ConnectionStatusEnum = builder.enumType("ConnectionStatus", { values: ["REQUESTED", "ACTIVE", "DECLINED", "ENDED", "BLOCKED"] as const });
const FilePurposeEnum = builder.enumType("FilePurpose", { values: ["SHARED", "EVIDENCE"] as const });
const DispositionEnum = builder.enumType("DownvoteDisposition", { values: ["DISMISSED", "ACTIONED", "WARNED"] as const });

const UserType = builder.objectRef<typeof users.$inferSelect>("User");
UserType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    email: t.string({
      resolve: (u, _a, ctx) => (ctx.user?.id === u.id || ctx.user?.role === "ADMIN" ? u.email : ""),
    }),
    name: t.exposeString("name"),
    role: t.field({ type: RoleEnum, resolve: (u) => u.role }),
    timezone: t.exposeString("timezone"),
    isMinor: t.exposeBoolean("isMinor"),
    guardianConsented: t.boolean({ resolve: (u) => Boolean(u.guardianConsentedAt) }),
    deactivated: t.boolean({ resolve: (u) => Boolean(u.deactivatedAt) }),
    createdAt: t.field({ type: "DateTime", resolve: (u) => u.createdAt }),
  }),
});

async function ratingCounts(ctx: GraphQLContext, mentorIds: string[]) {
  const map = new Map<string, { up: number; down: number }>();
  if (mentorIds.length === 0) return map;
  const rows = await ctx.db
    .select({ mentorId: meetings.mentorId, vote: ratings.vote })
    .from(ratings)
    .innerJoin(meetings, eq(ratings.meetingId, meetings.id))
    .where(inArray(meetings.mentorId, mentorIds));
  for (const row of rows) {
    const cur = map.get(row.mentorId) ?? { up: 0, down: 0 };
    if (row.vote === "UP") cur.up += 1;
    else cur.down += 1;
    map.set(row.mentorId, cur);
  }
  return map;
}

async function hourTotals(ctx: GraphQLContext, mentorIds: string[]) {
  const map = new Map<string, number>();
  if (mentorIds.length === 0) return map;
  const rows = await ctx.db
    .select({ mentorId: volunteerHours.mentorId, minutes: volunteerHours.minutes })
    .from(volunteerHours)
    .where(and(inArray(volunteerHours.mentorId, mentorIds), inArray(volunteerHours.status, ["VERIFIED", "SIGNED_OFF"])));
  for (const row of rows) map.set(row.mentorId, (map.get(row.mentorId) ?? 0) + row.minutes);
  return map;
}

const MentorProfileType = builder.objectRef<typeof mentorProfiles.$inferSelect>("MentorProfile");
MentorProfileType.implement({
  fields: (t) => ({
    userId: t.exposeID("userId"),
    headline: t.exposeString("headline"),
    bio: t.exposeString("bio"),
    topics: t.field({ type: ["String"], resolve: (p) => parseTopics(p.topics) }),
    languages: t.field({ type: ["String"], resolve: (p) => parseTopics(p.languages) }),
    yearsExperience: t.exposeInt("yearsExperience"),
    teamInfo: t.exposeString("teamInfo"),
    city: t.exposeString("city"),
    formats: t.exposeString("formats"),
    accepting: t.exposeBoolean("accepting"),
    capacity: t.exposeInt("capacity"),
    meetingLink: t.exposeString("meetingLink"),
    timezone: t.exposeString("timezone"),
    status: t.field({ type: MentorStatusEnum, resolve: (p) => p.status }),
    verifiedHours: t.float({
      resolve: async (p, _a, ctx) => ((await hourTotals(ctx, [p.userId])).get(p.userId) ?? 0) / 60,
    }),
    thumbsUp: t.int({ resolve: async (p, _a, ctx) => (await ratingCounts(ctx, [p.userId])).get(p.userId)?.up ?? 0 }),
    thumbsDown: t.int({ resolve: async (p, _a, ctx) => (await ratingCounts(ctx, [p.userId])).get(p.userId)?.down ?? 0 }),
    user: t.field({
      type: UserType,
      resolve: async (p, _a, ctx) => {
        const [user] = await ctx.db.select().from(users).where(eq(users.id, p.userId));
        if (!user) throw new Error("User not found");
        return user;
      },
    }),
  }),
});

const MenteeProfileType = builder.objectRef<typeof menteeProfiles.$inferSelect>("MenteeProfile");
MenteeProfileType.implement({
  fields: (t) => ({
    userId: t.exposeID("userId"),
    teamNumber: t.exposeString("teamNumber"),
    experience: t.exposeString("experience"),
    goals: t.exposeString("goals"),
    topics: t.field({ type: ["String"], resolve: (p) => parseTopics(p.topics) }),
    city: t.exposeString("city"),
    timezone: t.exposeString("timezone"),
  }),
});

const ConnectionType = builder.objectRef<typeof connections.$inferSelect>("Connection");
ConnectionType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    mentorId: t.exposeID("mentorId"),
    menteeId: t.exposeID("menteeId"),
    status: t.field({ type: ConnectionStatusEnum, resolve: (c) => c.status }),
    intro: t.exposeString("intro"),
    declineReason: t.exposeString("declineReason", { nullable: true }),
    createdAt: t.field({ type: "DateTime", resolve: (c) => c.createdAt }),
    waitlisted: t.exposeBoolean("waitlisted"),
    partnerName: t.string({
      resolve: async (c, _a, ctx) => {
        const viewerId = ctx.user?.id;
        const otherId = viewerId === c.mentorId ? c.menteeId : c.mentorId;
        const [person] = await ctx.db.select().from(users).where(eq(users.id, otherId));
        return person?.name ?? "Member";
      },
    }),
  }),
});

const MessageType = builder.objectRef<typeof messages.$inferSelect>("Message");
MessageType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    connectionId: t.exposeID("connectionId"),
    authorId: t.exposeID("authorId"),
    body: t.exposeString("body"),
    createdAt: t.field({ type: "DateTime", resolve: (m) => m.createdAt }),
  }),
});

const MeetingType = builder.objectRef<typeof meetings.$inferSelect>("Meeting");
MeetingType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    mentorId: t.exposeID("mentorId"),
    menteeId: t.exposeID("menteeId"),
    connectionId: t.exposeID("connectionId", { nullable: true }),
    mode: t.field({ type: ModeEnum, resolve: (m) => m.mode }),
    status: t.field({ type: MeetingStatusEnum, resolve: (m) => m.status }),
    scheduledStart: t.field({ type: "DateTime", resolve: (m) => m.scheduledStart }),
    scheduledEnd: t.field({ type: "DateTime", resolve: (m) => m.scheduledEnd }),
    startedAt: t.field({ type: "DateTime", nullable: true, resolve: (m) => m.startedAt }),
    endedAt: t.field({ type: "DateTime", nullable: true, resolve: (m) => m.endedAt }),
    meetingLink: t.string({
      resolve: (m, _a, ctx) => (ctx.user && (ctx.user.id === m.mentorId || ctx.user.id === m.menteeId || ctx.user.role === "ADMIN") ? m.meetingLink : ""),
    }),
    locationName: t.exposeString("locationName"),
    locationAddress: t.string({
      resolve: (m, _a, ctx) => (ctx.user && (ctx.user.id === m.mentorId || ctx.user.id === m.menteeId || ctx.user.role === "ADMIN") ? m.locationAddress : ""),
    }),
    locationNotes: t.exposeString("locationNotes"),
    checkinCode: t.string({
      nullable: true,
      resolve: (m, _a, ctx) => (ctx.user?.id === m.mentorId || ctx.user?.role === "ADMIN" ? m.checkinCode : null),
    }),
    mentorCheckedIn: t.boolean({ resolve: (m) => Boolean(m.mentorCheckedInAt) }),
    menteeCheckedIn: t.boolean({ resolve: (m) => Boolean(m.menteeCheckedInAt) }),
    mentorCheckedOut: t.boolean({ resolve: (m) => Boolean(m.mentorCheckedOutAt) }),
    menteeCheckedOut: t.boolean({ resolve: (m) => Boolean(m.menteeCheckedOutAt) }),
    mentorConsented: t.boolean({ resolve: (m) => Boolean(m.mentorConsentAt) }),
    menteeConsented: t.boolean({ resolve: (m) => Boolean(m.menteeConsentAt) }),
    seriesId: t.exposeString("seriesId", { nullable: true }),
    partnerName: t.string({
      resolve: async (m, _a, ctx) => {
        const viewer = requireUser(ctx.user);
        const otherId = viewer.id === m.mentorId ? m.menteeId : m.mentorId;
        const [person] = await ctx.db.select().from(users).where(eq(users.id, otherId));
        return person?.name ?? "Unknown";
      },
    }),
  }),
});

const NoteType = builder.objectRef<typeof notes.$inferSelect>("Note");
NoteType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    meetingId: t.exposeID("meetingId"),
    authorId: t.exposeID("authorId"),
    body: t.exposeString("body"),
    createdAt: t.field({ type: "DateTime", resolve: (n) => n.createdAt }),
  }),
});

const RatingType = builder.objectRef<typeof ratings.$inferSelect>("Rating");
RatingType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    meetingId: t.exposeID("meetingId"),
    vote: t.field({ type: VoteEnum, resolve: (r) => r.vote }),
    reason: t.string({
      nullable: true,
      resolve: (r, _a, ctx) => (ctx.user?.role === "ADMIN" ? r.reason : null),
    }),
    reviewStatus: t.field({ type: ReviewStatusEnum, resolve: (r) => r.reviewStatus }),
    mentorId: t.string({
      resolve: async (r, _a, ctx) => {
        const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, r.meetingId));
        return meeting?.mentorId ?? "";
      },
    }),
    mentorName: t.string({
      resolve: async (r, _a, ctx) => {
        const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, r.meetingId));
        if (!meeting) return "";
        const [user] = await ctx.db.select().from(users).where(eq(users.id, meeting.mentorId));
        return user?.name ?? "";
      },
    }),
  }),
});

const HourType = builder.objectRef<typeof volunteerHours.$inferSelect>("VolunteerHour");
HourType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    meetingId: t.exposeID("meetingId"),
    mentorId: t.exposeID("mentorId"),
    minutes: t.exposeInt("minutes"),
    status: t.field({ type: HourStatusEnum, resolve: (h) => h.status }),
  }),
});

const NotificationType = builder.objectRef<typeof notifications.$inferSelect>("Notification");
NotificationType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    kind: t.exposeString("kind"),
    body: t.exposeString("body"),
    href: t.exposeString("href"),
    read: t.boolean({ resolve: (n) => Boolean(n.readAt) }),
    createdAt: t.field({ type: "DateTime", resolve: (n) => n.createdAt }),
  }),
});

const FileType = builder.objectRef<typeof storedFiles.$inferSelect>("StoredFile");
FileType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    filename: t.exposeString("filename"),
    contentType: t.exposeString("contentType"),
    byteSize: t.exposeInt("byteSize"),
    purpose: t.field({ type: FilePurposeEnum, resolve: (f) => f.purpose }),
    status: t.exposeString("status"),
    storageKey: t.exposeString("storageKey"),
    createdAt: t.field({ type: "DateTime", resolve: (f) => f.createdAt }),
  }),
});

const AuthPayload = builder.objectRef<{ user: typeof users.$inferSelect }>("AuthPayload");
AuthPayload.implement({ fields: (t) => ({ user: t.field({ type: UserType, resolve: (p) => p.user }) }) });

const UploadIntent = builder.objectRef<{ storageKey: string; uploadUrl: string | null }>("UploadIntent");
UploadIntent.implement({
  fields: (t) => ({
    storageKey: t.exposeString("storageKey"),
    uploadUrl: t.exposeString("uploadUrl", { nullable: true }),
  }),
});

const UploadResult = builder.objectRef<{ recordingStatus: string; verified: boolean }>("UploadResult");
UploadResult.implement({
  fields: (t) => ({
    recordingStatus: t.exposeString("recordingStatus"),
    verified: t.exposeBoolean("verified"),
  }),
});

const ReviewItem = builder.objectRef<typeof recordings.$inferSelect & { meetingScheduledStart: Date; mode: string }>("ReviewQueueItem");
ReviewItem.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    meetingId: t.exposeID("meetingId"),
    durationSeconds: t.int({ nullable: true, resolve: (r) => r.durationSeconds }),
    reviewConfidence: t.int({ nullable: true, resolve: (r) => r.reviewConfidence }),
    reviewReasons: t.field({
      type: ["String"],
      resolve: (r) => {
        try {
          const parsed = JSON.parse(r.reviewReasons ?? "[]") as unknown;
          return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
        } catch {
          return [];
        }
      },
    }),
    status: t.field({ type: RecordingStatusEnum, resolve: (r) => r.status }),
    claimedBy: t.exposeID("claimedBy", { nullable: true }),
    meetingScheduledStart: t.field({ type: "DateTime", resolve: (r) => r.meetingScheduledStart }),
    mode: t.exposeString("mode"),
    storageKey: t.exposeString("storageKey"),
  }),
});

const RuleType = builder.objectRef<typeof availabilityRules.$inferSelect>("AvailabilityRule");
RuleType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    weekday: t.exposeInt("weekday"),
    startMinute: t.exposeInt("startMinute"),
    endMinute: t.exposeInt("endMinute"),
  }),
});

const SiteSettings = builder.objectRef<{ hourGoal: number; minSessionMinutes: number }>("SiteSettings");
SiteSettings.implement({
  fields: (t) => ({
    hourGoal: t.exposeFloat("hourGoal"),
    minSessionMinutes: t.exposeInt("minSessionMinutes"),
  }),
});

const SignOffResult = builder.objectRef<{ signedCount: number }>("SignOffResult");
SignOffResult.implement({ fields: (t) => ({ signedCount: t.exposeInt("signedCount") }) });
const ResetIssued = builder.objectRef<{ code: string }>("ResetIssued");
ResetIssued.implement({ fields: (t) => ({ code: t.exposeString("code") }) });

const OpenSlotType = builder.objectRef<{ start: Date; end: Date }>("OpenSlot");
OpenSlotType.implement({
  fields: (t) => ({
    start: t.field({ type: "DateTime", resolve: (s) => s.start }),
    end: t.field({ type: "DateTime", resolve: (s) => s.end }),
  }),
});

const CertificatePublic = builder.objectRef<{ code: string; minutes: number; periodFrom: Date; periodTo: Date }>("CertificatePublic");
CertificatePublic.implement({
  fields: (t) => ({
    code: t.exposeString("code"),
    minutes: t.exposeInt("minutes"),
    periodFrom: t.field({ type: "DateTime", resolve: (row) => row.periodFrom }),
    periodTo: t.field({ type: "DateTime", resolve: (row) => row.periodTo }),
  }),
});

const ContactShareType = builder.objectRef<typeof contactShares.$inferSelect>("ContactShare");
ContactShareType.implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    field: t.exposeString("field"),
    value: t.exposeString("value"),
    fromUserId: t.exposeID("fromUserId"),
  }),
});

const ExceptionCounts = builder.objectRef<{ reports: number; queued: number; pendingMentors: number }>("ExceptionCounts");
ExceptionCounts.implement({
  fields: (t) => ({
    reports: t.exposeInt("reports"),
    queued: t.exposeInt("queued"),
    pendingMentors: t.exposeInt("pendingMentors"),
  }),
});

builder.queryType({
  fields: (t) => ({
    siteSettings: t.field({
      type: SiteSettings,
      resolve: () => ({ hourGoal: HOUR_GOAL, minSessionMinutes: MIN_SESSION_MINUTES }),
    }),
    me: t.field({ type: UserType, nullable: true, resolve: (_r, _a, ctx) => ctx.user }),
    myMentorProfile: t.field({
      type: MentorProfileType,
      nullable: true,
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        const [row] = await ctx.db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, user.id));
        return row ?? null;
      },
    }),
    myMenteeProfile: t.field({
      type: MenteeProfileType,
      nullable: true,
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        const [row] = await ctx.db.select().from(menteeProfiles).where(eq(menteeProfiles.userId, user.id));
        return row ?? null;
      },
    }),
    mentor: t.field({
      type: MentorProfileType,
      nullable: true,
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_r, { id }, ctx) => {
        const [row] = await ctx.db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, id));
        if (!row) return null;
        if (row.status !== "ACTIVE" && ctx.user?.id !== row.userId && ctx.user?.role !== "ADMIN") return null;
        return row;
      },
    }),
    mentors: t.field({
      type: [MentorProfileType],
      args: {
        search: t.arg.string({ required: false }),
        topic: t.arg.string({ required: false }),
        format: t.arg.string({ required: false }),
        limit: t.arg.int({ required: false }),
        offset: t.arg.int({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const limit = Math.min(Math.max(args.limit ?? 24, 1), 48);
        const offset = Math.max(args.offset ?? 0, 0);
        const filters = [eq(mentorProfiles.status, "ACTIVE"), eq(mentorProfiles.accepting, true)];
        if (args.topic) filters.push(ilike(mentorProfiles.topics, like(args.topic)));
        if (args.format === "ONLINE" || args.format === "IN_PERSON") {
          filters.push(or(eq(mentorProfiles.formats, args.format), eq(mentorProfiles.formats, "BOTH"))!);
        }
        if (args.search) {
          const needle = like(args.search);
          filters.push(or(ilike(mentorProfiles.bio, needle), ilike(mentorProfiles.headline, needle), ilike(mentorProfiles.topics, needle), ilike(mentorProfiles.city, needle))!);
        }
        return ctx.db.select().from(mentorProfiles).where(and(...filters)).orderBy(mentorProfiles.userId).limit(limit).offset(offset);
      },
    }),
    availability: t.field({
      type: [RuleType],
      args: { mentorId: t.arg.id({ required: true }) },
      resolve: (_r, { mentorId }, ctx) => ctx.db.select().from(availabilityRules).where(eq(availabilityRules.mentorId, mentorId)),
    }),
    myConnections: t.field({
      type: [ConnectionType],
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        return ctx.db.select().from(connections).where(or(eq(connections.mentorId, user.id), eq(connections.menteeId, user.id))).orderBy(desc(connections.updatedAt));
      },
    }),
    messages: t.field({
      type: [MessageType],
      args: { connectionId: t.arg.id({ required: true }) },
      resolve: async (_r, { connectionId }, ctx) => {
        const user = requireUser(ctx.user);
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, connectionId));
        if (!row || (row.mentorId !== user.id && row.menteeId !== user.id && user.role !== "ADMIN")) throw new Error("FORBIDDEN");
        if (user.role !== "ADMIN" && row.status === "BLOCKED") throw new Error("FORBIDDEN");
        return ctx.db.select().from(messages).where(eq(messages.connectionId, connectionId)).orderBy(messages.createdAt);
      },
    }),
    connectionFiles: t.field({
      type: [FileType],
      args: { connectionId: t.arg.id({ required: true }) },
      resolve: async (_r, { connectionId }, ctx) => {
        const user = requireUser(ctx.user);
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, connectionId));
        if (!row || (row.mentorId !== user.id && row.menteeId !== user.id && user.role !== "ADMIN")) throw new Error("FORBIDDEN");
        return ctx.db.select().from(storedFiles).where(and(eq(storedFiles.connectionId, connectionId), eq(storedFiles.purpose, "SHARED"), eq(storedFiles.status, "READY")));
      },
    }),
    myMeetings: t.field({
      type: [MeetingType],
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        return ctx.db.select().from(meetings).where(or(eq(meetings.mentorId, user.id), eq(meetings.menteeId, user.id))).orderBy(desc(meetings.scheduledStart));
      },
    }),
    meeting: t.field({
      type: MeetingType,
      nullable: true,
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_r, { id }, ctx) => participantMeeting(ctx, id),
    }),
    meetingCalendar: t.field({
      type: "String",
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_r, { id }, ctx) => {
        const meeting = await participantMeeting(ctx, id);
        const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
        return `BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//FTCRelay//EN\nBEGIN:VEVENT\nUID:${meeting.id}@ftcrelay\nDTSTAMP:${stamp(new Date())}\nDTSTART:${stamp(meeting.scheduledStart)}\nDTEND:${stamp(meeting.scheduledEnd)}\nSUMMARY:FTCRelay mentoring\nEND:VEVENT\nEND:VCALENDAR\n`;
      },
    }),
    notes: t.field({
      type: [NoteType],
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        await participantMeeting(ctx, meetingId);
        return ctx.db.select().from(notes).where(eq(notes.meetingId, meetingId)).orderBy(notes.createdAt);
      },
    }),
    meetingEvidence: t.field({
      type: [FileType],
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        await participantMeeting(ctx, meetingId);
        return ctx.db.select().from(storedFiles).where(and(eq(storedFiles.meetingId, meetingId), eq(storedFiles.purpose, "EVIDENCE"), eq(storedFiles.status, "READY")));
      },
    }),
    myRatings: t.field({
      type: [RatingType],
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        const mine = await ctx.db.select({ id: meetings.id }).from(meetings).where(or(eq(meetings.mentorId, user.id), eq(meetings.menteeId, user.id)));
        if (mine.length === 0) return [];
        return ctx.db.select().from(ratings).where(inArray(ratings.meetingId, mine.map((row) => row.id)));
      },
    }),
    notifications: t.field({
      type: [NotificationType],
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        return ctx.db.select().from(notifications).where(eq(notifications.userId, user.id)).orderBy(desc(notifications.createdAt)).limit(50);
      },
    }),
    savedMentorIds: t.field({
      type: ["ID"],
      resolve: async (_r, _a, ctx) => {
        const user = requireRole(requireUser(ctx.user), "MENTEE");
        const rows = await ctx.db.select().from(savedMentors).where(eq(savedMentors.menteeId, user.id));
        return rows.map((row) => row.mentorId);
      },
    }),
    myVolunteerHours: t.field({
      type: [HourType],
      resolve: async (_r, _a, ctx) => {
        const user = requireRole(requireUser(ctx.user), "MENTOR");
        return ctx.db.select().from(volunteerHours).where(eq(volunteerHours.mentorId, user.id));
      },
    }),
    pendingDownvotes: t.field({
      type: [RatingType],
      resolve: async (_r, _a, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        return ctx.db.select().from(ratings).where(and(eq(ratings.vote, "DOWN"), eq(ratings.reviewStatus, "PENDING")));
      },
    }),
    verifiedHours: t.field({
      type: [HourType],
      resolve: async (_r, _a, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        return ctx.db.select().from(volunteerHours).where(eq(volunteerHours.status, "VERIFIED"));
      },
    }),
    pendingInPerson: t.field({
      type: [MeetingType],
      resolve: async (_r, _a, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const rows = await ctx.db
          .select({ meeting: meetings })
          .from(meetings)
          .innerJoin(volunteerHours, eq(volunteerHours.meetingId, meetings.id))
          .where(and(eq(meetings.mode, "IN_PERSON"), eq(meetings.status, "ENDED"), eq(volunteerHours.status, "PENDING")));
        return rows.map((row) => row.meeting);
      },
    }),
    reviewQueue: t.field({
      type: [ReviewItem],
      resolve: async (_r, _a, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const rows = await ctx.db
          .select({ recording: recordings, meeting: meetings })
          .from(recordings)
          .innerJoin(meetings, eq(meetings.id, recordings.meetingId))
          .where(inArray(recordings.status, ["QUEUED", "IN_REVIEW"]));
        return rows.map((row) => ({ ...row.recording, meetingScheduledStart: row.meeting.scheduledStart, mode: row.meeting.mode }));
      },
    }),
    users: t.field({
      type: [UserType],
      args: { search: t.arg.string({ required: false }), limit: t.arg.int({ required: false }), offset: t.arg.int({ required: false }) },
      resolve: async (_r, args, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const limit = Math.min(Math.max(args.limit ?? 30, 1), 100);
        const offset = Math.max(args.offset ?? 0, 0);
        if (!args.search) return ctx.db.select().from(users).limit(limit).offset(offset);
        return ctx.db.select().from(users).where(or(ilike(users.email, like(args.search)), ilike(users.name, like(args.search)))).limit(limit).offset(offset);
      },
    }),
    auditLog: t.field({
      type: ["String"],
      resolve: async (_r, _a, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const rows = await ctx.db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(40);
        return rows.map((row) => `${row.createdAt.toISOString()} ${row.action} ${row.targetType}:${row.targetId} ${row.detail}`);
      },
    }),
    openSlots: t.field({
      type: [OpenSlotType],
      args: {
        mentorId: t.arg.id({ required: true }),
        from: t.arg({ type: "DateTime", required: true }),
        to: t.arg({ type: "DateTime", required: true }),
        durationMinutes: t.arg.int({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const profile = await activeMentor(ctx, args.mentorId);
        const duration = Math.min(Math.max(args.durationMinutes ?? 60, 15), 240);
        const rules = await ctx.db.select().from(availabilityRules).where(eq(availabilityRules.mentorId, args.mentorId));
        const exceptions = await ctx.db.select().from(availabilityExceptions).where(eq(availabilityExceptions.mentorId, args.mentorId));
        const busy = await ctx.db.select().from(meetings).where(and(eq(meetings.mentorId, args.mentorId), inArray(meetings.status, [...BLOCKING])));
        const starts = openSlots({
          rules,
          exceptions,
          busy: busy.map((row) => ({ start: row.scheduledStart, end: row.scheduledEnd })),
          timeZone: profile.timezone || "UTC",
          rangeStart: args.from,
          rangeEnd: args.to,
          durationMinutes: duration,
          minNoticeMs: 30 * 60_000,
          now: new Date(),
        });
        return starts.slice(0, 48).map((start) => ({ start, end: new Date(start.getTime() + duration * 60_000) }));
      },
    }),
    verifyCertificate: t.field({
      type: CertificatePublic,
      nullable: true,
      args: { code: t.arg.string({ required: true }) },
      resolve: async (_r, { code }, ctx) => {
        const [row] = await ctx.db.select().from(certificates).where(eq(certificates.code, code.trim()));
        if (!row) return null;
        return { code: row.code, minutes: row.minutes, periodFrom: row.periodFrom, periodTo: row.periodTo };
      },
    }),
    connectionShares: t.field({
      type: [ContactShareType],
      args: { connectionId: t.arg.id({ required: true }) },
      resolve: async (_r, { connectionId }, ctx) => {
        const user = requireUser(ctx.user);
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, connectionId));
        if (!row || (row.mentorId !== user.id && row.menteeId !== user.id && user.role !== "ADMIN")) throw new Error("FORBIDDEN");
        return ctx.db.select().from(contactShares).where(and(eq(contactShares.connectionId, connectionId), isNull(contactShares.revokedAt)));
      },
    }),
    rotatingCheckin: t.field({
      type: "String",
      nullable: true,
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        const meeting = await participantMeeting(ctx, meetingId);
        if (requireUser(ctx.user).id !== meeting.mentorId || !meeting.rotatingSecret) return null;
        return rotatingCode(meeting.rotatingSecret, Date.now());
      },
    }),
    exceptionCounts: t.field({
      type: ExceptionCounts,
      resolve: async (_r, _a, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const openReports = await ctx.db.select().from(reports).where(eq(reports.status, "OPEN"));
        const queued = await ctx.db.select().from(recordings).where(inArray(recordings.status, ["QUEUED", "IN_REVIEW"]));
        const pendingMentors = await ctx.db.select().from(mentorProfiles).where(eq(mentorProfiles.status, "PENDING"));
        return { reports: openReports.length, queued: queued.length, pendingMentors: pendingMentors.length };
      },
    }),
  }),
});

builder.mutationType({
  fields: (t) => ({
    signup: t.field({
      type: AuthPayload,
      args: {
        email: t.arg.string({ required: true }),
        password: t.arg.string({ required: true }),
        name: t.arg.string({ required: true }),
        role: t.arg({ type: RoleEnum, required: true }),
        birthday: t.arg.string({ required: true }),
        timezone: t.arg.string({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        await consumeRateLimit(ctx.db, clientKey(ctx.request, "signup"), SIGNUP_RATE_LIMIT);
        if (args.role === "ADMIN") throw new Error("Cannot sign up as admin");
        if (args.password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
        if (args.password.length > MAX_PASSWORD_LENGTH) throw new Error(`Password must be at most ${MAX_PASSWORD_LENGTH} characters`);
        const email = parseEmail(args.email);
        const name = nameSchema.parse(args.name);
        const birthday = birthdaySchema.parse(args.birthday);
        if (ageYears(birthday) < 13) throw new Error("You must be at least 13");
        const timezone = timezoneSchema.parse(args.timezone || "UTC");
        const minor = isMinorBirthday(birthday);
        const passwordHash = await hashPassword(args.password);
        const [existing] = await ctx.db.select().from(users).where(eq(users.email, email));
        if (existing) throw new Error("Registration failed");
        const user = {
          id: crypto.randomUUID(),
          email,
          passwordHash,
          name,
          role: args.role,
          birthday,
          timezone,
          isMinor: minor,
          guardianName: null,
          guardianConsentedAt: null,
          deactivatedAt: null,
          createdAt: new Date(),
        };
        await ctx.db.insert(users).values(user);
        await createSession(ctx.db, user.id);
        ctx.user = user;
        return { user };
      },
    }),
    login: t.field({
      type: AuthPayload,
      args: { email: t.arg.string({ required: true }), password: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        await consumeRateLimit(ctx.db, clientKey(ctx.request, "login"), LOGIN_RATE_LIMIT);
        const email = args.email.trim().toLowerCase();
        const [user] = await ctx.db.select().from(users).where(eq(users.email, email));
        if (!user) {
          throw new GraphQLError("Account not found", { extensions: { code: "ACCOUNT_NOT_FOUND" } });
        }
        if (user.deactivatedAt) throw new Error("Invalid credentials");
        if (!(await verifyPassword(args.password, user.passwordHash))) throw new Error("Invalid credentials");
        await createSession(ctx.db, user.id);
        ctx.user = user;
        return { user };
      },
    }),
    logout: t.boolean({
      resolve: async (_r, _a, ctx) => {
        requireUser(ctx.user);
        await revokeSessionToken(ctx.db, readCookie(ctx.request.headers.get("cookie"), SESSION_COOKIE));
        clearSessionCookies();
        return true;
      },
    }),
    logoutAll: t.boolean({
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        await revokeAllUserSessions(ctx.db, user.id);
        clearSessionCookies();
        return true;
      },
    }),
    changePassword: t.boolean({
      args: { current: t.arg.string({ required: true }), next: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        if (args.next.length < MIN_PASSWORD_LENGTH || args.next.length > MAX_PASSWORD_LENGTH) {
          throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
        }
        if (!(await verifyPassword(args.current, user.passwordHash))) throw new Error("Invalid credentials");
        await ctx.db.update(users).set({ passwordHash: await hashPassword(args.next) }).where(eq(users.id, user.id));
        await revokeAllUserSessions(ctx.db, user.id);
        await createSession(ctx.db, user.id);
        return true;
      },
    }),
    resetPassword: t.boolean({
      args: { email: t.arg.string({ required: true }), code: t.arg.string({ required: true }), next: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        await consumeRateLimit(ctx.db, clientKey(ctx.request, "login"), LOGIN_RATE_LIMIT);
        if (args.next.length < MIN_PASSWORD_LENGTH || args.next.length > MAX_PASSWORD_LENGTH) {
          throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
        }
        const email = parseEmail(args.email);
        const [user] = await ctx.db.select().from(users).where(eq(users.email, email));
        if (!user) throw new Error("Invalid reset code");
        const rows = await ctx.db.select().from(resetCodes).where(eq(resetCodes.userId, user.id));
        const codeHash = hashToken(args.code.trim());
        const match = rows.find((row) => row.codeHash === codeHash && !row.usedAt && row.expiresAt.getTime() > Date.now());
        if (!match) throw new Error("Invalid reset code");
        await ctx.db.update(resetCodes).set({ usedAt: new Date() }).where(eq(resetCodes.id, match.id));
        await ctx.db.update(users).set({ passwordHash: await hashPassword(args.next) }).where(eq(users.id, user.id));
        await revokeAllUserSessions(ctx.db, user.id);
        return true;
      },
    }),
    issuePasswordReset: t.field({
      type: ResetIssued,
      args: { userId: t.arg.id({ required: true }) },
      resolve: async (_r, { userId }, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const [user] = await ctx.db.select().from(users).where(eq(users.id, userId));
        if (!user) throw new Error("User not found");
        const code = sixDigit() + sixDigit();
        await ctx.db.insert(resetCodes).values({
          id: crypto.randomUUID(),
          userId,
          codeHash: hashToken(code),
          expiresAt: new Date(Date.now() + 30 * 60_000),
        });
        await audit(ctx, "ISSUE_RESET", "user", userId);
        return { code };
      },
    }),
    updateAccount: t.field({
      type: UserType,
      args: { name: t.arg.string({ required: false }), timezone: t.arg.string({ required: false }) },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        const name = args.name ? nameSchema.parse(args.name) : user.name;
        const timezone = args.timezone ? timezoneSchema.parse(args.timezone) : user.timezone;
        await ctx.db.update(users).set({ name, timezone }).where(eq(users.id, user.id));
        return { ...user, name, timezone };
      },
    }),
    recordGuardianConsent: t.boolean({
      args: { guardianName: t.arg.string({ required: true }) },
      resolve: async (_r, { guardianName }, ctx) => {
        const user = requireUser(ctx.user);
        if (!user.isMinor) return true;
        if (guardianName.trim().length < 2) throw new Error("Enter the guardian's name");
        await ctx.db.update(users).set({ guardianName: guardianName.trim().slice(0, 80), guardianConsentedAt: new Date() }).where(eq(users.id, user.id));
        return true;
      },
    }),
    deleteAccount: t.boolean({
      resolve: async (_r, _a, ctx) => {
        const user = requireUser(ctx.user);
        if (user.role === "ADMIN") throw new Error("Admin accounts are removed by another admin");
        await ctx.db.update(users).set({
          email: `deleted-${user.id}@ftcrelay.invalid`,
          name: "Deleted user",
          passwordHash: await hashPassword(crypto.randomUUID()),
          deactivatedAt: new Date(),
        }).where(eq(users.id, user.id));
        await revokeAllUserSessions(ctx.db, user.id);
        clearSessionCookies();
        return true;
      },
    }),
    createMentorProfile: t.field({
      type: MentorProfileType,
      args: {
        bio: t.arg.string({ required: true }),
        headline: t.arg.string({ required: true }),
        topics: t.arg.stringList({ required: true }),
        languages: t.arg.stringList({ required: false }),
        yearsExperience: t.arg.int({ required: false }),
        teamInfo: t.arg.string({ required: false }),
        city: t.arg.string({ required: false }),
        formats: t.arg.string({ required: false }),
        meetingLink: t.arg.string({ required: false }),
        capacity: t.arg.int({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const user = requireRole(requireUser(ctx.user), "MENTOR");
        const [existing] = await ctx.db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, user.id));
        if (existing) throw new Error("Profile already exists");
        if (args.bio.trim().length < 20) throw new Error("Bio must be at least 20 characters");
        const row = {
          userId: user.id,
          headline: args.headline.trim().slice(0, 120),
          bio: args.bio.trim().slice(0, 2000),
          topics: JSON.stringify(args.topics.slice(0, 12)),
          languages: JSON.stringify((args.languages ?? ["English"]).slice(0, 8)),
          yearsExperience: Math.min(Math.max(args.yearsExperience ?? 0, 0), 60),
          teamInfo: (args.teamInfo ?? "").slice(0, 200),
          city: (args.city ?? "").slice(0, 80),
          formats: args.formats === "ONLINE" || args.formats === "IN_PERSON" ? args.formats : "BOTH",
          accepting: true,
          capacity: Math.min(Math.max(args.capacity ?? 3, 1), 20),
          meetingLink: (args.meetingLink ?? "").slice(0, 300),
          timezone: user.timezone,
          status: "PENDING" as const,
        };
        await ctx.db.insert(mentorProfiles).values(row);
        return row;
      },
    }),
    updateMentorProfile: t.field({
      type: MentorProfileType,
      args: {
        bio: t.arg.string({ required: false }),
        headline: t.arg.string({ required: false }),
        topics: t.arg.stringList({ required: false }),
        city: t.arg.string({ required: false }),
        formats: t.arg.string({ required: false }),
        meetingLink: t.arg.string({ required: false }),
        accepting: t.arg.boolean({ required: false }),
        capacity: t.arg.int({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const user = requireRole(requireUser(ctx.user), "MENTOR");
        const [existing] = await ctx.db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, user.id));
        if (!existing) throw new Error("Profile not found");
        const next = {
          ...existing,
          bio: args.bio?.trim().slice(0, 2000) ?? existing.bio,
          headline: args.headline?.trim().slice(0, 120) ?? existing.headline,
          topics: args.topics ? JSON.stringify(args.topics.slice(0, 12)) : existing.topics,
          city: args.city?.slice(0, 80) ?? existing.city,
          formats: args.formats === "ONLINE" || args.formats === "IN_PERSON" || args.formats === "BOTH" ? args.formats : existing.formats,
          meetingLink: args.meetingLink?.slice(0, 300) ?? existing.meetingLink,
          accepting: args.accepting ?? existing.accepting,
          capacity: args.capacity ? Math.min(Math.max(args.capacity, 1), 20) : existing.capacity,
        };
        await ctx.db.update(mentorProfiles).set(next).where(eq(mentorProfiles.userId, user.id));
        return next;
      },
    }),
    updateMenteeProfile: t.field({
      type: MenteeProfileType,
      args: {
        teamNumber: t.arg.string({ required: false }),
        experience: t.arg.string({ required: false }),
        goals: t.arg.string({ required: false }),
        topics: t.arg.stringList({ required: false }),
        city: t.arg.string({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const user = requireRole(requireUser(ctx.user), "MENTEE");
        const row = {
          userId: user.id,
          teamNumber: (args.teamNumber ?? "").slice(0, 20),
          experience: args.experience === "VETERAN" ? "VETERAN" as const : "ROOKIE" as const,
          goals: (args.goals ?? "").slice(0, 1000),
          topics: JSON.stringify((args.topics ?? []).slice(0, 12)),
          city: (args.city ?? "").slice(0, 80),
          timezone: user.timezone,
        };
        const [existing] = await ctx.db.select().from(menteeProfiles).where(eq(menteeProfiles.userId, user.id));
        if (existing) {
          const next = {
            ...existing,
            teamNumber: args.teamNumber != null ? row.teamNumber : existing.teamNumber,
            experience: args.experience != null ? row.experience : existing.experience,
            goals: args.goals != null ? row.goals : existing.goals,
            topics: args.topics != null ? row.topics : existing.topics,
            city: args.city != null ? row.city : existing.city,
          };
          await ctx.db.update(menteeProfiles).set(next).where(eq(menteeProfiles.userId, user.id));
          return next;
        }
        await ctx.db.insert(menteeProfiles).values(row);
        return row;
      },
    }),
    setAvailability: t.field({
      type: [RuleType],
      args: { weekdays: t.arg.intList({ required: true }), startMinutes: t.arg.intList({ required: true }), endMinutes: t.arg.intList({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const user = requireRole(requireUser(ctx.user), "MENTOR");
        if (args.weekdays.length !== args.startMinutes.length || args.weekdays.length !== args.endMinutes.length) {
          throw new Error("Availability rows do not line up");
        }
        const rows = args.weekdays.map((weekday, i) => {
          const startMinute = args.startMinutes[i]!;
          const endMinute = args.endMinutes[i]!;
          if (weekday < 0 || weekday > 6 || startMinute < 0 || endMinute > 24 * 60 || startMinute >= endMinute) {
            throw new Error("Invalid availability window");
          }
          return { id: crypto.randomUUID(), mentorId: user.id, weekday, startMinute, endMinute };
        });
        await ctx.db.delete(availabilityRules).where(eq(availabilityRules.mentorId, user.id));
        if (rows.length) await ctx.db.insert(availabilityRules).values(rows);
        return rows;
      },
    }),
    requestConnection: t.field({
      type: ConnectionType,
      args: { mentorId: t.arg.id({ required: true }), intro: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const mentee = requireRole(requireUser(ctx.user), "MENTEE");
        if (args.intro.trim().length < 10) throw new Error("Introduce yourself in at least 10 characters");
        const profile = await activeMentor(ctx, args.mentorId);
        const active = await ctx.db.select().from(connections).where(and(eq(connections.mentorId, args.mentorId), eq(connections.status, "ACTIVE")));
        const full = active.length >= profile.capacity;
        const [existing] = await ctx.db.select().from(connections).where(and(eq(connections.mentorId, args.mentorId), eq(connections.menteeId, mentee.id)));
        if (existing && existing.status !== "DECLINED" && existing.status !== "ENDED") throw new Error("Connection already exists");
        const now = new Date();
        const expiresAt = new Date(now.getTime() + 72 * 60 * 60 * 1000);
        if (existing) {
          await ctx.db.update(connections).set({
            status: "REQUESTED",
            intro: args.intro.trim().slice(0, 1000),
            updatedAt: now,
            declineReason: null,
            waitlisted: full,
            expiresAt,
          }).where(eq(connections.id, existing.id));
          await notify(ctx, args.mentorId, "CONNECTION", full ? `${mentee.name} joined your waitlist` : `${mentee.name} asked to connect`, `/connections/${existing.id}`);
          return { ...existing, status: "REQUESTED" as const, intro: args.intro.trim(), updatedAt: now, waitlisted: full, expiresAt };
        }
        const row = {
          id: crypto.randomUUID(),
          mentorId: args.mentorId,
          menteeId: mentee.id,
          status: "REQUESTED" as const,
          intro: args.intro.trim().slice(0, 1000),
          declineReason: null,
          waitlisted: full,
          expiresAt,
          lastMessageAt: null,
          createdAt: now,
          updatedAt: now,
        };
        await ctx.db.insert(connections).values(row);
        await notify(ctx, args.mentorId, "CONNECTION", full ? `${mentee.name} joined your waitlist` : `${mentee.name} asked to connect`, `/connections/${row.id}`);
        return row;
      },
    }),
    respondConnection: t.field({
      type: ConnectionType,
      args: { id: t.arg.id({ required: true }), accept: t.arg.boolean({ required: true }), reason: t.arg.string({ required: false }) },
      resolve: async (_r, args, ctx) => {
        const mentor = requireRole(requireUser(ctx.user), "MENTOR");
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, args.id));
        if (!row || row.mentorId !== mentor.id) throw new Error("FORBIDDEN");
        if (row.status !== "REQUESTED") throw new Error("Connection is not waiting");
        if (row.waitlisted) throw new Error("This request is still on the waitlist");
        const status = args.accept ? "ACTIVE" as const : "DECLINED" as const;
        const updatedAt = new Date();
        await ctx.db.update(connections).set({ status, declineReason: args.reason?.slice(0, 300) ?? null, updatedAt }).where(eq(connections.id, row.id));
        await notify(ctx, row.menteeId, "CONNECTION", args.accept ? `${mentor.name} accepted your request` : `${mentor.name} declined your request`, `/connections/${row.id}`);
        return { ...row, status, updatedAt };
      },
    }),
    sendMessage: t.field({
      type: MessageType,
      args: { connectionId: t.arg.id({ required: true }), body: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        await consumeRateLimit(ctx.db, clientKey(ctx.request, "upload"), UPLOAD_RATE_LIMIT);
        const body = args.body.trim();
        if (body.length < 1 || body.length > 2000) throw new Error("Message must be 1 to 2000 characters");
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, args.connectionId));
        if (!row || (row.mentorId !== user.id && row.menteeId !== user.id)) throw new Error("FORBIDDEN");
        if (row.status !== "ACTIVE") throw new Error("Messaging opens after the connection is accepted");
        const other = user.id === row.mentorId ? row.menteeId : row.mentorId;
        const [otherUser] = await ctx.db.select().from(users).where(eq(users.id, other));
        if ((user.isMinor || otherUser?.isMinor) && offPlatformLeak(body)) {
          throw new Error("Keep phone numbers and emails inside contact sharing");
        }
        const message = { id: crypto.randomUUID(), connectionId: row.id, authorId: user.id, body, createdAt: new Date() };
        await ctx.db.insert(messages).values(message);
        await ctx.db.update(connections).set({ lastMessageAt: message.createdAt }).where(eq(connections.id, row.id));
        const flags = safetyFlags(body);
        if (flags.length) {
          const admins = await ctx.db.select().from(users).where(eq(users.role, "ADMIN"));
          for (const admin of admins) await notify(ctx, admin.id, "REPORT", `Message flagged: ${flags.join(", ")}`, `/connections/${row.id}`);
        }
        await notify(ctx, other, "MESSAGE", `${user.name} sent a message`, `/connections/${row.id}`);
        return message;
      },
    }),
    blockConnection: t.field({
      type: ConnectionType,
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_r, { id }, ctx) => {
        const user = requireUser(ctx.user);
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, id));
        if (!row || (row.mentorId !== user.id && row.menteeId !== user.id)) throw new Error("FORBIDDEN");
        const updatedAt = new Date();
        await ctx.db.update(connections).set({ status: "BLOCKED", updatedAt }).where(eq(connections.id, id));
        await audit(ctx, "BLOCK", "connection", id);
        return { ...row, status: "BLOCKED" as const, updatedAt };
      },
    }),
    saveMentor: t.boolean({
      args: { mentorId: t.arg.id({ required: true }), saved: t.arg.boolean({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const mentee = requireRole(requireUser(ctx.user), "MENTEE");
        if (args.saved) {
          await ctx.db.insert(savedMentors).values({ menteeId: mentee.id, mentorId: args.mentorId, createdAt: new Date() }).onConflictDoNothing();
        } else {
          await ctx.db.delete(savedMentors).where(and(eq(savedMentors.menteeId, mentee.id), eq(savedMentors.mentorId, args.mentorId)));
        }
        return true;
      },
    }),
    bookMeeting: t.field({
      type: [MeetingType],
      args: {
        connectionId: t.arg.id({ required: true }),
        start: t.arg({ type: "DateTime", required: true }),
        end: t.arg({ type: "DateTime", required: true }),
        mode: t.arg({ type: ModeEnum, required: true }),
        repeatWeekly: t.arg.int({ required: false }),
        locationName: t.arg.string({ required: false }),
        locationAddress: t.arg.string({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const mentee = requireRole(requireUser(ctx.user), "MENTEE");
        const [connection] = await ctx.db.select().from(connections).where(eq(connections.id, args.connectionId));
        if (!connection || connection.menteeId !== mentee.id || connection.status !== "ACTIVE") throw new Error("FORBIDDEN");
        const repeat = Math.min(Math.max(args.repeatWeekly ?? 1, 1), 8);
        if (args.mode === "IN_PERSON" && !(args.locationName && args.locationAddress)) {
          throw new Error("In-person sessions need a place name and address");
        }
        const profile = await activeMentor(ctx, connection.mentorId);
        const seriesId = repeat > 1 ? crypto.randomUUID() : null;
        const created: (typeof meetings.$inferSelect)[] = [];
        await ctx.db.transaction(async (tx) => {
          await tx.execute(sql`select user_id from mentor_profiles where user_id = ${connection.mentorId} for update`);
          for (let i = 0; i < repeat; i++) {
            const start = new Date(args.start.getTime() + i * 7 * 24 * 60 * 60 * 1000);
            const end = new Date(args.end.getTime() + i * 7 * 24 * 60 * 60 * 1000);
            await slotIsOpen({ ...ctx, db: tx }, connection.mentorId, start, end);
            const row = {
              id: crypto.randomUUID(),
              connectionId: connection.id,
              mentorId: connection.mentorId,
              menteeId: mentee.id,
              mode: args.mode,
              status: "REQUESTED" as const,
              scheduledStart: start,
              scheduledEnd: end,
              startedAt: null,
              endedAt: null,
              meetingLink: profile.meetingLink,
              locationName: (args.locationName ?? "").slice(0, 120),
              locationAddress: (args.locationAddress ?? "").slice(0, 200),
              locationNotes: "",
              checkinCode: null,
              mentorCheckedInAt: null,
              menteeCheckedInAt: null,
              mentorCheckedOutAt: null,
              menteeCheckedOutAt: null,
              mentorConsentAt: null,
              menteeConsentAt: null,
              seriesId,
              reminderDaySent: false,
              reminderHourSent: false,
            };
            await tx.insert(meetings).values(row);
            created.push(row);
          }
        });
        await notify(ctx, connection.mentorId, "MEETING", `${mentee.name} requested a session`, `/meetings/${created[0]!.id}`);
        return created;
      },
    }),
    respondMeeting: t.field({
      type: MeetingType,
      args: { meetingId: t.arg.id({ required: true }), accept: t.arg.boolean({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const mentor = requireRole(requireUser(ctx.user), "MENTOR");
        const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, args.meetingId));
        if (!meeting || meeting.mentorId !== mentor.id) throw new Error("FORBIDDEN");
        if (meeting.status !== "REQUESTED") throw new Error("Meeting is not waiting");
        if (!args.accept) {
          await ctx.db.update(meetings).set({ status: "DECLINED" }).where(eq(meetings.id, meeting.id));
          await notify(ctx, meeting.menteeId, "MEETING", "Your session request was declined", `/meetings/${meeting.id}`);
          return { ...meeting, status: "DECLINED" as const };
        }
        const code = sixDigit();
        const rotatingSecret = crypto.randomUUID();
        const platform = meeting.mode === "IN_PERSON" ? "IN_PERSON" : "EXTERNAL";
        await ctx.db.update(meetings).set({
          status: "SCHEDULED",
          checkinCode: code,
          rotatingSecret,
          platform,
        }).where(eq(meetings.id, meeting.id));
        await notify(ctx, meeting.menteeId, "MEETING", "Your session is on the calendar", `/meetings/${meeting.id}`);
        return { ...meeting, status: "SCHEDULED" as const, checkinCode: code };
      },
    }),
    cancelMeeting: t.field({
      type: MeetingType,
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        const meeting = await participantMeeting(ctx, meetingId);
        if (meeting.status !== "REQUESTED" && meeting.status !== "SCHEDULED") throw new Error("Meeting cannot be cancelled");
        await ctx.db.update(meetings).set({ status: "CANCELLED" }).where(eq(meetings.id, meeting.id));
        const other = ctx.user!.id === meeting.mentorId ? meeting.menteeId : meeting.mentorId;
        await notify(ctx, other, "MEETING", "A session was cancelled", `/meetings/${meeting.id}`);
        return { ...meeting, status: "CANCELLED" as const };
      },
    }),
    rescheduleMeeting: t.field({
      type: MeetingType,
      args: { meetingId: t.arg.id({ required: true }), start: t.arg({ type: "DateTime", required: true }), end: t.arg({ type: "DateTime", required: true }) },
      resolve: async (_r, args, ctx) => {
        const meeting = await participantMeeting(ctx, args.meetingId);
        if (meeting.status !== "SCHEDULED" || meeting.mentorCheckedInAt || meeting.menteeCheckedInAt) {
          throw new Error("Only scheduled sessions that have not started can move");
        }
        await slotIsOpen(ctx, meeting.mentorId, args.start, args.end, meeting.id);
        const checkinCode = sixDigit();
        await ctx.db.update(meetings).set({
          scheduledStart: args.start,
          scheduledEnd: args.end,
          checkinCode,
          reminderDaySent: false,
          reminderHourSent: false,
        }).where(eq(meetings.id, meeting.id));
        const other = ctx.user!.id === meeting.mentorId ? meeting.menteeId : meeting.mentorId;
        await notify(ctx, other, "MEETING", "A session was rescheduled", `/meetings/${meeting.id}`);
        return { ...meeting, scheduledStart: args.start, scheduledEnd: args.end, checkinCode };
      },
    }),
    recordConsent: t.boolean({
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        const meeting = await participantMeeting(ctx, meetingId);
        const user = requireUser(ctx.user);
        if (user.isMinor && !user.guardianConsentedAt) throw new Error("A guardian must consent before a minor joins a session");
        const patch = user.id === meeting.mentorId ? { mentorConsentAt: new Date() } : { menteeConsentAt: new Date() };
        await ctx.db.update(meetings).set(patch).where(eq(meetings.id, meeting.id));
        return true;
      },
    }),
    checkIn: t.field({
      type: MeetingType,
      args: { meetingId: t.arg.id({ required: true }), code: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const meeting = await participantMeeting(ctx, args.meetingId);
        const user = requireUser(ctx.user);
        if (meeting.status !== "SCHEDULED" && meeting.status !== "LIVE") throw new Error("Meeting is not ready for check-in");
        if (!meeting.mentorConsentAt || !meeting.menteeConsentAt) throw new Error("Both people must consent before check-in");
        const typed = args.code.trim();
        const rotatingOk = Boolean(meeting.rotatingSecret && rotatingCodeValid(meeting.rotatingSecret, typed, Date.now()));
        if (meeting.checkinCode !== typed && !rotatingOk) throw new Error("Check-in code does not match");
        const windowStart = meeting.scheduledStart.getTime() - 15 * 60_000;
        const windowEnd = meeting.scheduledEnd.getTime() + 2 * 60 * 60_000;
        const now = Date.now();
        if (now < windowStart || now > windowEnd) throw new Error("Check-in is outside the session window");
        const patch = user.id === meeting.mentorId ? { mentorCheckedInAt: meeting.mentorCheckedInAt ?? new Date() } : { menteeCheckedInAt: meeting.menteeCheckedInAt ?? new Date() };
        const next = { ...meeting, ...patch };
        if (next.mentorCheckedInAt && next.menteeCheckedInAt) {
          next.status = "LIVE";
          next.startedAt = new Date(Math.max(next.mentorCheckedInAt.getTime(), next.menteeCheckedInAt.getTime()));
        }
        await ctx.db.update(meetings).set({
          mentorCheckedInAt: next.mentorCheckedInAt,
          menteeCheckedInAt: next.menteeCheckedInAt,
          status: next.status,
          startedAt: next.startedAt,
        }).where(eq(meetings.id, meeting.id));
        return next;
      },
    }),
    checkOut: t.field({
      type: MeetingType,
      args: { meetingId: t.arg.id({ required: true }), code: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const meeting = await participantMeeting(ctx, args.meetingId);
        const user = requireUser(ctx.user);
        if (!meeting.mentorCheckedInAt || !meeting.menteeCheckedInAt) throw new Error("Both people must check in before hours can be logged");
        const typed = args.code.trim();
        const rotatingOk = Boolean(meeting.rotatingSecret && rotatingCodeValid(meeting.rotatingSecret, typed, Date.now()));
        if (meeting.checkinCode !== typed && !rotatingOk) throw new Error("Check-in code does not match");
        const patch = user.id === meeting.mentorId ? { mentorCheckedOutAt: meeting.mentorCheckedOutAt ?? new Date() } : { menteeCheckedOutAt: meeting.menteeCheckedOutAt ?? new Date() };
        const next = { ...meeting, ...patch };
        if (next.mentorCheckedOutAt && next.menteeCheckedOutAt && next.status !== "ENDED") {
          next.status = "ENDED";
          next.endedAt = new Date(Math.min(next.mentorCheckedOutAt.getTime(), next.menteeCheckedOutAt.getTime()));
          const minutes = overlapMinutes(next);
          const credited = minutes >= MIN_SESSION_MINUTES ? minutes : 0;
          await ctx.db.insert(volunteerHours).values({
            id: crypto.randomUUID(),
            meetingId: meeting.id,
            mentorId: meeting.mentorId,
            minutes: credited,
            status: "PENDING",
            signedOffBy: null,
            signedOffAt: null,
          }).onConflictDoNothing();
        }
        await ctx.db.update(meetings).set({
          mentorCheckedOutAt: next.mentorCheckedOutAt,
          menteeCheckedOutAt: next.menteeCheckedOutAt,
          status: next.status,
          endedAt: next.endedAt,
        }).where(eq(meetings.id, meeting.id));
        return next;
      },
    }),
    addNote: t.field({
      type: NoteType,
      args: { meetingId: t.arg.id({ required: true }), body: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const meeting = await participantMeeting(ctx, args.meetingId);
        if (meeting.status !== "LIVE" && meeting.status !== "ENDED") throw new Error("Notes open once the session has started");
        const body = args.body.trim();
        if (body.length < 1 || body.length > 4000) throw new Error("Note length is not valid");
        const row = { id: crypto.randomUUID(), meetingId: meeting.id, authorId: requireUser(ctx.user).id, body, createdAt: new Date(), updatedAt: null };
        await ctx.db.insert(notes).values(row);
        return row;
      },
    }),
    updateNote: t.field({
      type: NoteType,
      args: { id: t.arg.id({ required: true }), body: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        const [note] = await ctx.db.select().from(notes).where(eq(notes.id, args.id));
        if (!note || note.authorId !== user.id) throw new Error("FORBIDDEN");
        if (Date.now() - note.createdAt.getTime() > 24 * 60 * 60 * 1000) throw new Error("The edit window for this note has closed");
        const body = args.body.trim();
        if (body.length < 1 || body.length > 4000) throw new Error("Note length is not valid");
        const updatedAt = new Date();
        await ctx.db.update(notes).set({ body, updatedAt }).where(eq(notes.id, note.id));
        return { ...note, body, updatedAt };
      },
    }),
    recordingUploadRequest: t.field({
      type: UploadIntent,
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        await consumeRateLimit(ctx.db, clientKey(ctx.request, "upload"), UPLOAD_RATE_LIMIT);
        const meeting = await participantMeeting(ctx, meetingId);
        if (requireUser(ctx.user).id !== meeting.mentorId) throw new Error("FORBIDDEN");
        if (meeting.mode !== "ONLINE") throw new Error("In-person sessions use evidence uploads");
        if (meeting.status !== "ENDED") throw new Error("Meeting must be ended before upload");
        const intent = await createRecordingUploadIntent(meetingId);
        return { storageKey: intent.storageKey, uploadUrl: intent.uploadUrl };
      },
    }),
    finalizeRecording: t.field({
      type: UploadResult,
      args: {
        meetingId: t.arg.id({ required: true }),
        storageKey: t.arg.string({ required: true }),
        sha256: t.arg.string({ required: true }),
        notes: t.arg.string({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        await consumeRateLimit(ctx.db, clientKey(ctx.request, "upload"), UPLOAD_RATE_LIMIT);
        const meeting = await participantMeeting(ctx, args.meetingId);
        const user = requireUser(ctx.user);
        if (user.id !== meeting.mentorId) throw new Error("FORBIDDEN");
        if (meeting.status !== "ENDED") throw new Error("Meeting must be ended before upload");
        assertRecordingStorageKeyForMeeting(args.storageKey, args.meetingId);
        const [hours] = await ctx.db.select().from(volunteerHours).where(eq(volunteerHours.meetingId, meeting.id));
        if (!hours) throw new Error("Volunteer hours row missing");
        if (hours.status === "SIGNED_OFF") throw new Error("Volunteer hours already signed off");
        const bytes = await readRecordingBytes(ctx.recordingsDir, args.storageKey);
        const computed = sha256Hex(bytes);
        if (computed !== args.sha256.trim().toLowerCase()) throw new Error("sha256 mismatch");
        if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new Error("Recording file too large");
        const durationSeconds = webmDurationSeconds(bytes);
        const review = reviewRecording(meeting, { durationSeconds, byteSize: bytes.byteLength, fileBytes: bytes });
        const recordingStatus = decisionToRecordingStatus(review.decision);
        const evidence = evidenceScore({
          platform: meeting.platform === "LIVEKIT" ? "LIVEKIT" : meeting.mode === "IN_PERSON" ? "IN_PERSON" : "EXTERNAL",
          attendanceOverlap: Boolean(meeting.mentorCheckedInAt && meeting.menteeCheckedInAt),
          recordingMatches: review.decision === "ACCEPT",
          twoSpeakers: false,
          menteeConfirmed: Boolean(meeting.menteeConfirmedAt),
          durationWithin10: review.decision === "ACCEPT",
          transcriptOnTopic: false,
          notDuplicate: true,
          uploadDuringWindow: true,
          bothQrScans: meeting.mode === "IN_PERSON" && Boolean(meeting.mentorCheckedInAt && meeting.menteeCheckedInAt),
          geofence: false,
          photo: false,
          notesLong: (args.notes?.trim().length ?? 0) >= 40,
        });
        const [existing] = await ctx.db.select().from(recordings).where(eq(recordings.meetingId, meeting.id));
        const payload = {
          storageKey: args.storageKey,
          byteSize: bytes.byteLength,
          durationSeconds: durationSeconds == null ? null : Math.round(durationSeconds),
          sha256: computed,
          reviewConfidence: Math.round(review.confidence * 100),
          reviewReasons: JSON.stringify(review.reasons),
          status: recordingStatus,
          claimedBy: null,
          evidenceScore: evidence,
          source: meeting.platform === "LIVEKIT" ? "LIVEKIT" : "UPLOAD",
          signals: JSON.stringify({ spotAudit: shouldSpotAudit(meeting.id), evidence }),
        };
        if (existing) {
          await ctx.db.update(recordings).set(payload).where(eq(recordings.id, existing.id));
        } else {
          await ctx.db.insert(recordings).values({ id: crypto.randomUUID(), meetingId: meeting.id, ...payload });
        }
        await ctx.db.update(volunteerHours).set({
          minutes: review.decision === "ACCEPT" ? review.minutes : 0,
          status: review.decision === "ACCEPT" ? "VERIFIED" : "PENDING",
        }).where(eq(volunteerHours.id, hours.id));
        if (args.notes && args.notes.trim().length >= 20) {
          await ctx.db.insert(notes).values({
            id: crypto.randomUUID(),
            meetingId: meeting.id,
            authorId: user.id,
            body: args.notes.trim().slice(0, 4000),
            createdAt: new Date(),
          });
        }
        await notify(ctx, user.id, "RECORDING", `Recording is ${recordingStatus.toLowerCase()}`, `/meetings/${meeting.id}`);
        return { recordingStatus, verified: review.decision === "ACCEPT" };
      },
    }),
    fileUploadRequest: t.field({
      type: UploadIntent,
      args: {
        purpose: t.arg({ type: FilePurposeEnum, required: true }),
        filename: t.arg.string({ required: true }),
        contentType: t.arg.string({ required: true }),
        connectionId: t.arg.id({ required: false }),
        meetingId: t.arg.id({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        assertFileType(args.contentType);
        if (args.purpose === "SHARED") {
          if (!args.connectionId) throw new Error("Shared files belong to a connection");
          const [row] = await ctx.db.select().from(connections).where(eq(connections.id, args.connectionId));
          if (!row || (row.mentorId !== user.id && row.menteeId !== user.id) || row.status !== "ACTIVE") throw new Error("FORBIDDEN");
        } else {
          if (!args.meetingId) throw new Error("Evidence belongs to a meeting");
          const meeting = await participantMeeting(ctx, args.meetingId);
          if (meeting.mode !== "IN_PERSON") throw new Error("Online sessions use a recording");
          if (meeting.status !== "ENDED" && meeting.status !== "LIVE") throw new Error("Evidence is uploaded for a live or ended session");
        }
        const storageKey = newFileStorageKey(user.id);
        const intent = await createRecordingUploadIntent(user.id);
        const key = intent.uploadUrl ? intent.storageKey : storageKey;
        await ctx.db.insert(storedFiles).values({
          id: crypto.randomUUID(),
          ownerId: user.id,
          connectionId: args.connectionId ?? null,
          meetingId: args.meetingId ?? null,
          purpose: args.purpose,
          storageKey: key,
          filename: args.filename.replace(/[^\w.\- ]/g, "").slice(0, 120) || "file",
          contentType: args.contentType,
          byteSize: 0,
          sha256: null,
          status: "PENDING",
          createdAt: new Date(),
        });
        return { storageKey: key, uploadUrl: intent.uploadUrl };
      },
    }),
    finalizeFile: t.field({
      type: FileType,
      args: { storageKey: t.arg.string({ required: true }), sha256: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        const [file] = await ctx.db.select().from(storedFiles).where(eq(storedFiles.storageKey, args.storageKey));
        if (!file || file.ownerId !== user.id) throw new Error("FORBIDDEN");
        const bytes = await readRecordingBytes(ctx.recordingsDir, args.storageKey, FILE_LIMIT);
        if (sha256Hex(bytes) !== args.sha256.trim().toLowerCase()) throw new Error("sha256 mismatch");
        const next = { ...file, byteSize: bytes.byteLength, sha256: args.sha256.trim().toLowerCase(), status: "READY" as const };
        await ctx.db.update(storedFiles).set({ byteSize: next.byteSize, sha256: next.sha256, status: "READY" }).where(eq(storedFiles.id, file.id));
        return next;
      },
    }),
    rateMentor: t.field({
      type: RatingType,
      args: { meetingId: t.arg.id({ required: true }), vote: t.arg({ type: VoteEnum, required: true }), reason: t.arg.string({ required: false }) },
      resolve: async (_r, args, ctx) => {
        const mentee = requireRole(requireUser(ctx.user), "MENTEE");
        const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, args.meetingId));
        if (!meeting || meeting.menteeId !== mentee.id) throw new Error("FORBIDDEN");
        if (meeting.status !== "ENDED") throw new Error("Can only rate ended meetings");
        if (args.vote === "DOWN" && (!args.reason || args.reason.trim().length < 10)) {
          throw new Error("Downvote requires reason of at least 10 characters");
        }
        const [existing] = await ctx.db.select().from(ratings).where(eq(ratings.meetingId, meeting.id));
        if (existing) throw new Error("Already rated");
        const row = {
          id: crypto.randomUUID(),
          meetingId: meeting.id,
          raterId: mentee.id,
          vote: args.vote,
          reason: args.vote === "DOWN" ? args.reason!.trim().slice(0, 1000) : null,
          reviewStatus: args.vote === "DOWN" ? "PENDING" as const : "DISMISSED" as const,
        };
        await ctx.db.insert(ratings).values(row);
        const mentorRatings = await ctx.db
          .select({ vote: ratings.vote, reason: ratings.reason })
          .from(ratings)
          .innerJoin(meetings, eq(ratings.meetingId, meetings.id))
          .where(eq(meetings.mentorId, meeting.mentorId));
        if (shouldAutoPause(mentorRatings.map((item) => ({ down: item.vote === "DOWN", safety: (item.reason ?? "").toLowerCase().includes("unsafe") })))) {
          await ctx.db.update(mentorProfiles).set({ accepting: false }).where(eq(mentorProfiles.userId, meeting.mentorId));
        }
        if (args.vote === "DOWN") {
          const admins = await ctx.db.select().from(users).where(eq(users.role, "ADMIN"));
          for (const admin of admins) {
            await notify(ctx, admin.id, "REPORT", "A mentee reported a session", "/admin");
          }
        }
        return row;
      },
    }),
    reviewDownvote: t.field({
      type: RatingType,
      args: { id: t.arg.id({ required: true }), disposition: t.arg({ type: DispositionEnum, required: true }) },
      resolve: async (_r, args, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const [rating] = await ctx.db.select().from(ratings).where(eq(ratings.id, args.id));
        if (!rating || rating.vote !== "DOWN") throw new Error("Rating not found");
        const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, rating.meetingId));
        const reviewStatus = args.disposition === "ACTIONED" ? "ACTIONED" as const : "DISMISSED" as const;
        await ctx.db.update(ratings).set({ reviewStatus }).where(eq(ratings.id, rating.id));
        if (meeting && args.disposition === "ACTIONED") {
          await ctx.db.update(mentorProfiles).set({ status: "SUSPENDED" }).where(eq(mentorProfiles.userId, meeting.mentorId));
          await notify(ctx, meeting.mentorId, "MODERATION", "Your mentor profile was suspended after a report", "/account");
        }
        if (meeting && args.disposition === "WARNED") {
          await notify(ctx, meeting.mentorId, "MODERATION", "An admin reviewed a report about a session. Please read the feedback with your team lead.", "/account");
        }
        await audit(ctx, "REVIEW_REPORT", "rating", rating.id, args.disposition);
        return { ...rating, reviewStatus };
      },
    }),
    claimReview: t.field({
      type: ReviewItem,
      args: { recordingId: t.arg.id({ required: true }) },
      resolve: async (_r, { recordingId }, ctx) => {
        const admin = requireRole(requireUser(ctx.user), "ADMIN");
        const claimed = await ctx.db.transaction(async (tx) => {
          const updated = await tx.update(recordings).set({ status: "IN_REVIEW", claimedBy: admin.id }).where(and(
            eq(recordings.id, recordingId),
            eq(recordings.status, "QUEUED"),
            isNull(recordings.claimedBy),
          )).returning();
          if (updated[0]) return updated[0];
          const [current] = await tx.select().from(recordings).where(eq(recordings.id, recordingId));
          if (current?.status === "IN_REVIEW" && current.claimedBy === admin.id) return current;
          throw new Error("Could not claim review; try again");
        });
        const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, claimed.meetingId));
        await audit(ctx, "CLAIM_REVIEW", "recording", recordingId);
        return { ...claimed, meetingScheduledStart: meeting?.scheduledStart ?? new Date(), mode: meeting?.mode ?? "ONLINE" };
      },
    }),
    resolveReview: t.field({
      type: ReviewItem,
      args: { recordingId: t.arg.id({ required: true }), accept: t.arg.boolean({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const admin = requireRole(requireUser(ctx.user), "ADMIN");
        const updated = await ctx.db.transaction(async (tx) => {
          const [rec] = await tx.select().from(recordings).where(eq(recordings.id, args.recordingId));
          if (!rec) throw new Error("Recording not found");
          if (rec.status !== "IN_REVIEW" || rec.claimedBy !== admin.id) throw new Error("Claim this review before resolving");
          const [meeting] = await tx.select().from(meetings).where(eq(meetings.id, rec.meetingId));
          if (!meeting?.startedAt || !meeting.endedAt) throw new Error("Meeting length is not valid");
          const minutes = Math.floor((meeting.endedAt.getTime() - meeting.startedAt.getTime()) / 60_000);
          if (args.accept && (minutes < 1 || minutes > 8 * 60)) throw new Error("Meeting length is not valid");
          const status = args.accept ? "VERIFIED" as const : "REJECTED" as const;
          await tx.update(recordings).set({ status }).where(eq(recordings.id, rec.id));
          await tx.update(volunteerHours).set({
            minutes: args.accept ? minutes : 0,
            status: args.accept ? "VERIFIED" : "PENDING",
          }).where(eq(volunteerHours.meetingId, rec.meetingId));
          return { ...rec, status, meeting };
        });
        await audit(ctx, args.accept ? "ACCEPT_RECORDING" : "REJECT_RECORDING", "recording", args.recordingId);
        await notify(ctx, updated.meeting.mentorId, "RECORDING", args.accept ? "An admin verified your session" : "An admin rejected the recording", `/meetings/${updated.meeting.id}`);
        return { ...updated, meetingScheduledStart: updated.meeting.scheduledStart, mode: updated.meeting.mode };
      },
    }),
    acceptMeetingHours: t.field({
      type: HourType,
      args: { meetingId: t.arg.id({ required: true }), accept: t.arg.boolean({ required: true }) },
      resolve: async (_r, args, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, args.meetingId));
        if (!meeting || meeting.mode !== "IN_PERSON" || meeting.status !== "ENDED") throw new Error("In-person ended sessions can be reviewed");
        const evidence = await ctx.db.select().from(storedFiles).where(and(eq(storedFiles.meetingId, meeting.id), eq(storedFiles.purpose, "EVIDENCE"), eq(storedFiles.status, "READY")));
        if (args.accept && evidence.length === 0) throw new Error("Upload evidence before approving in-person hours");
        const [hours] = await ctx.db.select().from(volunteerHours).where(eq(volunteerHours.meetingId, meeting.id));
        if (!hours || hours.status === "SIGNED_OFF") throw new Error("Hours are not waiting");
        const minutes = args.accept ? overlapMinutes(meeting) : 0;
        if (args.accept && minutes < MIN_SESSION_MINUTES) throw new Error("Checked-in time is below the minimum");
        await ctx.db.update(volunteerHours).set({ minutes: args.accept ? minutes : 0, status: args.accept ? "VERIFIED" : "PENDING" }).where(eq(volunteerHours.id, hours.id));
        await audit(ctx, args.accept ? "ACCEPT_HOURS" : "REJECT_HOURS", "meeting", meeting.id);
        await notify(ctx, meeting.mentorId, "HOURS", args.accept ? "In-person hours were verified" : "In-person hours were not approved", `/meetings/${meeting.id}`);
        return { ...hours, minutes: args.accept ? minutes : 0, status: args.accept ? "VERIFIED" as const : "PENDING" as const };
      },
    }),
    signOffHours: t.field({
      type: SignOffResult,
      args: { ids: t.arg.idList({ required: true }) },
      resolve: async (_r, { ids }, ctx) => {
        const admin = requireRole(requireUser(ctx.user), "ADMIN");
        if (ids.length === 0) return { signedCount: 0 };
        const signed = await ctx.db.transaction(async (tx) => {
          const selected = await tx.select().from(volunteerHours).where(inArray(volunteerHours.id, ids));
          if (selected.length !== ids.length) throw new Error("One or more volunteer hour ids not found");
          if (selected.some((row) => row.status !== "VERIFIED")) throw new Error("All ids must be VERIFIED before sign-off");
          const now = new Date();
          for (const row of selected) {
            const updated = await tx.update(volunteerHours).set({ status: "SIGNED_OFF", signedOffBy: admin.id, signedOffAt: now }).where(and(eq(volunteerHours.id, row.id), eq(volunteerHours.status, "VERIFIED"))).returning();
            if (!updated.length) throw new Error("All ids must be VERIFIED before sign-off");
          }
          return selected.length;
        });
        await audit(ctx, "SIGN_OFF", "hours", ids.join(","), String(signed));
        return { signedCount: signed };
      },
    }),
    approveMentor: t.boolean({
      args: { userId: t.arg.id({ required: true }), status: t.arg({ type: MentorStatusEnum, required: true }) },
      resolve: async (_r, args, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        await ctx.db.update(mentorProfiles).set({ status: args.status }).where(eq(mentorProfiles.userId, args.userId));
        await audit(ctx, "MENTOR_STATUS", "user", args.userId, args.status);
        await notify(ctx, args.userId, "MODERATION", `Your mentor profile is ${args.status.toLowerCase()}`, "/account");
        return true;
      },
    }),
    createAdmin: t.field({
      type: UserType,
      args: { email: t.arg.string({ required: true }), password: t.arg.string({ required: true }), name: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        if (args.password.length < MIN_PASSWORD_LENGTH || args.password.length > MAX_PASSWORD_LENGTH) {
          throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
        }
        const email = parseEmail(args.email);
        const [existing] = await ctx.db.select().from(users).where(eq(users.email, email));
        if (existing) throw new Error("Registration failed");
        const row = {
          id: crypto.randomUUID(),
          email,
          passwordHash: await hashPassword(args.password),
          name: nameSchema.parse(args.name),
          role: "ADMIN" as const,
          timezone: "UTC",
          isMinor: false,
          birthday: null,
          guardianName: null,
          guardianConsentedAt: null,
          deactivatedAt: null,
          createdAt: new Date(),
        };
        await ctx.db.insert(users).values(row);
        await audit(ctx, "CREATE_ADMIN", "user", row.id);
        return row;
      },
    }),
    setUserRole: t.field({
      type: UserType,
      args: { userId: t.arg.id({ required: true }), role: t.arg({ type: RoleEnum, required: true }), active: t.arg.boolean({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const admin = requireRole(requireUser(ctx.user), "ADMIN");
        if (args.userId === admin.id && !args.active) throw new Error("You cannot deactivate yourself");
        const [user] = await ctx.db.select().from(users).where(eq(users.id, args.userId));
        if (!user) throw new Error("User not found");
        const deactivatedAt = args.active ? null : new Date();
        await ctx.db.update(users).set({ role: args.role, deactivatedAt }).where(eq(users.id, user.id));
        if (!args.active) await revokeAllUserSessions(ctx.db, user.id);
        await audit(ctx, "SET_USER", "user", user.id, `${args.role} active=${args.active}`);
        return { ...user, role: args.role, deactivatedAt };
      },
    }),
    requestPasswordReset: t.boolean({
      args: { email: t.arg.string({ required: true }) },
      resolve: async (_r, { email }, ctx) => {
        await consumeRateLimit(ctx.db, clientKey(ctx.request, "login"), LOGIN_RATE_LIMIT);
        parseEmail(email);
        return true;
      },
    }),
    shareContact: t.boolean({
      args: {
        connectionId: t.arg.id({ required: true }),
        field: t.arg.string({ required: true }),
        value: t.arg.string({ required: true }),
      },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        const field = args.field;
        if (field !== "email" && field !== "phone" && field !== "discord" && field !== "slack") throw new Error("Unknown contact field");
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, args.connectionId));
        if (!row || row.status !== "ACTIVE" || (row.mentorId !== user.id && row.menteeId !== user.id)) throw new Error("FORBIDDEN");
        const otherId = user.id === row.mentorId ? row.menteeId : row.mentorId;
        const [other] = await ctx.db.select().from(users).where(eq(users.id, otherId));
        const decision = canShareField({
          sharerIsMinor: user.isMinor,
          recipientIsAdult: Boolean(other && !other.isMinor),
          field,
        });
        if (!decision.ok) throw new Error(decision.reason);
        await ctx.db.insert(contactShares).values({
          id: crypto.randomUUID(),
          connectionId: row.id,
          fromUserId: user.id,
          field,
          value: args.value.trim().slice(0, 120),
          sharedAt: new Date(),
        });
        await notify(ctx, otherId, "CONTACT", `${user.name} shared a ${field} handle`, `/connections/${row.id}`);
        return true;
      },
    }),
    revokeContact: t.boolean({
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_r, { id }, ctx) => {
        const user = requireUser(ctx.user);
        const [share] = await ctx.db.select().from(contactShares).where(eq(contactShares.id, id));
        if (!share || share.fromUserId !== user.id) throw new Error("FORBIDDEN");
        await ctx.db.update(contactShares).set({ revokedAt: new Date() }).where(eq(contactShares.id, id));
        return true;
      },
    }),
    confirmAttendance: t.boolean({
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        const meeting = await participantMeeting(ctx, meetingId);
        if (requireUser(ctx.user).id !== meeting.menteeId) throw new Error("FORBIDDEN");
        const at = new Date();
        await ctx.db.update(meetings).set({ menteeConfirmedAt: at }).where(eq(meetings.id, meeting.id));
        await ctx.db.insert(attendanceEvents).values({
          id: crypto.randomUUID(),
          meetingId: meeting.id,
          userId: meeting.menteeId,
          kind: "CONFIRM",
          source: "MENTEE",
          at,
        });
        return true;
      },
    }),
    endConnection: t.field({
      type: ConnectionType,
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_r, { id }, ctx) => {
        const user = requireUser(ctx.user);
        const [row] = await ctx.db.select().from(connections).where(eq(connections.id, id));
        if (!row || (row.mentorId !== user.id && row.menteeId !== user.id)) throw new Error("FORBIDDEN");
        const updatedAt = new Date();
        await ctx.db.update(connections).set({ status: "ENDED", updatedAt, waitlisted: false }).where(eq(connections.id, id));
        const waiting = await ctx.db.select().from(connections).where(and(
          eq(connections.mentorId, row.mentorId),
          eq(connections.waitlisted, true),
          eq(connections.status, "REQUESTED"),
        ));
        const next = waiting[0];
        if (next) {
          await ctx.db.update(connections).set({ waitlisted: false, updatedAt }).where(eq(connections.id, next.id));
          await notify(ctx, next.menteeId, "CONNECTION", "A mentor has room. Your request is in their inbox.", `/connections/${next.id}`);
        }
        return { ...row, status: "ENDED" as const, updatedAt, waitlisted: false };
      },
    }),
    reportConcern: t.boolean({
      args: {
        subjectType: t.arg.string({ required: true }),
        subjectId: t.arg.id({ required: true }),
        category: t.arg.string({ required: true }),
        detail: t.arg.string({ required: false }),
      },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        const category = args.category.slice(0, 40);
        await ctx.db.insert(reports).values({
          id: crypto.randomUUID(),
          reporterId: user.id,
          subjectType: args.subjectType.slice(0, 40),
          subjectId: args.subjectId,
          category,
          detail: (args.detail ?? "").slice(0, 1000),
          status: "OPEN",
          createdAt: new Date(),
        });
        if (category.toLowerCase() === "safety") {
          await ctx.db.update(mentorProfiles).set({ accepting: false }).where(eq(mentorProfiles.userId, args.subjectId));
        }
        return true;
      },
    }),
    appealHours: t.boolean({
      args: { meetingId: t.arg.id({ required: true }), note: t.arg.string({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const meeting = await participantMeeting(ctx, args.meetingId);
        const user = requireUser(ctx.user);
        if (user.id !== meeting.mentorId) throw new Error("FORBIDDEN");
        if (args.note.trim().length < 10) throw new Error("Tell us what to look at again");
        await ctx.db.update(volunteerHours).set({ status: "PENDING" }).where(eq(volunteerHours.meetingId, meeting.id));
        await ctx.db.insert(reports).values({
          id: crypto.randomUUID(),
          reporterId: user.id,
          subjectType: "meeting",
          subjectId: meeting.id,
          category: "APPEAL",
          detail: args.note.trim().slice(0, 1000),
          status: "OPEN",
          createdAt: new Date(),
        });
        return true;
      },
    }),
    signOffVerifiedBatch: t.field({
      type: SignOffResult,
      resolve: async (_r, _a, ctx) => {
        const admin = requireRole(requireUser(ctx.user), "ADMIN");
        const selected = await ctx.db.select().from(volunteerHours).where(eq(volunteerHours.status, "VERIFIED"));
        const now = new Date();
        for (const row of selected) {
          await ctx.db.update(volunteerHours).set({ status: "SIGNED_OFF", signedOffBy: admin.id, signedOffAt: now }).where(and(eq(volunteerHours.id, row.id), eq(volunteerHours.status, "VERIFIED")));
        }
        await audit(ctx, "SIGN_OFF_BATCH", "hours", "batch", String(selected.length));
        return { signedCount: selected.length };
      },
    }),
    issueCertificate: t.field({
      type: CertificatePublic,
      resolve: async (_r, _a, ctx) => {
        const mentor = requireRole(requireUser(ctx.user), "MENTOR");
        const rows = await ctx.db.select().from(volunteerHours).where(and(eq(volunteerHours.mentorId, mentor.id), eq(volunteerHours.status, "SIGNED_OFF")));
        const minutes = rows.reduce((sum, row) => sum + row.minutes, 0);
        if (minutes < 1) throw new Error("No signed-off hours yet");
        const now = new Date();
        const code = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
        await ctx.db.insert(certificates).values({
          id: crypto.randomUUID(),
          code,
          userId: mentor.id,
          minutes,
          periodFrom: now,
          periodTo: now,
          issuedAt: now,
        });
        return { code, minutes, periodFrom: now, periodTo: now };
      },
    }),
    draftSessionSummary: t.string({
      args: { meetingId: t.arg.id({ required: true }) },
      resolve: async (_r, { meetingId }, ctx) => {
        const meeting = await participantMeeting(ctx, meetingId);
        const noteRows = await ctx.db.select().from(notes).where(eq(notes.meetingId, meeting.id));
        const draft = await summarizeSession(noteRows.map((note) => note.body).join("\n"));
        await ctx.db.insert(aiOutputs).values({
          id: crypto.randomUUID(),
          meetingId: meeting.id,
          kind: "SUMMARY",
          source: draft.source,
          body: draft.summary,
          createdAt: new Date(),
        });
        for (const action of draft.actions) {
          await ctx.db.insert(actionItems).values({
            id: crypto.randomUUID(),
            meetingId: meeting.id,
            ownerId: null,
            body: action.slice(0, 300),
            createdAt: new Date(),
          });
        }
        return `${draft.source === "local" ? "Draft" : "Model draft"}: ${draft.summary}`;
      },
    }),
    setNotificationPrefs: t.boolean({
      args: { emailEnabled: t.arg.boolean({ required: true }), pushEnabled: t.arg.boolean({ required: true }) },
      resolve: async (_r, args, ctx) => {
        const user = requireUser(ctx.user);
        const [existing] = await ctx.db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, user.id));
        if (existing) {
          await ctx.db.update(notificationPrefs).set({ emailEnabled: args.emailEnabled, pushEnabled: args.pushEnabled }).where(eq(notificationPrefs.userId, user.id));
        } else {
          await ctx.db.insert(notificationPrefs).values({ userId: user.id, emailEnabled: args.emailEnabled, pushEnabled: args.pushEnabled });
        }
        return true;
      },
    }),
    markNotificationsRead: t.boolean({
      args: { ids: t.arg.idList({ required: true }) },
      resolve: async (_r, { ids }, ctx) => {
        const user = requireUser(ctx.user);
        if (ids.length === 0) return true;
        await ctx.db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, user.id), inArray(notifications.id, ids)));
        return true;
      },
    }),
    runReminderSweep: t.int({
      resolve: async (_r, _a, ctx) => {
        requireRole(requireUser(ctx.user), "ADMIN");
        return runReminders(ctx.db);
      },
    }),
  }),
});

export const schema = builder.toSchema();

export async function assertUploadAllowed(ctx: GraphQLContext, storageKey: string) {
  assertCsrf(ctx.request);
  const user = requireUser(ctx.user);
  const [file] = await ctx.db.select().from(storedFiles).where(eq(storedFiles.storageKey, storageKey));
  if (file) {
    if (file.ownerId !== user.id || file.status !== "PENDING") throw new Error("FORBIDDEN");
    return;
  }
  const meetingId = storageKey.slice(0, 36);
  assertRecordingStorageKeyForMeeting(storageKey, meetingId);
  const [meeting] = await ctx.db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting || meeting.mentorId !== user.id || meeting.status !== "ENDED") throw new Error("FORBIDDEN");
}
