import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role", { enum: ["MENTEE", "MENTOR", "ADMIN"] }).notNull(),
  birthday: text("birthday"),
  timezone: text("timezone").notNull().default("UTC"),
  isMinor: boolean("is_minor").notNull().default(false),
  guardianName: text("guardian_name"),
  guardianConsentedAt: timestamp("guardian_consented_at", { withTimezone: true, mode: "date" }),
  deactivatedAt: timestamp("deactivated_at", { withTimezone: true, mode: "date" }),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true, mode: "date" }),
  avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const sessionsAuth = pgTable(
  "sessions_auth",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const resetCodes = pgTable("reset_codes", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
});

export const mentorProfiles = pgTable("mentor_profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  headline: text("headline").notNull().default(""),
  bio: text("bio").notNull(),
  topics: text("topics").notNull(),
  languages: text("languages").notNull().default("[]"),
  yearsExperience: integer("years_experience").notNull().default(0),
  teamInfo: text("team_info").notNull().default(""),
  city: text("city").notNull().default(""),
  formats: text("formats").notNull().default("BOTH"),
  accepting: boolean("accepting").notNull().default(true),
  capacity: integer("capacity").notNull().default(3),
  meetingLink: text("meeting_link").notNull().default(""),
  timezone: text("timezone").notNull().default("UTC"),
  status: text("status", { enum: ["PENDING", "ACTIVE", "SUSPENDED"] }).notNull(),
  weeklyHourCap: integer("weekly_hour_cap").notNull().default(10),
  rankScore: integer("rank_score").notNull().default(0),
  tier: text("tier").notNull().default("NEW"),
});

export const menteeProfiles = pgTable("mentee_profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  teamNumber: text("team_number").notNull().default(""),
  experience: text("experience", { enum: ["ROOKIE", "VETERAN"] }).notNull().default("ROOKIE"),
  goals: text("goals").notNull().default(""),
  topics: text("topics").notNull().default("[]"),
  city: text("city").notNull().default(""),
  timezone: text("timezone").notNull().default("UTC"),
});

export const connections = pgTable(
  "connections",
  {
    id: text("id").primaryKey(),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => users.id),
    menteeId: text("mentee_id")
      .notNull()
      .references(() => users.id),
    status: text("status", {
      enum: ["REQUESTED", "ACTIVE", "DECLINED", "ENDED", "BLOCKED"],
    }).notNull(),
    intro: text("intro").notNull().default(""),
    declineReason: text("decline_reason"),
    waitlisted: boolean("waitlisted").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [
    uniqueIndex("connections_pair").on(t.mentorId, t.menteeId),
    index("connections_mentor_idx").on(t.mentorId),
    index("connections_mentee_idx").on(t.menteeId),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [index("messages_connection_idx").on(t.connectionId)],
);

export const availabilityRules = pgTable(
  "availability_rules",
  {
    id: text("id").primaryKey(),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekday: integer("weekday").notNull(),
    startMinute: integer("start_minute").notNull(),
    endMinute: integer("end_minute").notNull(),
  },
  (t) => [index("availability_mentor_idx").on(t.mentorId)],
);

export const availabilityExceptions = pgTable("availability_exceptions", {
  id: text("id").primaryKey(),
  mentorId: text("mentor_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  day: text("day").notNull(),
  available: boolean("available").notNull(),
  startMinute: integer("start_minute"),
  endMinute: integer("end_minute"),
});

export const meetings = pgTable(
  "meetings",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id").references(() => connections.id),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => users.id),
    menteeId: text("mentee_id")
      .notNull()
      .references(() => users.id),
    mode: text("mode", { enum: ["ONLINE", "IN_PERSON"] }).notNull(),
    status: text("status", {
      enum: ["REQUESTED", "SCHEDULED", "LIVE", "ENDED", "CANCELLED", "DECLINED"],
    }).notNull(),
    scheduledStart: timestamp("scheduled_start", { withTimezone: true, mode: "date" }).notNull(),
    scheduledEnd: timestamp("scheduled_end", { withTimezone: true, mode: "date" }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "date" }),
    meetingLink: text("meeting_link").notNull().default(""),
    locationName: text("location_name").notNull().default(""),
    locationAddress: text("location_address").notNull().default(""),
    locationNotes: text("location_notes").notNull().default(""),
    checkinCode: text("checkin_code"),
    mentorCheckedInAt: timestamp("mentor_checked_in_at", { withTimezone: true, mode: "date" }),
    menteeCheckedInAt: timestamp("mentee_checked_in_at", { withTimezone: true, mode: "date" }),
    mentorCheckedOutAt: timestamp("mentor_checked_out_at", { withTimezone: true, mode: "date" }),
    menteeCheckedOutAt: timestamp("mentee_checked_out_at", { withTimezone: true, mode: "date" }),
    mentorConsentAt: timestamp("mentor_consent_at", { withTimezone: true, mode: "date" }),
    menteeConsentAt: timestamp("mentee_consent_at", { withTimezone: true, mode: "date" }),
    seriesId: text("series_id"),
    reminderDaySent: boolean("reminder_day_sent").notNull().default(false),
    reminderHourSent: boolean("reminder_hour_sent").notNull().default(false),
    platform: text("platform").notNull().default("EXTERNAL"),
    agenda: text("agenda").notNull().default(""),
    roomName: text("room_name").notNull().default(""),
    rotatingSecret: text("rotating_secret"),
    menteeConfirmedAt: timestamp("mentee_confirmed_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [
    index("meetings_mentor_idx").on(t.mentorId),
    index("meetings_mentee_idx").on(t.menteeId),
    index("meetings_status_idx").on(t.status),
  ],
);

export const recordings = pgTable(
  "recordings",
  {
    id: text("id").primaryKey(),
    meetingId: text("meeting_id")
      .notNull()
      .unique()
      .references(() => meetings.id),
    storageKey: text("storage_key").notNull(),
    byteSize: integer("byte_size").notNull(),
    durationSeconds: integer("duration_seconds"),
    sha256: text("sha256").notNull(),
    reviewConfidence: integer("review_confidence"),
    reviewReasons: text("review_reasons"),
    claimedBy: text("claimed_by").references(() => users.id),
    evidenceScore: integer("evidence_score"),
    source: text("source").notNull().default("UPLOAD"),
    signals: text("signals"),
    status: text("status", {
      enum: ["UPLOADED", "VERIFIED", "REJECTED", "QUEUED", "IN_REVIEW"],
    }).notNull(),
  },
  (t) => [index("recordings_status_idx").on(t.status)],
);

export const storedFiles = pgTable(
  "stored_files",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id),
    connectionId: text("connection_id").references(() => connections.id),
    meetingId: text("meeting_id").references(() => meetings.id),
    purpose: text("purpose", { enum: ["SHARED", "EVIDENCE"] }).notNull(),
    storageKey: text("storage_key").notNull().unique(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    byteSize: integer("byte_size").notNull().default(0),
    sha256: text("sha256"),
    status: text("status", { enum: ["PENDING", "READY"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [index("files_connection_idx").on(t.connectionId), index("files_meeting_idx").on(t.meetingId)],
);

export const notes = pgTable(
  "notes",
  {
    id: text("id").primaryKey(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [index("notes_meeting_idx").on(t.meetingId)],
);

export const ratings = pgTable("ratings", {
  id: text("id").primaryKey(),
  meetingId: text("meeting_id")
    .notNull()
    .unique()
    .references(() => meetings.id),
  raterId: text("rater_id")
    .notNull()
    .references(() => users.id),
  vote: text("vote", { enum: ["UP", "DOWN"] }).notNull(),
  reason: text("reason"),
  tags: text("tags").notNull().default("[]"),
  reviewStatus: text("review_status", {
    enum: ["PENDING", "DISMISSED", "ACTIONED"],
  }).notNull(),
});

export const volunteerHours = pgTable(
  "volunteer_hours",
  {
    id: text("id").primaryKey(),
    meetingId: text("meeting_id")
      .notNull()
      .unique()
      .references(() => meetings.id),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => users.id),
    minutes: integer("minutes").notNull(),
    status: text("status", {
      enum: ["PENDING", "VERIFIED", "SIGNED_OFF"],
    }).notNull(),
    signedOffBy: text("signed_off_by").references(() => users.id),
    signedOffAt: timestamp("signed_off_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [index("hours_mentor_idx").on(t.mentorId), index("hours_status_idx").on(t.status)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    body: text("body").notNull(),
    href: text("href").notNull().default(""),
    readAt: timestamp("read_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [index("notifications_user_idx").on(t.userId)],
);

export const auditLog = pgTable("audit_log", {
  id: text("id").primaryKey(),
  actorId: text("actor_id")
    .notNull()
    .references(() => users.id),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const savedMentors = pgTable(
  "saved_mentors",
  {
    menteeId: text("mentee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.menteeId, t.mentorId] })],
);

export const emailTokens = pgTable("email_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  purpose: text("purpose").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
});

export const contactCards = pgTable("contact_cards", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  discord: text("discord").notNull().default(""),
  slack: text("slack").notNull().default(""),
});

export const contactShares = pgTable("contact_shares", {
  id: text("id").primaryKey(),
  connectionId: text("connection_id")
    .notNull()
    .references(() => connections.id, { onDelete: "cascade" }),
  fromUserId: text("from_user_id")
    .notNull()
    .references(() => users.id),
  field: text("field").notNull(),
  value: text("value").notNull(),
  sharedAt: timestamp("shared_at", { withTimezone: true, mode: "date" }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
});

export const reports = pgTable("reports", {
  id: text("id").primaryKey(),
  reporterId: text("reporter_id")
    .notNull()
    .references(() => users.id),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  category: text("category").notNull(),
  detail: text("detail").notNull().default(""),
  status: text("status").notNull().default("OPEN"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const certificates = pgTable("certificates", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  minutes: integer("minutes").notNull(),
  periodFrom: timestamp("period_from", { withTimezone: true, mode: "date" }).notNull(),
  periodTo: timestamp("period_to", { withTimezone: true, mode: "date" }).notNull(),
  issuedAt: timestamp("issued_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const attendanceEvents = pgTable("attendance_events", {
  id: text("id").primaryKey(),
  meetingId: text("meeting_id")
    .notNull()
    .references(() => meetings.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  kind: text("kind").notNull(),
  source: text("source").notNull(),
  at: timestamp("at", { withTimezone: true, mode: "date" }).notNull(),
});

export const actionItems = pgTable("action_items", {
  id: text("id").primaryKey(),
  meetingId: text("meeting_id")
    .notNull()
    .references(() => meetings.id, { onDelete: "cascade" }),
  ownerId: text("owner_id").references(() => users.id),
  body: text("body").notNull(),
  doneAt: timestamp("done_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const notificationPrefs = pgTable("notification_prefs", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  emailEnabled: boolean("email_enabled").notNull().default(true),
  pushEnabled: boolean("push_enabled").notNull().default(false),
});

export const aiOutputs = pgTable("ai_outputs", {
  id: text("id").primaryKey(),
  meetingId: text("meeting_id")
    .notNull()
    .references(() => meetings.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  source: text("source").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true, mode: "date" }).notNull(),
});
