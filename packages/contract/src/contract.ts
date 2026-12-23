// The ArkType configuration must load before `arktype` itself; a side-effect
// import keeps its place when imports are sorted.
import './arktype-config.js';
import { eventIterator, oc, populateContractRouterPaths } from '@orpc/contract';
import { type } from 'arktype';
import { SEARCH_MAX_LENGTH } from './enums.js';
import * as s from './schemas.js';

/** Errors every procedure may raise; services map domain errors onto these. */
const base = oc.errors({
  BAD_REQUEST: {},
  UNAUTHORIZED: {},
  FORBIDDEN: {},
  NOT_FOUND: {},
  CONFLICT: {},
  /** Too soon after the previous request of its kind (submissions); the message says when to retry. */
  TOO_MANY_REQUESTS: {},
  /** The write queue is down; safe to retry. */
  SERVICE_UNAVAILABLE: {},
});

const byId = type({ id: s.IdSchema });
const byProblem = type({ problemId: s.IdSchema });
/** A testcase of a problem; testcase ids change whenever testdata is uploaded. */
const byTestcase = type({ problemId: s.IdSchema, testcaseId: s.IdSchema });
const created = type({ id: 'number.integer' });

const auth = {
  register: base.input(s.RegisterInputSchema).output(s.AuthResultSchema),
  login: base.input(s.LoginInputSchema).output(s.AuthResultSchema),
  logout: base.output(s.OkSchema),
  /** Resolves the bearer token; `null` for guests. */
  me: base.output(s.SessionUserSchema.or('null')),
  /** Where the caller's account is signed in: the current session first, then the most recently active. */
  listSessions: base.output(s.SessionSchema.array()),
  /** Ends one of the caller's own sessions; an id that names none of them is a success too. */
  endSession: base.input(type({ id: 'string.uuid' })).output(s.OkSchema),
  /** Ends every session of the caller, the current one included. */
  endAllSessions: base.output(s.OkSchema),
};

const user = {
  /** By username, so profile addresses do not reveal how many users there are. */
  get: base.input(type({ username: '1 <= string <= 64' })).output(s.UserProfileSchema),
  updateProfile: base.input(s.UpdateProfileInputSchema).output(s.SessionUserSchema),
  changePassword: base.input(s.ChangePasswordInputSchema).output(s.OkSchema),
};

const problem = {
  /** Tags, for administrators only: `search` also matches them, `tags` keeps problems having all of them. */
  list: base
    .input(
      s.PageInputSchema.merge({
        'search?': `string <= ${SEARCH_MAX_LENGTH}`,
        'tags?': s.TagSchema.array().atMostLength(5),
      }),
    )
    .output(s.paged(s.ProblemSummarySchema)),
  get: base.input(byId).output(s.ProblemSchema),
  create: base.input(type({ title: s.ProblemTitleSchema })).output(created),
  update: base.input(s.ProblemUpdateInputSchema).output(s.OkSchema),
  stats: base.input(byId).output(s.ProblemStatsSchema),
  /** Administrators: every tag on a problem they may see, with how many problems carry it. */
  tags: base.output(s.TagCountSchema.array()),
  /**
   * Administrators: up to 20 problems for the contest editor's search. With
   * `query`, problems whose title or a tag contains it, or whose number it
   * is; otherwise problems sharing tags with `like`, most shared first.
   */
  find: base.input(s.ProblemFindInputSchema).output(s.FoundProblemSchema.array()),

  listTestcases: base.input(byProblem).output(s.TestcaseSchema.array()),
  /** Zip archive of `<name>.in` / `<name>.ans` (or `.out`) pairs; replaces all testcases. */
  uploadTestdata: base
    .input(type({ problemId: s.IdSchema, archive: s.FileSchema }))
    .output(type({ testcases: 'number.integer' })),
  clearTestdata: base.input(byProblem).output(s.OkSchema),
  /** The start of one testcase's input and expected output, to read in the browser. */
  previewTestcase: base.input(byTestcase).output(s.TestcasePreviewSchema),
  /** One whole testcase file. */
  getTestcaseFile: base.input(byTestcase.merge({ kind: s.TestcaseFileKindSchema })).output(s.FileSchema),

  listAttachments: base.input(byProblem).output(s.AttachmentSchema.array()),
  uploadAttachment: base.input(type({ problemId: s.IdSchema, file: s.FileSchema })).output(s.AttachmentSchema),
  deleteAttachment: base.input(type({ problemId: s.IdSchema, name: s.AttachmentNameSchema })).output(s.OkSchema),
  getAttachment: base.input(type({ problemId: s.IdSchema, name: s.AttachmentNameSchema })).output(s.FileSchema),

  /** The whole problem as a `yato/1` zip package; editors only. */
  exportPackage: base.input(byProblem).output(s.FileSchema),
  /**
   * Replaces everything of an existing problem with a package, or creates a
   * new problem owned by the caller when `problemId` is absent (admins only).
   */
  importPackage: base.input(type({ file: s.FileSchema, 'problemId?': s.IdSchema })).output(type({ id: s.IdSchema })),
};

const submission = {
  create: base.input(s.SubmitInputSchema).output(created),
  list: base.input(s.SubmissionListInputSchema).output(s.paged(s.SubmissionSummarySchema)),
  get: base.input(byId).output(s.SubmissionSchema),
  /**
   * Server-sent events about one submission: a snapshot at once, each
   * testcase as a judge finishes it, and a snapshot whenever the stored
   * submission changes. Ends by itself once the submission has a verdict.
   */
  watch: base.input(byId).output(eventIterator(s.SubmissionEventSchema)),
  rejudge: base.input(byId).output(s.OkSchema),
  rejudgeProblem: base.input(byProblem).output(type({ count: 'number.integer' })),
  /** Judges' note on a submission; may also override the verdict by hand. */
  setComment: base
    .input(type({ id: s.IdSchema, comment: 'string <= 2000', 'verdict?': s.VerdictSchema }))
    .output(s.OkSchema),
};

const contest = {
  list: base.input(s.PageInputSchema).output(s.paged(s.ContestSummarySchema)),
  get: base.input(byId).output(s.ContestSchema),
  settings: base.input(byId).output(s.ContestSettingsSchema),
  create: base.input(s.ContestCreateInputSchema).output(created),
  update: base.input(s.ContestUpdateInputSchema).output(s.OkSchema),
  register: base
    .input(type({ id: s.IdSchema, 'password?': 'string <= 100' }))
    .output(type({ state: s.TeamStateSchema })),
  participants: base.input(byId).output(s.ParticipantSchema.array()),
  setParticipant: base
    .input(
      type({
        id: s.IdSchema,
        username: s.AdminUsernameSchema,
        state: s.TeamStateSchema,
        'note?': 'string <= 500',
      }),
    )
    .output(s.OkSchema),
  scoreboard: base.input(s.ScoreboardInputSchema).output(s.ScoreboardSchema),
  /** Refuses unless the caller may read the site's copy of cppreference now; the web server asks before every file. */
  checkReferenceAccess: base.output(s.OkSchema),
};

/** Training scoreboards: progress of a group of users on a problem set. */
const board = {
  list: base.input(s.PageInputSchema).output(s.paged(s.BoardSummarySchema)),
  get: base.input(byId).output(s.BoardSchema),
  create: base.input(s.BoardCreateInputSchema).output(created),
  update: base.input(s.BoardUpdateInputSchema).output(s.OkSchema),
  /** Adds the caller to a board that allows joining. */
  join: base.input(byId).output(s.OkSchema),
};

const admin = {
  listUsers: base
    .input(s.PageInputSchema.merge({ 'search?': `string <= ${SEARCH_MAX_LENGTH}` }))
    .output(s.paged(s.AdminUserSchema)),
  /** One account by username, for its admin page. */
  getUser: base.input(type({ username: 'string <= 64' })).output(s.AdminUserSchema),
  setUserLevel: base.input(type({ userId: s.IdSchema, level: s.UserLevelSchema })).output(s.OkSchema),
  updateUser: base.input(s.AdminUpdateUserInputSchema).output(s.OkSchema),
  listJudges: base.output(s.JudgeMachineSchema.array()),
  /** The plaintext token is returned exactly once. */
  createJudge: base
    .input(type({ name: type('string.trim').to('1 <= string <= 64') }))
    .output(type({ judge: s.JudgeMachineSchema, token: 'string' })),
  setJudgeEnabled: base.input(type({ id: s.IdSchema, enabled: 'boolean' })).output(s.OkSchema),
  deleteJudge: base.input(byId).output(s.OkSchema),
  /** Creates every account, or none when any entry is wrong or already registered. */
  importUsers: base.input(s.ImportUsersInputSchema).output(s.ImportUsersResultSchema),
  siteSettings: base.output(s.SiteSettingsSchema),
  updateSiteSettings: base.input(s.SiteSettingsSchema.partial()).output(s.OkSchema),
  /**
   * Clears the rate-limit counts kept on one account: its failed logins and
   * wrong passwords, from any address. Own account or lower-ranked only.
   */
  resetUserRateLimits: base.input(type({ userId: s.IdSchema })).output(s.OkSchema),
  /** Clears every rate-limit count, those by address included. The site owner only. */
  resetAllRateLimits: base.output(s.OkSchema),
};

/**
 * Protocol spoken by the judge machines (judge/). Authenticated with a judge
 * token (`Authorization: Bearer <token>`), not a user session.
 */
const judge = {
  /**
   * Claims the next waiting submission in one of `languages` (the languages
   * this judge has a working toolchain for), or returns `{ task: null }`.
   * Without `languages`, any submission may be handed out.
   *
   * With `waitSec`, an empty queue does not answer at once: the request is
   * held open until a submission arrives or the seconds are up (long
   * polling; the API holds it 30 s at most). Without it, or with 0, the
   * answer is immediate.
   */
  fetch: base.input(s.JudgeFetchInputSchema).output(type({ task: s.JudgeTaskSchema.or('null') })),
  /** Raw bytes of one testcase file of a submission the judge holds. */
  testdata: base
    .input(type({ submissionId: s.IdSchema, testcaseId: 'number.integer', kind: "'input' | 'output'" }))
    .output(s.FileSchema),
  /**
   * Optional, after each testcase: lets pages watching the submission show
   * it at once. Nothing is stored; a judge may skip it or ignore its failure.
   */
  progress: base.input(s.JudgeProgressInputSchema).output(s.OkSchema),
  report: base.input(s.JudgeReportInputSchema).output(s.OkSchema),
};

/** Public information about the judge capacity this API offers. */
const about = {
  machines: base.output(s.AboutMachineSchema.array().atMostLength(256)),
  introduction: base.output(s.IntroductionsSchema),
};

/**
 * The single source of truth for the HTTP API. Every procedure is exposed as
 * `POST /<namespace>/<name>`; the NestJS controllers implement it with
 * `@orpc/nest` and the web app consumes it through one typed client.
 */
export const contract = populateContractRouterPaths({
  auth,
  user,
  problem,
  submission,
  contest,
  board,
  admin,
  judge,
  about,
});

export type Contract = typeof contract;
