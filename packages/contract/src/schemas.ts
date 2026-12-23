import './arktype-config.js';
import { type Type, type } from 'arktype';
import {
  AccessLevel,
  CODE_MAX_LENGTH,
  ContestPhase,
  ContestProblemState,
  ContestStyle,
  INTEGER_MAX,
  INTRODUCTION_MAX_LENGTH,
  Language,
  LanguageFamily,
  LOCALE_PREFERENCES,
  RegisterType,
  ScoreMode,
  SEARCH_MAX_LENGTH,
  STATEMENT_MAX_LENGTH,
  SUBMIT_COOLDOWN_MAX_SEC,
  TeamState,
  THEME_PREFERENCES,
  USERNAME_MAX_LENGTH,
  UserLevel,
  Verdict,
} from './enums.js';
import { parseNetwork } from './networks.js';
import { ResolvedSubtaskSchema, SubtasksSchema } from './subtasks.js';

/** Builds a literal union from one of the `as const` enum objects. */
function valuesOf<const T extends Record<string, string | number>>(obj: T): Type<T[keyof T]> {
  return type.enumerated(...Object.values(obj)) as never;
}

/** A string that is trimmed first and must then be `min`..`max` characters. */
const trimmed = (min: number, max: number) => type('string.trim').to(`${min} <= string <= ${max}`);

export const UserLevelSchema = valuesOf(UserLevel);
export const AccessLevelSchema = valuesOf(AccessLevel);
export const VerdictSchema = valuesOf(Verdict);
export const LanguageSchema = valuesOf(Language);
export const LanguageFamilySchema = valuesOf(LanguageFamily);
export const ScoreModeSchema = valuesOf(ScoreMode);
export const ContestStyleSchema = valuesOf(ContestStyle);
export const RegisterTypeSchema = valuesOf(RegisterType);
export const TeamStateSchema = valuesOf(TeamState);
export const ContestProblemStateSchema = valuesOf(ContestProblemState);
export const ContestPhaseSchema = valuesOf(ContestPhase);
export const LocalePreferenceSchema = type.enumerated(...LOCALE_PREFERENCES);
export const ThemePreferenceSchema = type.enumerated(...THEME_PREFERENCES);

// ---------------------------------------------------------------- primitives

/**
 * Identifier. Numeric strings are parsed because multipart/form-data
 * requests (file uploads) transport every field as a string.
 */
export const IdSchema = type('string.integer.parse | number.integer').to(`0 < number.integer <= ${INTEGER_MAX}`);
/** `2026-03-01T08:00:00Z`, `2026-03-01T16:00:00.000+08:00`: date, time and a UTC offset. */
const ISO_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Whether the written date and time exist on the calendar (no 30 February, no 24:00). */
function isRealDateTime(value: string): boolean {
  const [, year, month, day, hour, minute, second = '0'] = ISO_INSTANT.exec(value) ?? [];
  const parts = [year, month, day, hour, minute, second].map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [y, mo, d, h, mi, s] = parts;
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d &&
    date.getUTCHours() === h &&
    date.getUTCMinutes() === mi &&
    date.getUTCSeconds() === s
  );
}

/**
 * An instant, as ISO 8601 with an explicit UTC offset. Dates always travel
 * as strings over the wire. A timestamp without an offset is refused: the
 * server would otherwise read it in its own time zone, so the same input
 * would mean different moments on different machines.
 */
export const TimestampSchema = type('string').narrow(
  (value, ctx) =>
    (ISO_INSTANT.test(value) && isRealDateTime(value)) ||
    ctx.mustBe('a valid date and time with a UTC offset, like 2026-03-01T08:00:00Z'),
);
export const FileSchema = type('File');
/** An attachment's name: plain letters, digits, dots, underscores and hyphens, not starting with a dot. */
export const AttachmentNameSchema = type(/^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}$/);

export const PageInputSchema = type({
  page: `1 <= number.integer <= ${INTEGER_MAX} = 1`,
  pageSize: '1 <= number.integer <= 100 = 20',
});

export const paged = type('<t>', {
  items: 't[]',
  total: 'number.integer',
  page: 'number.integer',
  pageSize: 'number.integer',
});

export const OkSchema = type({ ok: 'true' });

// ---------------------------------------------------------------------- user

/**
 * The addresses an account may be used from while the site's IP
 * restriction is on: IPv4 or IPv6 addresses or networks (`10.1.5.0/24`), at
 * most 8; empty for anywhere. The first one's last part is the student's
 * host number, which picks their problem variants.
 */
export const AllowedNetworksSchema = type('string')
  .narrow((text, ctx) => parseNetwork(text) !== null || ctx.mustBe('an IP address or network, like 192.168.222.27'))
  .array()
  .atMostLength(8);

/**
 * The unique handle, shown on scoreboards and lists and used as the
 * profile's address (`/users/:username`). Entered text is trimmed and
 * lowercased; then it must be 2–30 characters of `a–z`, `0–9`, `.` and
 * `_`, with no more than two dots in a row, and not only digits (which
 * would look like an id) or only dots (which a URL path would swallow).
 */
/**
 * A username as administrators may give it (bulk import, the admin user
 * page): 2–30 lowercase letters, digits, dots and underscores, not only
 * dots, at most two dots in a row. All-digit names are allowed, so student
 * numbers can be usernames.
 */
export const AdminUsernameSchema = type('string.trim')
  .to('string.lower')
  .to('2 <= string <= 30')
  .narrow(
    (value, ctx) => /^[a-z0-9._]+$/.test(value) || ctx.mustBe('only lowercase letters, digits, dots and underscores'),
  )
  .narrow((value, ctx) => !value.includes('...') || ctx.mustBe('without more than two dots in a row'))
  .narrow((value, ctx) => !/^\.+$/.test(value) || ctx.mustBe('more than dots'));

/** A username people choose themselves (registration): as above, but not only digits. */
export const UsernameSchema = AdminUsernameSchema.narrow(
  (value, ctx) => !/^[0-9]+$/.test(value) || ctx.mustBe('more than digits'),
);
/** The optional display name, which need not be unique. */
export const NicknameSchema = type('string.trim').to('string <= 30');
/**
 * Whether `value` passes `schema` in full, transformations and narrowing
 * included (ArkType's own `allows` checks only the input before them).
 */
export const accepts = (schema: (value: unknown) => unknown, value: unknown): boolean =>
  !(schema(value) instanceof type.errors);

export const PasswordSchema = type('6 <= string <= 128');
export const EmailSchema = type('string.email <= 64');

export const UserRefSchema = type({
  id: 'number.integer',
  username: 'string',
});

export const SessionUserSchema = UserRefSchema.merge({
  email: 'string',
  level: UserLevelSchema,
  locale: LocalePreferenceSchema,
  theme: ThemePreferenceSchema,
});

export const UserProfileSchema = UserRefSchema.merge({
  level: UserLevelSchema,
  nickname: 'string | null',
  /** Raw Markdown self-introduction (with TeX math). */
  introduction: 'string | null',
  /** The user's own picture, or their Gravatar when none is set. */
  avatarUrl: 'string | null',
  createdAt: TimestampSchema,
  stats: {
    submissions: 'number.integer',
    accepted: 'number.integer',
    solvedProblemIds: 'number.integer[]',
    triedProblemIds: 'number.integer[]',
    /**
     * The newest problem the viewer can see, or a newer one this user has
     * submitted to; the profile's problem grid runs from 1 to this.
     */
    lastProblemId: 'number.integer',
  },
});

export const AdminUserSchema = type({
  id: 'number.integer',
  username: 'string',
  email: 'string',
  level: UserLevelSchema,
  nickname: 'string | null',
  createdAt: TimestampSchema,
  allowedNetworks: 'string[]',
});

export const RegisterInputSchema = type({
  email: EmailSchema,
  username: UsernameSchema,
  password: PasswordSchema,
});

export const LoginInputSchema = type({
  /** E-mail address or username. */
  identifier: '1 <= string <= 64',
  password: '1 <= string <= 128',
});

export const AuthResultSchema = type({
  /** Opaque bearer token; the web server keeps it in an http-only cookie. */
  token: 'string',
  user: SessionUserSchema,
});

/** One place an account is signed in; `id` names it without revealing its token. */
export const SessionSchema = type({
  id: 'string.uuid',
  /** The session making the call. */
  current: 'boolean',
  /** Whether its recorded use is under five minutes old; always true for `current`. */
  active: 'boolean',
  /**
   * `browser` and `system` are null when the client does not say. Those two,
   * `address` and `lastActiveAt` are null for a session not used since the
   * site began recording them.
   */
  browser: 'string | null',
  system: 'string | null',
  address: 'string | null',
  createdAt: TimestampSchema,
  lastActiveAt: TimestampSchema.or('null'),
});
export type Session = typeof SessionSchema.infer;

/** Users edit their own profile; only administrators change usernames. */
export const UpdateProfileInputSchema = type({
  'nickname?': NicknameSchema.or('null'),
  'introduction?': `string <= ${INTRODUCTION_MAX_LENGTH} | null`,
  'avatarUrl?': 'string.url <= 500 | null',
  'locale?': LocalePreferenceSchema,
  'theme?': ThemePreferenceSchema,
});

/** Administrators editing another user's account, without the old password. */
export const AdminUpdateUserInputSchema = type({
  userId: IdSchema,
  'username?': AdminUsernameSchema,
  'nickname?': NicknameSchema.or('null'),
  'newPassword?': PasswordSchema,
  'allowedNetworks?': AllowedNetworksSchema,
});

/** An administrator's bulk account creation: all accounts, or none. */
export const ImportUsersInputSchema = type({
  users: type({
    username: AdminUsernameSchema,
    email: EmailSchema,
    password: PasswordSchema,
    allowedNetworks: AllowedNetworksSchema,
  })
    .array()
    .atMostLength(300),
});

/** `errors` by index into the imported users; when there are any, nothing was created. */
export const ImportUsersResultSchema = type({
  created: 'number.integer',
  errors: type({ index: 'number.integer', message: 'string' }).array(),
});

/** Public site introductions, keyed by the locales the site offers. */
export const IntroductionsSchema = type({
  'en?': `string <= ${INTRODUCTION_MAX_LENGTH}`,
  'zh-TW?': `string <= ${INTRODUCTION_MAX_LENGTH}`,
});
export type Introductions = typeof IntroductionsSchema.infer;

/** Site-wide settings administrators change on the admin page. */
export const SiteSettingsSchema = type({
  /** Accounts with allowed IP addresses may be used only from them. */
  ipRestriction: 'boolean',
  introductions: IntroductionsSchema,
});
export type SiteSettings = typeof SiteSettingsSchema.infer;

export const ChangePasswordInputSchema = type({
  oldPassword: 'string <= 128',
  newPassword: PasswordSchema,
});

// ------------------------------------------------------------------- problem

// Tags are an administrators' index for finding similar problems (exam
// variants); no one but administrators ever sees them, since a tag like "dp" gives away
// the approach.

/** Normalises a tag for storage: trims it, collapses inner whitespace to one space and lowercases it. */
export const normalizeTag = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

export const TAG_MAX_LENGTH = 40;
export const TAGS_PER_PROBLEM = 20;

/** 1–40 characters of any script once normalised; commas separate tags, so none inside one. */
export const TagSchema = type('string')
  .pipe(normalizeTag)
  .to(`1 <= string <= ${TAG_MAX_LENGTH}`)
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
  .narrow((tag, ctx) => !/[,\u0000-\u001f\u007f]/.test(tag) || ctx.mustBe('free of commas and control characters'));

/** Sorted distinct tags, so a problem's list reads the same however it was typed. */
const distinctSorted = (tags: string[]) => [...new Set(tags)].sort();

/** A problem's normalised, deduplicated and sorted tags, at most 20. */
export const ProblemTagsSchema = TagSchema.array()
  .pipe(distinctSorted)
  .to(type('string[]').atMostLength(TAGS_PER_PROBLEM));

/** Normalised, sorted tags from a comma-separated list, without empties or repeats. */
export const splitTags = (text: string): string[] => distinctSorted(text.split(',').map(normalizeTag).filter(Boolean));

export const TagCountSchema = type({
  tag: 'string',
  /** Problems carrying the tag that the administrator may see. */
  problems: 'number.integer',
});

export const ProblemSummarySchema = type({
  id: 'number.integer',
  title: 'string',
  contentAccess: AccessLevelSchema,
  /** Empty unless the viewer is an administrator. */
  tags: 'string[]',
  acceptedUsers: 'number.integer',
  /** Accepted submissions; with `submissions` this gives the AC rate. */
  accepted: 'number.integer',
  submissions: 'number.integer',
  /** Best verdict of the current user on this problem, if any. */
  myVerdict: VerdictSchema.or('null'),
});

export const ProblemSchema = type({
  id: 'number.integer',
  owner: UserRefSchema,
  title: 'string',
  /** Markdown statement. */
  content: 'string',
  /** The attachment shown as the statement instead of `content`, or null for Markdown. */
  statementPdf: 'string | null',
  contentAccess: AccessLevelSchema,
  /** Empty unless the viewer is an administrator. */
  tags: 'string[]',
  submitOpen: 'boolean',
  codeviewAccess: AccessLevelSchema,
  timeLimitMs: 'number.integer',
  memoryLimitKb: 'number.integer',
  scoreMode: ScoreModeSchema,
  subtasks: SubtasksSchema,
  /** Whether outputs are judged by the problem's own checker rather than compared. */
  hasChecker: 'boolean',
  /** Whether the problem is interactive: its checker is an interactor that talks to the program. */
  interactive: 'boolean',
  /** Without a checker: whether output must match exactly, including spaces and line breaks. */
  strictOutput: 'boolean',
  /**
   * Languages the viewer may submit in: all of them, unless a running
   * contest they take part in lists this problem and allows fewer.
   */
  languages: LanguageSchema.array(),
  /** The checker's C++ source; empty unless `canEdit`. */
  checker: 'string',
  testcaseCount: 'number.integer',
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  canEdit: 'boolean',
  canSubmit: 'boolean',
});

export const ProblemTitleSchema = trimmed(1, 200);

export const ProblemUpdateInputSchema = type({
  id: IdSchema,
  'title?': ProblemTitleSchema,
  'content?': `string <= ${STATEMENT_MAX_LENGTH}`,
  /** One of the problem's attachments, or null to show the Markdown statement again. */
  'statementPdf?': AttachmentNameSchema.or('null'),
  'contentAccess?': AccessLevelSchema,
  'tags?': ProblemTagsSchema,
  'submitOpen?': 'boolean',
  'codeviewAccess?': AccessLevelSchema,
  'timeLimitMs?': '100 <= number.integer <= 60000',
  'memoryLimitKb?': '4096 <= number.integer <= 4194304',
  'scoreMode?': ScoreModeSchema,
  'subtasks?': SubtasksSchema,
  'strictOutput?': 'boolean',
  /**
   * Whether the checker source is an interactor, which talks to the program
   * through its standard streams. An interactive problem needs one.
   */
  'interactive?': 'boolean',
  /**
   * C++ source of a checker, normally with testlib.h, to run as
   * `checker <input> <output> <answer>`; empty to compare with the expected
   * output instead.
   */
  'checker?': `string <= ${CODE_MAX_LENGTH}`,
});

/** The contest editor's problem search; see `contract.problem.find`. */
export const ProblemFindInputSchema = type({
  /** Part of a title or tag, or a problem number. */
  'query?': `string <= ${SEARCH_MAX_LENGTH}`,
  /** Without a query: problems sharing tags with these (a slot's problems). */
  'like?': IdSchema.array().atMostLength(50),
});

export const FoundProblemSchema = type({
  id: 'number.integer',
  title: 'string',
  contentAccess: AccessLevelSchema,
  tags: 'string[]',
  /** How many tags it shares with the `like` problems; 0 for a query. */
  shared: 'number.integer',
});

export const TestcaseSchema = type({
  id: 'number.integer',
  /** Zero-based position; testcases run in this order. */
  ordinal: 'number.integer',
  name: 'string',
  inputSize: 'number.integer',
  outputSize: 'number.integer',
});

/** The start of a testdata file (`TESTDATA_PREVIEW_BYTES` at most), as text. */
export const TestdataPreviewSchema = type({
  /** Empty when `binary`. */
  text: 'string',
  /** Whether the file goes on beyond `text`. */
  truncated: 'boolean',
  /** The file is not UTF-8 text (or holds NUL bytes): it can only be downloaded. */
  binary: 'boolean',
});

/** One testcase with the start of its input and of its expected output. */
export const TestcasePreviewSchema = type({
  testcase: TestcaseSchema,
  input: TestdataPreviewSchema,
  output: TestdataPreviewSchema,
});

/** Which file of a testcase: what the program reads, or the expected answer. */
export const TestcaseFileKindSchema = type("'input' | 'output'");

export const AttachmentSchema = type({
  name: 'string',
  size: 'number.integer',
});

export const ProblemStatsSchema = type({
  verdicts: type({ verdict: VerdictSchema, count: 'number.integer' }).array(),
  /** The problem's ranking, one entry per user: their best accepted submission. */
  fastest: type({
    submissionId: 'number.integer',
    user: UserRefSchema,
    timeMs: 'number.integer',
    memoryKb: 'number.integer',
    language: LanguageSchema,
  }).array(),
});

// ---------------------------------------------------------------- submission

export const SubmissionSummarySchema = type({
  id: 'number.integer',
  problem: { id: 'number.integer', title: 'string' },
  user: UserRefSchema,
  language: LanguageSchema,
  verdict: VerdictSchema,
  score: 'number',
  timeMs: 'number.integer',
  memoryKb: 'number.integer',
  createdAt: TimestampSchema,
});

export const TestResultSchema = type({
  testcaseId: 'number.integer',
  ordinal: 'number.integer',
  verdict: VerdictSchema,
  timeMs: 'number.integer',
  memoryKb: 'number.integer',
  /** The checker's awarded fraction, 0..1. */
  score: 'number',
  message: 'string',
});

export const SubmissionSchema = SubmissionSummarySchema.merge({
  /** `null` when the viewer may not read the source code. */
  code: 'string | null',
  compileMessage: 'string',
  comment: 'string',
  results: TestResultSchema.array(),
  judgedAt: TimestampSchema.or('null'),
  /**
   * The problem's current subtasks, with their testcase ordinals resolved,
   * while it is scored by them; `null` when it is scored per testcase.
   */
  subtasks: ResolvedSubtaskSchema.array().or('null'),
  canRejudge: 'boolean',
  /** Whether the viewer may read the problem's testdata, so results can link to their testcases. */
  canInspectTestdata: 'boolean',
});

/** What `submission.watch` streams while a submission is being judged. */
export const SubmissionEventSchema = type({
  /** The submission as `submission.get` returns it: first, and whenever it changes. */
  type: "'snapshot'",
  submission: SubmissionSchema,
}).or({
  /** One testcase the judge has finished; the final results come with a snapshot. */
  type: "'progress'",
  /** Testcases in this run. */
  total: 'number.integer',
  result: TestResultSchema,
});

export const SubmitInputSchema = type({
  problemId: IdSchema,
  language: LanguageSchema,
  code: `1 <= string <= ${CODE_MAX_LENGTH}`,
});

export const SubmissionListInputSchema = PageInputSchema.merge({
  'problemId?': IdSchema,
  /** Only this user's submissions (case-insensitive, as usernames are unique). */
  'username?': `1 <= string <= ${USERNAME_MAX_LENGTH}`,
  'verdict?': VerdictSchema,
  /**
   * Only submissions that count for this contest: to one of its problems,
   * made while it ran (`[startAt, endAt)`), as on its scoreboard.
   */
  'contestId?': IdSchema,
});

// ------------------------------------------------------------------- contest

export const ContestProblemSchema = type({
  problemId: 'number.integer',
  /** Short scoreboard label, e.g. "A". */
  tag: 'string',
  title: 'string',
  state: ContestProblemStateSchema,
  /**
   * Which of its slot's problems this is (from 1), of `variants`. A slot
   * with several problems gives each participant one, by their host
   * number; participants only ever see their own, with `variants` 1.
   */
  variant: 'number.integer',
  variants: 'number.integer',
  /**
   * Whether the viewer may open the problem: participants may while the
   * contest runs; once it ends, a hidden problem is closed to them again.
   */
  canOpen: 'boolean',
});

export const ContestSummarySchema = type({
  id: 'number.integer',
  title: 'string',
  style: ContestStyleSchema,
  startAt: TimestampSchema,
  endAt: TimestampSchema,
  phase: ContestPhaseSchema,
  registerType: RegisterTypeSchema,
  participants: 'number.integer',
});

export const ContestSchema = ContestSummarySchema.merge({
  owner: UserRefSchema,
  description: 'string',
  freezeSec: 'number.integer',
  penaltySec: 'number.integer',
  /** Languages (each with all its variants) participants may submit in; empty when any language is allowed. */
  languages: LanguageFamilySchema.array(),
  /** Whether participants may read the site's copy of cppreference while the contest runs. */
  cppReference: 'boolean',
  /**
   * Seconds participants must wait between two submissions while the
   * contest runs: its own setting, or else the site's default.
   */
  submitCooldownSec: 'number.integer',
  myState: TeamStateSchema,
  canManage: 'boolean',
  /** Whether the viewer may currently see the problem set. */
  canEnter: 'boolean',
  /** Empty unless `canEnter`. */
  problems: ContestProblemSchema.array(),
});

export const ContestProblemInputSchema = type({
  problemId: IdSchema,
  tag: trimmed(1, 8),
  state: ContestProblemStateSchema.default(ContestProblemState.NORMAL),
});

const SubmitCooldownSchema = type(`0 <= number.integer <= ${SUBMIT_COOLDOWN_MAX_SEC}`).or('null');

/** Every editable contest field, without defaults (updates are partial). */
const ContestFieldsSchema = type({
  title: trimmed(1, 200),
  description: 'string <= 50000',
  style: ContestStyleSchema,
  startAt: TimestampSchema,
  endAt: TimestampSchema,
  registerType: RegisterTypeSchema,
  registerPassword: 'string <= 100',
  freezeSec: `0 <= number.integer <= ${86_400 * 30}`,
  penaltySec: '0 <= number.integer <= 86400',
  /**
   * Whole languages (`cpp`, `c`, `java`, `python`) participants may submit in
   * while the contest runs, to its problems; every variant of a listed language
   * counts. Empty allows any. Submissions in other languages are refused and do
   * not count on the scoreboard.
   */
  languages: LanguageFamilySchema.array().atMostLength(64),
  /** Whether participants may read the site's copy of cppreference while the contest runs. */
  cppReference: 'boolean',
  /**
   * Seconds a participant must wait between two submissions that count for
   * the contest while it runs (0 for none); null for the site's default
   * (`SUBMIT_INTERVAL_SEC`). Administrators are never held back.
   */
  submitCooldownSec: SubmitCooldownSchema,
  /**
   * One tag on several problems makes a slot with variants: each
   * participant gets one by their host number (see AllowedNetworksSchema).
   */
  problems: ContestProblemInputSchema.array().atMostLength(52),
});

export const ContestCreateInputSchema = ContestFieldsSchema.merge({
  description: type('string <= 50000').default(''),
  style: ContestStyleSchema.default(ContestStyle.ICPC),
  registerType: RegisterTypeSchema.default(RegisterType.OPEN),
  registerPassword: type('string <= 100').default(''),
  freezeSec: type(`0 <= number.integer <= ${86_400 * 30}`).default(3600),
  penaltySec: type('0 <= number.integer <= 86400').default(1200),
  languages: LanguageFamilySchema.array()
    .atMostLength(64)
    .default(() => []),
  cppReference: type('boolean').default(false),
  submitCooldownSec: SubmitCooldownSchema.default(null),
  problems: ContestProblemInputSchema.array()
    .atMostLength(52)
    .default(() => []),
});

export const ContestUpdateInputSchema = ContestFieldsSchema.partial().merge({ id: IdSchema });

/** Contest settings only administrators may read back. */
export const ContestSettingsSchema = ContestFieldsSchema.merge({ id: 'number.integer' });

export const ParticipantSchema = type({
  user: UserRefSchema,
  state: TeamStateSchema,
  note: 'string',
  registeredAt: TimestampSchema,
});

export const ScoreboardCellSchema = type({
  attempts: 'number.integer',
  accepted: 'boolean',
  /** The first participant to solve the problem. */
  firstBlood: 'boolean',
  score: 'number',
  /** The submission the cell counts (ICPC: accepted; IOI: first to reach its best score), or null. */
  submissionId: 'number.integer | null',
  /** Seconds from the contest start to that submission. */
  solvedSeconds: 'number.integer | null',
});

/**
 * A contest's scoreboard, optionally replayed: as it stood `elapsedSec`
 * seconds after the start, counting only submissions made before then.
 */
export const ScoreboardInputSchema = type({
  id: IdSchema,
  'elapsedSec?': 'number.integer >= 0',
});

export const ScoreboardSchema = type({
  style: ContestStyleSchema,
  /** True when results after the freeze point are withheld from this view. */
  frozen: 'boolean',
  /** One column per slot (tag). */
  problems: type({
    /** The viewer's own problem of the slot, or its first for every other viewer. */
    problemId: 'number.integer',
    /** Every problem of the slot, in order; several when it has variants. */
    problemIds: 'number.integer[]',
    tag: 'string',
    attempts: 'number.integer',
    accepted: 'number.integer',
  }).array(),
  rows: type({
    rank: 'number.integer',
    user: UserRefSchema,
    state: TeamStateSchema,
    solved: 'number.integer',
    /** ICPC penalty in minutes. */
    penalty: 'number.integer',
    /**
     * Tie-breaks, in order: summed seconds from the start to each counted
     * submission; first solves; non-AC attempts; run time and memory of the
     * counted submissions.
     */
    solveSeconds: 'number.integer',
    firstBloods: 'number.integer',
    rejected: 'number.integer',
    runTimeMs: 'number.integer',
    memoryKb: 'number.integer',
    score: 'number',
    /** One cell per entry of `problems`, same order. */
    cells: ScoreboardCellSchema.array(),
  }).array(),
});

// --------------------------------------------------------------------- board

const BoardHeaderSchema = type({
  id: 'number.integer',
  title: 'string',
  startAt: TimestampSchema,
  endAt: TimestampSchema,
});

export const BoardSummarySchema = BoardHeaderSchema.merge({
  users: 'number.integer',
  problems: 'number.integer',
});

export const BoardSchema = BoardHeaderSchema.merge({
  owner: UserRefSchema,
  /** Markdown. */
  announce: 'string',
  allowJoin: 'boolean',
  canManage: 'boolean',
  /** Whether the viewer may add themselves to the board. */
  canJoin: 'boolean',
  /** `title` is null for a problem the viewer may not see: boards are public. */
  problems: type({ problemId: 'number.integer', title: 'string | null', note: 'string' }).array(),
  /** Sorted by total score, best first. */
  rows: type({
    user: UserRefSchema,
    score: 'number',
    accepted: 'number.integer',
    /** One cell per entry of `problems`; `verdict` is null when untried. */
    cells: type({ verdict: VerdictSchema.or('null'), score: 'number' }).array(),
  }).array(),
});

export const BoardCreateInputSchema = type({
  title: trimmed(1, 200),
  announce: 'string <= 30000',
  startAt: TimestampSchema,
  endAt: TimestampSchema,
  allowJoin: 'boolean',
  usernames: AdminUsernameSchema.array().atMostLength(2000),
  problems: type({ problemId: IdSchema, note: type('string <= 100').default('') })
    .array()
    .atMostLength(200),
});
export const BoardUpdateInputSchema = BoardCreateInputSchema.partial().merge({ id: IdSchema });

// --------------------------------------------------------------------- judge

export const JudgeMachineSchema = type({
  id: 'number.integer',
  name: 'string',
  enabled: 'boolean',
  /** Languages the judge reported working toolchains for on its last fetch. */
  languages: LanguageSchema.array(),
  /** Whether the judge polled recently, by the API's clock. */
  online: 'boolean',
  lastSeenAt: TimestampSchema.or('null'),
  createdAt: TimestampSchema,
});

/** What a judge reports about one language variant: the toolchain behind it and the command that compiles it. */
export const JudgeVariantSchema = type({
  language: LanguageSchema,
  'toolchain?': '1 <= string <= 32',
  'version?': '1 <= string <= 64',
  'compile?': type('1 <= string <= 256').array().atMostLength(64),
});
export type JudgeVariant = typeof JudgeVariantSchema.infer;

/** One judge machine as the About page shows it: its state and each variant it can run. */
export const AboutMachineSchema = type({
  name: 'string',
  online: 'boolean',
  lastSeenAt: TimestampSchema,
  variants: JudgeVariantSchema.array(),
});
export type AboutMachine = typeof AboutMachineSchema.infer;

/** A judge machine's unit of work. */
/**
 * What a judge asks `/judge/fetch` for. `features` are what it can run
 * besides plain testcases: `interactive` for an interactive problem's
 * interactor, without which such submissions are never handed out. Features
 * this API does not know are ignored, not refused, so a newer judge still
 * fetches from an older API.
 */
export const JudgeFetchInputSchema = type({
  'languages?': LanguageSchema.array().atMostLength(64),
  'features?': type('0 < string <= 32').array().atMostLength(16),
  'variants?': JudgeVariantSchema.array().atMostLength(64),
  'waitSec?': 'number.integer >= 0',
});

export const JudgeTaskSchema = type({
  submissionId: 'number.integer',
  problemId: 'number.integer',
  language: LanguageSchema,
  code: 'string',
  timeLimitMs: 'number.integer',
  memoryLimitKb: 'number.integer',
  testcases: type({
    id: 'number.integer',
    ordinal: 'number.integer',
    /** Content hashes let the judge cache testdata across tasks. */
    inputSha256: 'string',
    outputSha256: 'string',
  }).array(),
  /** The problem's own checker; null to compare with the expected output. */
  checker: type({
    /** Hash of `source`: the judge caches the compiled checker under it. */
    sha256: 'string',
    source: 'string',
  }).or('null'),
  /**
   * Without a checker: every space and line break must match the expected
   * output (CRLF read as LF), or the verdict is Presentation Error. Otherwise
   * trailing spaces on a line and trailing blank lines do not count.
   */
  strictOutput: 'boolean',
  /**
   * The problem is interactive: its checker is an interactor, which talks to
   * the program through its standard streams; the expected output is unused.
   */
  interactive: 'boolean',
});

export const JudgeTestResultSchema = type({
  testcaseId: 'number.integer',
  verdict: VerdictSchema,
  timeMs: 'number.integer >= 0',
  memoryKb: 'number.integer >= 0',
  score: '0 <= number <= 1',
  message: type('string <= 4096').default(''),
});

/** One finished testcase of an unfinished run; `judge.report` remains the result. */
export const JudgeProgressInputSchema = type({
  submissionId: 'number.integer',
  /** Testcases in this run. */
  total: 'number.integer >= 1',
  result: JudgeTestResultSchema.merge({ ordinal: 'number.integer >= 0' }),
});

export const JudgeReportInputSchema = type({
  submissionId: 'number.integer',
  /** Set to CE / JE when the run never reached the testcases. */
  'verdict?': VerdictSchema,
  compileMessage: type('string <= 65536').default(''),
  results: JudgeTestResultSchema.array().default(() => []),
});
