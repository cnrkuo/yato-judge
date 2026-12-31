import type { Introductions, JudgeVariant } from '@yato/contract';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
/**
 * Timestamps come from the application's clock, like every other time the
 * API compares (submissions, judge claims, sessions); the database default
 * is only a fallback for hand-written rows.
 */
const now = () => new Date();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow().$defaultFn(now);

export const users = pgTable(
  'users',
  {
    id: id(),
    email: varchar({ length: 64 }).notNull(),
    username: varchar({ length: 64 }).notNull(),
    passwordHash: text().notNull(),
    nickname: varchar({ length: 30 }),
    level: integer().notNull(),
    /** The interface language the user chose: `auto`, `en` or `zh-TW`. */
    locale: varchar({ length: 8 }).notNull().default('auto'),
    /** The palette the user chose: `auto` (the system's), `light` or `dark`. */
    theme: varchar({ length: 8 }).notNull().default('auto'),
    /** Self-introduction in Markdown, shown on the profile. */
    introduction: text(),
    avatarUrl: text(),
    /**
     * When the user's latest submission passed the submission rate limit
     * (`SUBMIT_INTERVAL_SEC`); cleared again if it could not be queued.
     */
    lastSubmittedAt: timestamp({ withTimezone: true }),
    /**
     * Addresses or networks (`192.168.222.27/32`) the account may be used
     * from while the site's IP restriction is on; empty for anywhere. The
     * first one's last part is the student's host number (problem variants).
     */
    allowedNetworks: varchar({ length: 64 }).array().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [
    // E-mail addresses are compared without case (logins, registration, imports), so they are unique without case.
    uniqueIndex('users_email_lower_key').on(sql`lower(${t.email})`),
    uniqueIndex('users_username_key').on(t.username),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the bearer token; the token itself is never stored. */
    tokenHash: varchar({ length: 64 }).primaryKey(),
    /** Names the session outside the API, where its token hash must not go. */
    id: uuid().notNull().defaultRandom(),
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    /**
     * Where the session was last used from, and when, renewed at most every
     * few minutes (`SESSION_ACTIVE_MS`). Null in a session opened before these
     * were recorded, until its next use; browser and system also when the
     * client does not say. `lastActiveAt` has no index on purpose: that keeps
     * the updates cheap.
     */
    address: text(),
    browser: text(),
    system: text(),
    lastActiveAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('sessions_user_idx').on(t.userId), uniqueIndex('sessions_id_key').on(t.id)],
);

export const problems = pgTable(
  'problems',
  {
    id: id(),
    ownerId: integer()
      .notNull()
      .references(() => users.id),
    title: varchar({ length: 200 }).notNull(),
    content: text().notNull().default(''),
    /** The attachment shown as the statement instead of `content`; null for Markdown. */
    statementPdf: varchar({ length: 64 }),
    contentAccess: integer().notNull(),
    submitOpen: boolean().notNull().default(false),
    codeviewAccess: integer().notNull(),
    timeLimitMs: integer().notNull().default(1000),
    memoryLimitKb: integer().notNull().default(262144),
    scoreMode: varchar({ length: 16 }).notNull().default('average'),
    /** Named subtasks selecting testcases by name pattern (`*`); see `ScoreMode.GROUP_MIN`. */
    subtasks: jsonb().$type<{ name: string; points: number; testcases: string[] }[]>().notNull().default([]),
    /** C++ source of the problem's own checker; empty to compare with the expected output. */
    checker: text().notNull().default(''),
    /** The checker is an interactor, which talks to the program through its standard streams. */
    interactive: boolean().notNull().default(false),
    /** Without a checker: whether output must match exactly, including spaces and line breaks. */
    strictOutput: boolean().notNull().default(true),
    /** Normalised, sorted tags: an administrators' index for finding similar problems (see `ProblemTagsSchema`). */
    tags: varchar({ length: 40 }).array().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow().$defaultFn(now),
  },
  (t) => [index('problems_tags_idx').using('gin', t.tags)],
);

export const testcases = pgTable(
  'testcases',
  {
    id: id(),
    problemId: integer()
      .notNull()
      .references(() => problems.id, { onDelete: 'cascade' }),
    ordinal: integer().notNull(),
    name: varchar({ length: 64 }).notNull(),
    inputSha256: varchar({ length: 64 }).notNull(),
    outputSha256: varchar({ length: 64 }).notNull(),
    inputSize: integer().notNull(),
    outputSize: integer().notNull(),
  },
  (t) => [uniqueIndex('testcases_problem_ordinal_key').on(t.problemId, t.ordinal)],
);

export const attachments = pgTable(
  'attachments',
  {
    problemId: integer()
      .notNull()
      .references(() => problems.id, { onDelete: 'cascade' }),
    name: varchar({ length: 64 }).notNull(),
    size: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.problemId, t.name] })],
);

export interface StoredTestResult {
  testcaseId: number;
  ordinal: number;
  verdict: number;
  timeMs: number;
  memoryKb: number;
  score: number;
  message: string;
}

export const submissions = pgTable(
  'submissions',
  {
    // BY DEFAULT rather than ALWAYS: ids are reserved from the sequence when
    // a submission is accepted and supplied by the queued insert later.
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    problemId: integer()
      .notNull()
      .references(() => problems.id),
    userId: integer()
      .notNull()
      .references(() => users.id),
    language: varchar({ length: 16 }).notNull(),
    code: text().notNull(),
    verdict: integer().notNull().default(0),
    score: real().notNull().default(0),
    timeMs: integer().notNull().default(0),
    memoryKb: integer().notNull().default(0),
    compileMessage: text().notNull().default(''),
    comment: text().notNull().default(''),
    results: jsonb().$type<StoredTestResult[]>().notNull().default([]),
    judgeId: integer(),
    createdAt: createdAt(),
    judgeStartedAt: timestamp({ withTimezone: true }),
    judgedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    // Lists and scoreboards count who got what on which problem. With all of that in the index, they need not
    // read the rows themselves, which hold the code.
    index('submissions_outcome_idx').on(t.problemId, t.userId, t.verdict, t.createdAt, t.language, t.score),
    index('submissions_user_idx').on(t.userId),
    index('submissions_verdict_idx').on(t.verdict),
    index('submissions_created_idx').on(t.createdAt),
  ],
);

export const contests = pgTable('contests', {
  id: id(),
  ownerId: integer()
    .notNull()
    .references(() => users.id),
  title: varchar({ length: 200 }).notNull(),
  description: text().notNull().default(''),
  style: varchar({ length: 16 }).notNull(),
  startAt: timestamp({ withTimezone: true }).notNull(),
  endAt: timestamp({ withTimezone: true }).notNull(),
  registerType: integer().notNull(),
  registerPassword: varchar({ length: 100 }).notNull().default(''),
  freezeSec: integer().notNull().default(3600),
  penaltySec: integer().notNull().default(1200),
  /** Language ids participants may submit in; empty when any language is allowed. */
  languages: varchar({ length: 16 }).array().notNull().default([]),
  /** Whether participants may read the site's copy of cppreference while the contest runs. */
  cppReference: boolean().notNull().default(false),
  /** Seconds between a participant's submissions while it runs; null for the site's default. */
  submitCooldownSec: integer(),
  createdAt: createdAt(),
});

export const contestProblems = pgTable(
  'contest_problems',
  {
    contestId: integer()
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    problemId: integer()
      .notNull()
      .references(() => problems.id),
    tag: varchar({ length: 8 }).notNull(),
    state: integer().notNull(),
    priority: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.contestId, t.problemId] }), index('contest_problems_problem_idx').on(t.problemId)],
);

export const contestUsers = pgTable(
  'contest_users',
  {
    contestId: integer()
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    state: integer().notNull(),
    note: text().notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.contestId, t.userId] }), index('contest_users_user_idx').on(t.userId)],
);

export const judges = pgTable(
  'judges',
  {
    id: id(),
    name: varchar({ length: 64 }).notNull(),
    tokenHash: varchar({ length: 64 }).notNull(),
    enabled: boolean().notNull().default(true),
    lastSeenAt: timestamp({ withTimezone: true }),
    /** Language ids the judge had working toolchains for on its last fetch. */
    languages: varchar({ length: 16 }).array().notNull().default([]),
    /** What the judge reported for each language variant on its latest fetch. */
    variants: jsonb().$type<JudgeVariant[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('judges_name_key').on(t.name), uniqueIndex('judges_token_key').on(t.tokenHash)],
);

/** Training scoreboards ("rank" in the legacy system): a set of users × a set of problems. */
export const boards = pgTable('boards', {
  id: id(),
  ownerId: integer()
    .notNull()
    .references(() => users.id),
  title: varchar({ length: 200 }).notNull(),
  announce: text().notNull().default(''),
  startAt: timestamp({ withTimezone: true }).notNull(),
  endAt: timestamp({ withTimezone: true }).notNull(),
  allowJoin: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const boardProblems = pgTable(
  'board_problems',
  {
    boardId: integer()
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    problemId: integer()
      .notNull()
      .references(() => problems.id),
    ordinal: integer().notNull(),
    note: varchar({ length: 100 }).notNull().default(''),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.problemId] })],
);

export const boardUsers = pgTable(
  'board_users',
  {
    boardId: integer()
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.userId] })],
);

/** Site-wide settings administrators change on the admin page; a single row. */
export const siteSettings = pgTable(
  'site_settings',
  {
    id: integer().primaryKey().default(1),
    /** Accounts with allowed networks may be used only from them. */
    ipRestriction: boolean().notNull().default(false),
    /** Public introduction text in each offered locale. */
    introductions: jsonb().$type<Introductions>().notNull().default({}),
  },
  (t) => [check('site_settings_single_row', sql`${t.id} = 1`)],
);

/**
 * Rate-limit counts (`AuthLimits`): how many times `key` was counted in its
 * current fixed window, which ends at `resetAt`. Kept here rather than in
 * memory, so restarts keep them and every API instance shares them.
 */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text().primaryKey(),
    /** The account the count is about, for clearing it; none for counts by address only. */
    subject: text(),
    count: integer().notNull(),
    /**
     * The current window, new each time one opens: a take-back applies only to
     * the window its attempt was counted in. A timestamp would not do, as a
     * window opened in the same millisecond after a clear would match.
     */
    generation: uuid().notNull(),
    resetAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index('rate_limits_subject_idx').on(t.subject), index('rate_limits_reset_at_idx').on(t.resetAt)],
);
