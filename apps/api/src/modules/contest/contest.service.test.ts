import { ContestProblemState, ContestStyle, Language, RegisterType, TeamState } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { BadRequestError, ConflictError, ForbiddenError, UnauthorizedError } from '../../common/errors.js';
import { config } from '../../config.js';
import { admin, fake, guest, minutesFrom, user } from '../../testing/fixtures.js';
import type { ProblemRepository } from '../problem/problem.repository.js';
import type { SubmissionRepository } from '../submission/submission.repository.js';
import type { UserRepository } from '../user/user.repository.js';
import type { ContestRepository } from './contest.repository.js';
import { ContestService } from './contest.service.js';
import type { LabRepository } from './lab.repository.js';

const now = new Date();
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
  labNetworks: [] as string[],
  ...overrides,
});

function service(
  contest = contestRow(),
  repo: Partial<Record<keyof ContestRepository, unknown>> = {},
  extra = {},
  lab: Partial<Record<keyof LabRepository, unknown>> = {},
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
  const problems = fake<ProblemRepository>({ missingIds: async (ids: number[]) => ids.filter((id) => id > 100) });
  return {
    service: new ContestService(contests, problems, submissions, fake<UserRepository>(extra), fake<LabRepository>(lab)),
    calls,
  };
}

describe('ContestService.register', () => {
  it('accepts open registration immediately', async () => {
    const { service: contests, calls } = service();
    await expect(contests.register(user, 1)).resolves.toEqual({ state: TeamState.ACCEPTED });
    expect(calls.setParticipant).toEqual([[1, user.id, TeamState.ACCEPTED]]);
  });

  it('leaves approval-based registration pending', async () => {
    const { service: contests } = service(contestRow({ registerType: RegisterType.PERMIT_REQUIRED }));
    await expect(contests.register(user, 1)).resolves.toEqual({ state: TeamState.PENDING });
  });

  it('checks the contest password', async () => {
    const { service: contests } = service(contestRow({ registerType: RegisterType.PASSWORD }));
    await expect(contests.register(user, 1, 'guess')).rejects.toThrow(ForbiddenError);
    await expect(contests.register(user, 1, 'swordfish')).resolves.toEqual({ state: TeamState.ACCEPTED });
  });

  it('refuses closed and finished contests, repeat registrations and guests', async () => {
    await expect(service(contestRow({ registerType: RegisterType.CLOSED })).service.register(user, 1)).rejects.toThrow(
      ForbiddenError,
    );
    const ended = contestRow({ startAt: minutesFrom(now, -120), endAt: minutesFrom(now, -60) });
    await expect(service(ended).service.register(user, 1)).rejects.toThrow(ForbiddenError);
    const again = service(contestRow(), { stateOf: async () => TeamState.PENDING }).service;
    await expect(again.register(user, 1)).rejects.toThrow(ConflictError);
    await expect(service().service.register(guest, 1)).rejects.toThrow(UnauthorizedError);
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
    languages: [] as Language[],
    submitCooldownSec: null as number | null,
    labNetworks: [] as string[],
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
    const sameTag = [...input.problems, { problemId: 3, tag: 'A', state: ContestProblemState.NORMAL }];
    await expect(contests.create(admin, { ...input, problems: sameTag })).rejects.toThrow(
      'Several problems share tag A. Lab addresses decide who gets which; add them, or give each problem its own tag.',
    );
    const unknown = [...input.problems, { problemId: 404, tag: 'C', state: ContestProblemState.NORMAL }];
    await expect(contests.create(admin, { ...input, problems: unknown })).rejects.toThrow(/Problem 404 does not exist/);
  });

  it('is for administrators only', async () => {
    await expect(service().service.create(user, input)).rejects.toThrow(ForbiddenError);
  });

  it('lets problems share a tag, as variants, when there are lab addresses', async () => {
    const { service: contests, calls } = service();
    const variants = [...input.problems, { problemId: 3, tag: 'A', state: ContestProblemState.NORMAL }];
    await contests.create(admin, { ...input, labNetworks: ['10.1.5.0/24'], problems: variants });
    expect(calls.create[0]?.[1]).toEqual(variants);
  });

  it('stores lab addresses in their normal form, once each', async () => {
    const { service: contests, calls } = service();
    await contests.create(admin, { ...input, labNetworks: ['10.1.5.7/24', '10.1.6.17', '10.1.5.0/24'] });
    expect(calls.create[0]?.[0]).toMatchObject({ labNetworks: ['10.1.5.0/24', '10.1.6.17/32'] });
  });

  it('stores the allowed languages once each, in menu order; none means any', async () => {
    const { service: contests, calls } = service();
    const languages = [Language.PYTHON3, Language.CPP, Language.PYTHON3];
    await contests.create(admin, { ...input, languages });
    expect(calls.create[0]?.[0]).toMatchObject({ languages: [Language.CPP, Language.PYTHON3] });
    await contests.create(admin, input);
    expect(calls.create[1]?.[0]).toMatchObject({ languages: [] });
  });
});

describe('ContestService.update and variants', () => {
  const shared = [
    { problemId: 1, tag: 'A', state: ContestProblemState.NORMAL, title: 'One' },
    { problemId: 2, tag: 'A', state: ContestProblemState.NORMAL, title: 'Two' },
  ];

  it('refuses to drop the lab addresses of a contest whose problems share a tag', async () => {
    const lab = contestRow({ labNetworks: ['10.1.5.0/24'] });
    const contests = service(lab, { listProblems: async () => shared, update: async () => undefined }).service;
    await expect(contests.update(admin, 1, { labNetworks: [] })).rejects.toThrow(/Several problems share tag A/);
    await expect(contests.update(admin, 1, { title: 'Renamed' })).resolves.toBeUndefined();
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
    await contests.update(admin, 1, { languages: [Language.CPP23, Language.C] });
    expect(updates[0]?.[1]).toEqual({ languages: [Language.C, Language.CPP23] });
    await contests.update(admin, 1, { title: 'Renamed' });
    expect(updates[1]?.[1]).toEqual({ title: 'Renamed' });
  });
});

describe('ContestService.get and settings', () => {
  const restricted = contestRow({ languages: [Language.CPP] });
  const repo = { listParticipants: async () => [], listProblems: async () => [] };

  it('tells everyone, participants or not, which languages the contest allows', async () => {
    await expect(service(restricted, repo).service.get(guest, 1)).resolves.toMatchObject({
      languages: [Language.CPP],
    });
    await expect(service(contestRow(), repo).service.get(user, 1)).resolves.toMatchObject({ languages: [] });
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
    const lab = contestRow({ labNetworks: ['10.1.5.0/24'] });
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

    it('leaves out a slot with variants until the host is known', async () => {
      expect((await as(null).get(user, 1)).problems.map((p) => p.problemId)).toEqual([9]);
    });

    it('shows managers every variant, numbered within its slot', async () => {
      const contest = await as(null).get(admin, 1);
      expect(contest.problems.map((p) => [p.problemId, p.variant, p.variants])).toEqual([
        [12, 1, 2],
        [9, 1, 1],
        [15, 2, 2],
      ]);
    });

    it('tells everyone whether the contest is held in the lab, without the addresses', async () => {
      const contest = await as(null).get(guest, 1);
      expect(contest.lab).toBe(true);
      expect(contest).not.toHaveProperty('labNetworks');
      const anywhere = service(contestRow(), { listParticipants: async () => [] }).service;
      expect((await anywhere.get(guest, 1)).lab).toBe(false);
    });

    it('reads the lab addresses back to administrators', async () => {
      await expect(as(null).settings(admin, 1)).resolves.toMatchObject({ labNetworks: ['10.1.5.0/24'] });
    });
  });

  it('reads the allowed languages back to administrators', async () => {
    await expect(service(restricted, repo).service.settings(admin, 1)).resolves.toMatchObject({
      languages: [Language.CPP],
    });
  });
});

describe('ContestService.scoreboard', () => {
  const problems = [
    { problemId: 1, tag: 'A', state: ContestProblemState.NORMAL, title: 'A' },
    { problemId: 2, tag: 'B', state: ContestProblemState.HIDDEN, title: 'B' },
  ];
  const participants = [
    { userId: user.id, username: 'me', state: TeamState.ACCEPTED, note: '', createdAt: now },
    { userId: 20, username: 'hidden team', state: TeamState.HIDDEN, note: '', createdAt: now },
    { userId: 21, username: 'pending', state: TeamState.PENDING, note: '', createdAt: now },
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
    expect(frozen.calls.forScoreboard[0]?.[3]).toEqual(contest.startAt);

    const managed = boardOf(contest);
    expect((await managed.service.scoreboard(admin, 1)).frozen).toBe(false);
    expect(managed.calls.forScoreboard[0]?.[3]).toEqual(contest.endAt);
  });

  it("links each column to the viewer's own variant, and lists every variant", async () => {
    const variants = [
      { problemId: 12, tag: 'A', state: ContestProblemState.NORMAL, title: 'Even' },
      { problemId: 15, tag: 'A', state: ContestProblemState.NORMAL, title: 'Odd' },
    ];
    const seated = [{ userId: user.id, username: 'me', state: TeamState.ACCEPTED, note: '', host: 37, createdAt: now }];
    const board = (registration: { state: number; host: number | null } | undefined) =>
      service(contestRow({ labNetworks: ['10.1.5.0/24'] }), {
        listProblems: async () => variants,
        listParticipants: async () => seated,
        registrationOf: async () => registration,
      }).service;
    const mine = await board({ state: TeamState.ACCEPTED, host: 37 }).scoreboard(user, 1);
    expect(mine.problems).toMatchObject([{ tag: 'A', problemId: 15, problemIds: [12, 15] }]);
    const theirs = await board(undefined).scoreboard(admin, 1);
    expect(theirs.problems).toMatchObject([{ tag: 'A', problemId: 12, problemIds: [12, 15] }]);
  });

  it("counts only submissions in the contest's allowed languages", async () => {
    const restricted = boardOf(contestRow({ languages: [Language.C, Language.CPP] }));
    await restricted.service.scoreboard(user, 1);
    expect(restricted.calls.forScoreboard[0]?.[4]).toEqual([Language.C, Language.CPP]);
    const open = boardOf();
    await open.service.scoreboard(user, 1);
    expect(open.calls.forScoreboard[0]?.[4]).toEqual([]);
  });
});

describe('ContestService seats and host numbers', () => {
  const lab = contestRow({ labNetworks: ['192.168.222.0/24'] });
  const seen = (minutesAgo: number) => minutesFrom(now, -minutesAgo);
  const participants = [
    { userId: 7, username: 'ken', nickname: 'Ken', state: TeamState.ACCEPTED, note: '', host: 27, createdAt: now },
    { userId: 8, username: 'nora', nickname: null, state: TeamState.ACCEPTED, note: '', host: null, createdAt: now },
  ];
  const sightings = [
    {
      userId: 7,
      username: 'ken',
      nickname: 'Ken',
      address: '192.168.222.27',
      firstSeenAt: seen(50),
      lastSeenAt: seen(20),
    },
    {
      userId: 7,
      username: 'ken',
      nickname: 'Ken',
      address: '192.168.222.31',
      firstSeenAt: seen(19),
      lastSeenAt: seen(0),
    },
    {
      userId: 9,
      username: 'guest42',
      nickname: null,
      address: '192.168.222.45',
      firstSeenAt: seen(5),
      lastSeenAt: seen(1),
    },
  ];
  const seating = () =>
    service(lab, { listParticipants: async () => participants }, {}, { sightings: async () => sightings }).service;

  it('is for administrators only', async () => {
    await expect(seating().seats(user, 1)).rejects.toThrow(ForbiddenError);
  });

  it("gives each participant's seat and sightings, and the accounts seen that are not participants", async () => {
    const map = await seating().seats(admin, 1);
    expect(map).toMatchObject({ labNetworks: ['192.168.222.0/24'], running: true });
    expect(
      map.participants.map((p) => [p.user.username, p.nickname, p.host, p.sightings.map((s) => s.address)]),
    ).toEqual([
      ['ken', 'Ken', 27, ['192.168.222.27', '192.168.222.31']],
      ['nora', null, null, []],
    ]);
    expect(map.others).toEqual([
      {
        user: { id: 9, username: 'guest42' },
        nickname: null,
        sightings: [
          { address: '192.168.222.45', firstSeenAt: seen(5).toISOString(), lastSeenAt: seen(1).toISOString() },
        ],
      },
    ]);
  });

  it("lists participants' host numbers", async () => {
    const list = await seating().participants(admin, 1);
    expect(list.map((p) => p.host)).toEqual([27, null]);
  });

  it('sets or clears a host number, and leaves it alone when not given', async () => {
    const { service: contests, calls } = service(lab, {}, { findById: async () => ({ id: 7 }) });
    await contests.setParticipant(admin, 1, 7, TeamState.ACCEPTED, undefined, 31);
    await contests.setParticipant(admin, 1, 7, TeamState.ACCEPTED, undefined, null);
    await contests.setParticipant(admin, 1, 7, TeamState.ACCEPTED);
    expect(calls.setParticipant.map((args) => args[4])).toEqual([31, null, undefined]);
  });
});
