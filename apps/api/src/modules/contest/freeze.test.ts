import { AccessLevel, ContestProblemState, TeamState, UserLevel, Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { type Actor, toActor } from '../../common/actor.js';
import { contestProblems, contests, contestUsers, submissions } from '../../database/schema.js';
import { insertContest, insertProblem, insertSubmission, insertUser, useTestDatabase } from '../../testing/database.js';
import { guest } from '../../testing/fixtures.js';
import { BoardRepository } from '../board/board.repository.js';
import { SubmissionRepository } from '../submission/submission.repository.js';

const db = useTestDatabase();
const repository = () => new SubmissionRepository(db());

// A contest from 09:00 to 12:00 whose last hour is frozen.
const start = new Date('2026-01-01T09:00:00Z');
const end = new Date('2026-01-01T12:00:00Z');
const beforeFreeze = new Date('2026-01-01T10:59:59Z');
const frozenAt = new Date('2026-01-01T11:00:00Z');

interface Setup {
  contest?: Partial<typeof contests.$inferInsert>;
  problemState?: ContestProblemState;
  rivalState?: TeamState;
  submission?: Partial<typeof submissions.$inferInsert>;
}

/** A rival's accepted submission to the contest's problem, by default made during the freeze. */
async function rivalSubmits(setup: Setup = {}) {
  const admin = await insertUser(db(), { level: UserLevel.ADMIN });
  const rival = await insertUser(db());
  const viewer = await insertUser(db());
  const problem = await insertProblem(db(), admin.id, { contentAccess: AccessLevel.OPEN });
  const contest = await insertContest(db(), admin.id, {
    startAt: start,
    endAt: end,
    freezeSec: 3600,
    ...setup.contest,
  });
  await db()
    .insert(contestProblems)
    .values({
      contestId: contest.id,
      problemId: problem.id,
      tag: 'A',
      state: setup.problemState ?? ContestProblemState.NORMAL,
      priority: 0,
    });
  await db()
    .insert(contestUsers)
    .values({ contestId: contest.id, userId: rival.id, state: setup.rivalState ?? TeamState.ACCEPTED });
  const submission = await insertSubmission(db(), {
    problemId: problem.id,
    userId: rival.id,
    verdict: Verdict.AC,
    score: 100,
    createdAt: frozenAt,
    ...setup.submission,
  });
  return { admin: toActor(admin), rival: toActor(rival), viewer: toActor(viewer), problem, submission };
}

describe('the scoreboard freeze', () => {
  it("holds back a participant's submission from other users and guests, also after the contest", async () => {
    const { viewer, submission } = await rivalSubmits();
    expect([
      await repository().heldByFreeze(viewer, submission.id),
      await repository().heldByFreeze(guest, submission.id),
    ]).toEqual([true, true]);
  });

  it('holds back a variant of a language the contest counts', async () => {
    const { viewer, submission } = await rivalSubmits({
      contest: { languages: ['cpp'] },
      submission: { language: 'clang-cpp23' },
    });
    expect(await repository().heldByFreeze(viewer, submission.id)).toBe(true);
  });

  it('shows the author and administrators everything', async () => {
    const { admin, rival, submission } = await rivalSubmits();
    expect([
      await repository().heldByFreeze(rival, submission.id),
      await repository().heldByFreeze(admin, submission.id),
    ]).toEqual([false, false]);
  });

  it.each<[string, Setup]>([
    ['made before the freeze', { submission: { createdAt: beforeFreeze } }],
    ['made after the contest ended', { submission: { createdAt: end } }],
    ['in a contest whose freeze was lifted', { contest: { freezeSec: 0 } }],
    ['by someone who does not take part', { rivalState: TeamState.PENDING }],
    ['to a problem the contest hides', { problemState: ContestProblemState.HIDDEN }],
    [
      'in a language the contest does not count',
      { contest: { languages: ['python'] }, submission: { language: 'cpp' } },
    ],
  ])('leaves alone a submission %s', async (_name, setup) => {
    const { viewer, submission } = await rivalSubmits(setup);
    expect(await repository().heldByFreeze(viewer, submission.id)).toBe(false);
  });

  // Every query that tells one user how another did.
  type Rivalry = Awaited<ReturnType<typeof rivalSubmits>>;
  it.each<[string, (viewer: Actor, it: Rivalry) => Promise<unknown>]>([
    ['list', async (viewer) => (await repository().list(viewer, {}, { page: 1, pageSize: 10 })).total],
    ['countersFor', async (viewer, { problem }) => (await repository().countersFor(viewer, [problem.id])).size],
    ['bestVerdicts', async (viewer, { rival }) => (await repository().bestVerdicts(viewer, rival.id)).size],
    ['totalsOfUser', async (viewer, { rival }) => (await repository().totalsOfUser(viewer, rival.id)).submissions],
    [
      'verdictHistogram',
      async (viewer, { problem }) => (await repository().verdictHistogram(viewer, problem.id)).length,
    ],
    [
      'fastestAccepted',
      async (viewer, { problem }) => (await repository().fastestAccepted(viewer, problem.id, 5)).length,
    ],
    [
      'forScoreboard, of another contest on the same problem',
      async (viewer, { rival, problem }) =>
        (await repository().forScoreboard(viewer, [problem.id], [rival.id], start, end, [])).length,
    ],
    [
      'the training scoreboard',
      async (viewer, { rival, problem }) =>
        (await new BoardRepository(db()).results(viewer, [rival.id], [problem.id], start, end)).length,
    ],
  ])('is honoured by %s', async (_name, count) => {
    const setup = await rivalSubmits();
    expect([await count(setup.viewer, setup), await count(setup.admin, setup)]).toEqual([0, 1]);
  });

  it('ranks a participant by their best submission from before it, except for administrators', async () => {
    const { viewer, admin, rival, problem, submission } = await rivalSubmits({ submission: { timeMs: 1 } });
    const earlier = await insertSubmission(db(), {
      problemId: problem.id,
      userId: rival.id,
      verdict: Verdict.AC,
      timeMs: 9,
      createdAt: beforeFreeze,
    });
    const ranked = async (actor: Actor) =>
      (await repository().fastestAccepted(actor, problem.id, 5)).map((row) => row.id);
    expect([await ranked(viewer), await ranked(admin)]).toEqual([[earlier.id], [submission.id]]);
  });
});
