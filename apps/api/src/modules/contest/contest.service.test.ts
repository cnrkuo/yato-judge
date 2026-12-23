import { Logger } from '@nestjs/common';
import {
  AccessLevel,
  ContestProblemState,
  ContestStyle,
  type LanguageFamily,
  RegisterType,
  TeamState,
} from '@yato/contract';
import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../../common/errors.js';
import { config } from '../../config.js';
import { admin, fake, guest, minutesFrom, root, user } from '../../testing/fixtures.js';
import { MemoryRateLimitStore } from '../../testing/rate-limits.js';
import { AuthLimits } from '../auth/auth-limits.js';
import type { ProblemRepository } from '../problem/problem.repository.js';
import type { SubmissionRepository } from '../submission/submission.repository.js';
import type { UserRepository } from '../user/user.repository.js';
import type { ContestRepository } from './contest.repository.js';
import { ContestService } from './contest.service.js';

const now = new Date();
const HOME = '203.0.113.7';
const contestRow = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  title: 'Weekly',
  style: ContestStyle.ICPC,
  startAt: minutesFrom(now, -60),
  endAt: minutesFrom(now, 60),
  registerType: RegisterType.OPEN,
  registerPassword: 'swordfish',
  freezeSec: 0,
  penaltySec: 1200,
  languages: [] as string[],
  submitCooldownSec: null as number | null,
  cppReference: false,
  ...overrides,
});

function service(
  contest = contestRow(),
  repo: Partial<Record<keyof ContestRepository, unknown>> = {},
  extra = {},
  problemRepo: Partial<Record<keyof ProblemRepository, unknown>> = {},
) {
  const calls: { setParticipant: unknown[][]; create: unknown[][]; forScoreboard: unknown[][] } = {
    setParticipant: [],
    create: [],
    forScoreboard: [],
  };
  const contests = fake<ContestRepository>({
    findById: async () => ({ contest, owner: { id: admin.id, username: admin.username } }),
    stateOf: async () => undefined,
    registrationOf: async () => undefined,
    listProblems: async () => [],
    setParticipant: async (...args: unknown[]) => void calls.setParticipant.push(args),
    create: async (...args: unknown[]) => {
      calls.create.push(args);
      return 9;
    },
    ...repo,
  });
  const submissions = fake<SubmissionRepository>({
    forScoreboard: async (...args: unknown[]) => {
      calls.forScoreboard.push(args);
      return [];
    },
  });
  const problems = fake<ProblemRepository>({
    findByIds: async (ids: number[]) =>
      ids
        .filter((id) => id <= 100)
        .map((id) => ({
          problem: { id, contentAccess: AccessLevel.OPEN },
          owner: { id: admin.id, username: admin.username, level: admin.level },
        })),
    ...problemRepo,
  });
  return {
    service: new ContestService(
      contests,
      problems,
      submissions,
      fake<UserRepository>(extra),
      new AuthLimits(new MemoryRateLimitStore()),
    ),
    calls,
  };
}

describe('ContestService.register', () => {
  it('accepts open registration immediately', async () => {
    const { service: contests, calls } = service();
    await expect(contests.register(user, 1, undefined, HOME)).resolves.toEqual({ state: TeamState.ACCEPTED });
    expect(calls.setParticipant).toEqual([[1, user.id, TeamState.ACCEPTED]]);
  });

  it('leaves approval-based registration pending', async () => {
    const { service: contests } = service(contestRow({ registerType: RegisterType.PERMIT_REQUIRED }));
    await expect(contests.register(user, 1, undefined, HOME)).resolves.toEqual({ state: TeamState.PENDING });
  });

  it('checks the contest password', async () => {
    const { service: contests } = service(contestRow({ registerType: RegisterType.PASSWORD }));
    await expect(contests.register(user, 1, 'guess', HOME)).rejects.toThrow(ForbiddenError);
    await expect(contests.register(user, 1, 'swordfish', HOME)).resolves.toEqual({ state: TeamState.ACCEPTED });
  });

  it('stops listening after too many wrong contest passwords, even to the right one', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service: contests, calls } = service(contestRow({ registerType: RegisterType.PASSWORD }));
    for (let i = 0; i < 10; i++) {
      await expect(contests.register(user, 1, 'guess', HOME)).rejects.toThrow(ForbiddenError);
    }
    await expect(contests.register(user, 1, 'swordfish', HOME)).rejects.toThrow(TooManyRequestsError);
    expect(calls.setParticipant).toEqual([]);
  });

  it('refuses closed and finished contests, repeat registrations and guests', async () => {
    await expect(
      service(contestRow({ registerType: RegisterType.CLOSED })).service.register(user, 1, undefined, HOME),
    ).rejects.toThrow(ForbiddenError);
    const ended = contestRow({ startAt: minutesFrom(now, -120), endAt: minutesFrom(now, -60) });
    await expect(service(ended).service.register(user, 1, undefined, HOME)).rejects.toThrow(ForbiddenError);
    const again = service(contestRow(), { stateOf: async () => TeamState.PENDING }).service;
    await expect(again.register(user, 1, undefined, HOME)).rejects.toThrow(ConflictError);
    await expect(service().service.register(guest, 1, undefined, HOME)).rejects.toThrow(UnauthorizedError);
  });
});

describe('ContestService.create', () => {
  const input = {
    title: 'Cup',
    description: '',
    style: ContestStyle.IOI,
    startAt: '2026-06-01T08:00:00Z',
    endAt: '2026-06-01T13:00:00Z',
    registerType: RegisterType.OPEN,
    registerPassword: '',
    freezeSec: 0,
    penaltySec: 0,
    languages: [] as LanguageFamily[],
    submitCooldownSec: null as number | null,
    cppReference: false,
    problems: [
      { problemId: 1, tag: 'A', state: ContestProblemState.NORMAL },
      { problemId: 2, tag: 'B', state: ContestProblemState.NORMAL },
    ],
  };

  it('stores the window as dates and the creator as owner', async () => {
    const { service: contests, calls } = service();
    await expect(contests.create(admin, input)).resolves.toEqual({ id: 9 });
    expect(calls.create[0]?.[0]).toMatchObject({
      startAt: new Date(input.startAt),
      endAt: new Date(input.endAt),
      ownerId: admin.id,
    });
  });

  it('validates the window and the problem list', async () => {
    const contests = service().service;
    await expect(contests.create(admin, { ...input, endAt: input.startAt })).rejects.toThrow(BadRequestError);
    const twice = [...input.problems, { problemId: 1, tag: 'C', state: ContestProblemState.NORMAL }];
    await expect(contests.create(admin, { ...input, problems: twice })).rejects.toThrow(/only appear once/);
    const unknown = [...input.problems, { problemId: 404, tag: 'C', state: ContestProblemState.NORMAL }];
    await expect(contests.create(admin, { ...input, problems: unknown })).rejects.toThrow(/Problem 404 does not exist/);
  });

  it('is for administrators only', async () => {
    await expect(service().service.create(user, input)).rejects.toThrow(ForbiddenError);
  });

  it('refuses a problem the creator may not see', async () => {
    const { service: contests, calls } = service(
      contestRow(),
      {},
      {},
      {
        findByIds: async () => [{ problem: { id: 7, contentAccess: AccessLevel.HIDDEN }, owner: root }],
      },
    );
    await expect(
      contests.create(admin, { ...input, problems: [{ problemId: 7, tag: 'A', state: ContestProblemState.NORMAL }] }),
    ).rejects.toThrow(new ForbiddenError('You may not add problem 7 to a contest: you cannot see it'));
    expect(calls.create).toEqual([]);
  });

  it('lets administrators list their own hidden problems and ones open to their level', async () => {
    const allowed = [
      {
        problem: { id: 11, contentAccess: AccessLevel.HIDDEN },
        owner: { id: admin.id, username: admin.username, level: admin.level },
      },
      { problem: { id: 12, contentAccess: AccessLevel.ADMIN }, owner: root },
      { problem: { id: 13, contentAccess: AccessLevel.OPEN }, owner: root },
    ];
    const { service: contests, calls } = service(
      contestRow(),
      {},
      {},
      {
        findByIds: async (ids: number[]) => allowed.filter((row) => ids.includes(row.problem.id)),
      },
    );
    const problems = [11, 12, 13].map((problemId) => ({
      problemId,
      tag: 'A',
      state: ContestProblemState.NORMAL,
    }));
    await expect(contests.create(admin, { ...input, problems })).resolves.toEqual({ id: 9 });
    expect(calls.create[0]?.[1]).toEqual(problems);
  });

  it('lets problems share a tag, as variants of one slot', async () => {
    const { service: contests, calls } = service();
    const variants = [...input.problems, { problemId: 3, tag: 'A', state: ContestProblemState.NORMAL }];
    await contests.create(admin, { ...input, problems: variants });
    expect(calls.create[0]?.[1]).toEqual(variants);
  });

  it('ContestService_create_StoresLanguagesOnceInCatalogOrder', async () => {
    const { service: contests, calls } = service();
    await contests.create(admin, { ...input, languages: ['python', 'cpp', 'python'] });
    expect(calls.create[0]?.[0]).toMatchObject({ languages: ['cpp', 'python'] });
  });

  it('ContestService_create_WithoutLanguages_StoresNone', async () => {
    const { service: contests, calls } = service();
    await contests.create(admin, input);
    expect(calls.create[0]?.[0]).toMatchObject({ languages: [] });
  });
});

describe('ContestService.update', () => {
  const updates: unknown[][] = [];
  const contests = service(contestRow(), { update: async (...args: unknown[]) => void updates.push(args) }).service;

  it('stores the submission cooldown: seconds, 0 for none, or null for the site default', async () => {
    for (const submitCooldownSec of [30, 0, null]) {
      updates.length = 0;
      await contests.update(admin, 1, { submitCooldownSec });
      expect(updates[0]?.[1]).toEqual({ submitCooldownSec });
    }
  });

  it('changes the allowed languages only when given', async () => {
    updates.length = 0;
    await contests.update(admin, 1, { languages: ['c', 'cpp'] });
    expect(updates[0]?.[1]).toEqual({ languages: ['cpp', 'c'] });
    await contests.update(admin, 1, { title: 'Renamed' });
    expect(updates[1]?.[1]).toEqual({ title: 'Renamed' });
  });

  it('refuses adding a problem the editor may not see', async () => {
    const calls: unknown[][] = [];
    const contests = service(
      contestRow(),
      { update: async (...args: unknown[]) => void calls.push(args) },
      {},
      { findByIds: async () => [{ problem: { id: 7, contentAccess: AccessLevel.HIDDEN }, owner: root }] },
    ).service;
    await expect(
      contests.update(admin, 1, { problems: [{ problemId: 7, tag: 'A', state: ContestProblemState.NORMAL }] }),
    ).rejects.toThrow('You may not add problem 7 to a contest: you cannot see it');
    expect(calls).toEqual([]);
  });

  it('keeps a hidden problem another administrator listed when the list is saved back', async () => {
    const calls: unknown[][] = [];
    const listed = {
      problemId: 7,
      tag: 'A',
      state: ContestProblemState.NORMAL,
      title: 'Hidden',
      contentAccess: AccessLevel.HIDDEN,
      ownerId: root.id,
      ownerLevel: root.level,
    };
    const contests = service(
      contestRow(),
      { listProblems: async () => [listed], update: async (...args: unknown[]) => void calls.push(args) },
      {},
      {
        findByIds: async (ids: number[]) =>
          [7, 8]
            .filter((id) => ids.includes(id))
            .map((id) =>
              id === 7
                ? { problem: { id, contentAccess: AccessLevel.HIDDEN }, owner: root }
                : {
                    problem: { id, contentAccess: AccessLevel.HIDDEN },
                    owner: { id: admin.id, username: admin.username, level: admin.level },
                  },
            ),
      },
    ).service;
    const problems = [
      { problemId: 7, tag: 'B', state: ContestProblemState.NORMAL },
      { problemId: 8, tag: 'C', state: ContestProblemState.NORMAL },
    ];
    await expect(contests.update(admin, 1, { problems })).resolves.toBeUndefined();
    expect(calls[0]?.[2]).toEqual(problems);
  });
});

describe('ContestService.get and settings', () => {
  const restricted = contestRow({ languages: ['cpp'] });
  const repo = { listParticipants: async () => [], listProblems: async () => [] };

  it('tells everyone, participants or not, which languages the contest allows', async () => {
    await expect(service(restricted, repo).service.get(guest, 1)).resolves.toMatchObject({
      languages: ['cpp'],
    });
    await expect(service(contestRow(), repo).service.get(user, 1)).resolves.toMatchObject({ languages: [] });
  });

  it('tells everyone whether the contest allows the C++ reference', async () => {
    const open = contestRow({ cppReference: true });
    await expect(service(open, repo).service.get(guest, 1)).resolves.toMatchObject({ cppReference: true });
    await expect(service(open, repo).service.settings(admin, 1)).resolves.toMatchObject({ cppReference: true });
    await expect(service(contestRow(), repo).service.get(user, 1)).resolves.toMatchObject({ cppReference: false });
  });

  it("shows participants the cooldown in force; managers' settings keep the contest's own", async () => {
    const own = contestRow({ submitCooldownSec: 120 });
    await expect(service(own, repo).service.get(user, 1)).resolves.toMatchObject({ submitCooldownSec: 120 });
    await expect(service(contestRow({ submitCooldownSec: 0 }), repo).service.get(user, 1)).resolves.toMatchObject({
      submitCooldownSec: 0,
    });
    await expect(service(contestRow(), repo).service.get(user, 1)).resolves.toMatchObject({
      submitCooldownSec: config.submitIntervalSec,
    });
    await expect(service(contestRow(), repo).service.settings(admin, 1)).resolves.toMatchObject({
      submitCooldownSec: null,
    });
  });

  describe('with variants', () => {
    const lab = contestRow();
    const problems = [
      { problemId: 12, tag: 'A', state: ContestProblemState.NORMAL, title: 'Even' },
      { problemId: 9, tag: 'B', state: ContestProblemState.NORMAL, title: 'Only' },
      { problemId: 15, tag: 'A', state: ContestProblemState.NORMAL, title: 'Odd' },
    ];
    const as = (host: number | null) =>
      service(lab, {
        listParticipants: async () => [],
        listProblems: async () => problems,
        registrationOf: async () => ({ state: TeamState.ACCEPTED, host }),
      }).service;

    it("shows a participant one problem per slot: their host's variant", async () => {
      const contest = await as(37).get(user, 1);
      expect(contest.problems.map((p) => [p.tag, p.problemId, p.variant, p.variants])).toEqual([
        ['A', 15, 1, 1],
        ['B', 9, 1, 1],
      ]);
      expect((await as(36).get(user, 1)).problems.map((p) => p.problemId)).toEqual([12, 9]);
    });

    it('gives a participant without an allowed IP the first variant of each slot', async () => {
      expect((await as(null).get(user, 1)).problems.map((p) => p.problemId)).toEqual([12, 9]);
    });

    it('shows managers every variant, numbered within its slot', async () => {
      const contest = await as(null).get(admin, 1);
      expect(contest.problems.map((p) => [p.problemId, p.variant, p.variants])).toEqual([
        [12, 1, 2],
        [9, 1, 1],
        [15, 2, 2],
      ]);
    });
  });

  describe('which problems can be opened', () => {
    const rows = [
      { problemId: 1, tag: 'A', state: ContestProblemState.NORMAL, title: 'Hidden', contentAccess: AccessLevel.HIDDEN },
      { problemId: 2, tag: 'B', state: ContestProblemState.NORMAL, title: 'Open', contentAccess: AccessLevel.OPEN },
      { problemId: 3, tag: 'C', state: ContestProblemState.NORMAL, title: 'Staff', contentAccess: AccessLevel.ADMIN },
    ].map((row) => ({ ...row, ownerId: root.id, ownerLevel: root.level }));
    const as = (contest: ReturnType<typeof contestRow>) =>
      service(contest, {
        listParticipants: async () => [],
        listProblems: async () => rows,
        registrationOf: async () => ({ state: TeamState.ACCEPTED, host: null }),
      }).service;
    const ended = contestRow({ startAt: minutesFrom(now, -120), endAt: minutesFrom(now, -60) });
    const canOpen = async (contest: ReturnType<typeof contestRow>, actor = user) =>
      (await as(contest).get(actor, 1)).problems.map((p) => [p.problemId, p.canOpen]);

    it('lets participants open every problem while the contest runs', async () => {
      expect(await canOpen(contestRow())).toEqual([
        [1, true],
        [2, true],
        [3, true],
      ]);
    });

    it('after it ends, lets them open only what they could read anyway', async () => {
      expect(await canOpen(ended)).toEqual([
        [1, false],
        [2, true],
        [3, false],
      ]);
    });

    it('lets managers open what their own level allows', async () => {
      expect(await canOpen(ended, admin)).toEqual([
        [1, false],
        [2, true],
        [3, true],
      ]);
    });
  });

  it('reads the allowed languages back to administrators', async () => {
    await expect(service(restricted, repo).service.settings(admin, 1)).resolves.toMatchObject({
      languages: ['cpp'],
    });
  });
});

describe('ContestService.checkReferenceAccess', () => {
  const when = (allowed: boolean) => service(undefined, { referenceAllowed: async () => allowed }).service;

  it('asks guests to log in', async () => {
    await expect(when(true).checkReferenceAccess(guest)).rejects.toThrow(UnauthorizedError);
  });

  it('lets administrators read at any time', async () => {
    await expect(when(false).checkReferenceAccess(admin)).resolves.toBeUndefined();
  });

  it('lets a user read while a contest of theirs allows it', async () => {
    await expect(when(true).checkReferenceAccess(user)).resolves.toBeUndefined();
  });

  it('refuses any other user, with a reason the web can translate', async () => {
    const refusal = await when(false)
      .checkReferenceAccess(user)
      .catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(ForbiddenError);
    expect((refusal as ForbiddenError).detail).toEqual({ key: 'contest_reference_closed', params: {} });
  });
});

describe('ContestService.scoreboard', () => {
  const problems = [
    { problemId: 1, tag: 'A', state: ContestProblemState.NORMAL, title: 'A' },
    { problemId: 2, tag: 'B', state: ContestProblemState.HIDDEN, title: 'B' },
  ];
  const participants = [
    { userId: user.id, username: 'me', state: TeamState.ACCEPTED, note: '', allowedNetworks: [], createdAt: now },
    { userId: 20, username: 'hidden team', state: TeamState.HIDDEN, note: '', allowedNetworks: [], createdAt: now },
    { userId: 21, username: 'pending', state: TeamState.PENDING, note: '', allowedNetworks: [], createdAt: now },
  ];
  const boardOf = (contest = contestRow()) =>
    service(contest, { listProblems: async () => problems, listParticipants: async () => participants });

  it('opens when the contest starts, earlier only for administrators', async () => {
    const upcoming = contestRow({ startAt: minutesFrom(now, 30), endAt: minutesFrom(now, 90) });
    await expect(boardOf(upcoming).service.scoreboard(user, 1)).rejects.toThrow(ForbiddenError);
    await expect(boardOf(upcoming).service.scoreboard(admin, 1)).resolves.toBeDefined();
  });

  it('lists visible problems and participating teams; hidden teams only for managers', async () => {
    const forUser = await boardOf().service.scoreboard(user, 1);
    expect(forUser.problems.map((p) => p.tag)).toEqual(['A']);
    expect(forUser.rows.map((r) => r.user.username)).toEqual(['me']);
    const forAdmin = await boardOf().service.scoreboard(admin, 1);
    expect(forAdmin.rows.map((r) => r.user.username).sort()).toEqual(['hidden team', 'me']);
  });

  it('freezes the board for everyone but managers during the last freezeSec seconds', async () => {
    const contest = contestRow({ freezeSec: 2 * 3600 });
    const frozen = boardOf(contest);
    expect((await frozen.service.scoreboard(user, 1)).frozen).toBe(true);
    // Only submissions before the freeze count.
    expect(frozen.calls.forScoreboard[0]?.[4]).toEqual(contest.startAt);

    const managed = boardOf(contest);
    expect((await managed.service.scoreboard(admin, 1)).frozen).toBe(false);
    expect(managed.calls.forScoreboard[0]?.[4]).toEqual(contest.endAt);
  });

  it("links each column to the viewer's own variant, and lists every variant", async () => {
    const variants = [
      { problemId: 12, tag: 'A', state: ContestProblemState.NORMAL, title: 'Even' },
      { problemId: 15, tag: 'A', state: ContestProblemState.NORMAL, title: 'Odd' },
    ];
    const seated = [
      {
        userId: user.id,
        username: 'me',
        state: TeamState.ACCEPTED,
        note: '',
        allowedNetworks: ['192.168.222.37/32'],
        createdAt: now,
      },
    ];
    const board = (registration: { state: number; host: number | null } | undefined) =>
      service(contestRow(), {
        listProblems: async () => variants,
        listParticipants: async () => seated,
        registrationOf: async () => registration,
      }).service;
    const mine = await board({ state: TeamState.ACCEPTED, host: 37 }).scoreboard(user, 1);
    expect(mine.problems).toMatchObject([{ tag: 'A', problemId: 15, problemIds: [12, 15] }]);
    const theirs = await board(undefined).scoreboard(admin, 1);
    expect(theirs.problems).toMatchObject([{ tag: 'A', problemId: 12, problemIds: [12, 15] }]);
  });

  it('ContestService_scoreboard_AtAnElapsedTime_CountsOnlySubmissionsBeforeIt', async () => {
    const contest = contestRow();
    const replay = boardOf(contest);
    await replay.service.scoreboard(user, 1, 600);
    expect(replay.calls.forScoreboard[0]?.[4]).toEqual(minutesFrom(contest.startAt, 10));
  });

  it('ContestService_scoreboard_ElapsedPastTheEnd_CountsUpToTheEnd', async () => {
    const contest = contestRow({ startAt: minutesFrom(now, -120), endAt: minutesFrom(now, -60) });
    const replay = boardOf(contest);
    await replay.service.scoreboard(user, 1, 4 * 3600);
    expect(replay.calls.forScoreboard[0]?.[4]).toEqual(contest.endAt);
  });

  it('ContestService_scoreboard_ElapsedPastTheFreeze_StillStopsAtTheFreeze', async () => {
    const contest = contestRow({ freezeSec: 90 * 60 });
    const replay = boardOf(contest);
    await replay.service.scoreboard(user, 1, 50 * 60);
    expect(replay.calls.forScoreboard[0]?.[4]).toEqual(minutesFrom(contest.startAt, 30));
  });

  it('ContestService_scoreboard_ElapsedBeforeTheFreeze_IsNotFrozen', async () => {
    const replay = boardOf(contestRow({ freezeSec: 90 * 60 }));
    expect((await replay.service.scoreboard(user, 1, 10 * 60)).frozen).toBe(false);
  });

  it("counts only submissions in the contest's allowed languages", async () => {
    const restricted = boardOf(contestRow({ languages: ['c', 'cpp'] }));
    await restricted.service.scoreboard(user, 1);
    expect(restricted.calls.forScoreboard[0]?.[5]).toEqual(['c', 'cpp']);
    const open = boardOf();
    await open.service.scoreboard(user, 1);
    expect(open.calls.forScoreboard[0]?.[5]).toEqual([]);
  });
});

describe('ContestService.setParticipant', () => {
  const known = {
    findByUsername: async (username: string) => (username.toLowerCase() === 'ann' ? { id: user.id } : undefined),
  };

  it("finds the participant by username and stores an administrator's decision with its note", async () => {
    const { service: contests, calls } = service(contestRow(), {}, known);
    await contests.setParticipant(admin, 1, 'Ann', TeamState.ACCEPTED, 'Room 3');
    expect(calls.setParticipant).toEqual([[1, user.id, TeamState.ACCEPTED, 'Room 3']]);
  });

  it('refuses "not registered" as a state', async () => {
    const { service: contests } = service(contestRow(), {}, known);
    await expect(contests.setParticipant(admin, 1, 'ann', TeamState.NOT_REGISTERED)).rejects.toThrow(BadRequestError);
  });

  it('reports an unknown username', async () => {
    const { service: contests } = service(contestRow(), {}, known);
    await expect(contests.setParticipant(admin, 1, 'ghost', TeamState.ACCEPTED)).rejects.toThrow(NotFoundError);
  });
});
