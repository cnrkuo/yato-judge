import { AccessLevel, UserLevel, Verdict } from '@yato/contract';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { toActor } from '../../common/actor.js';
import { submissions, users } from '../../database/schema.js';
import { insertProblem, insertSubmission, insertUser, useTestDatabase } from '../../testing/database.js';
import { guest, minutesFrom } from '../../testing/fixtures.js';
import { SubmissionRepository } from './submission.repository.js';

const db = useTestDatabase();
const repository = () => new SubmissionRepository(db());

const page = { page: 1, pageSize: 50 };
const noon = new Date('2026-12-01T12:00:00Z');
const lastSubmittedAt = async (userId: number) =>
  (await db().select({ at: users.lastSubmittedAt }).from(users).where(eq(users.id, userId)))[0]?.at;

/** An author with a problem anyone may read. */
async function authorWithProblem() {
  const author = await insertUser(db());
  const problem = await insertProblem(db(), author.id);
  return { author, problem };
}

describe('SubmissionRepository.reserveId', () => {
  it('hands out ids that the queued insert later fills in', async () => {
    const { author, problem } = await authorWithProblem();
    const id = await repository().reserveId();
    await repository().insert({
      id,
      problemId: problem.id,
      userId: author.id,
      language: 'cpp',
      code: 'x',
      createdAt: noon,
    });
    expect(await repository().reserveId()).toBe(id + 1);
  });
});

describe('SubmissionRepository.insert', () => {
  it('ignores a redelivered insert of the same submission', async () => {
    const { author, problem } = await authorWithProblem();
    const row = { id: 7, problemId: problem.id, userId: author.id, language: 'cpp', createdAt: noon };
    await repository().insert({ ...row, code: 'first' });
    await repository().insert({ ...row, code: 'again' });
    expect((await repository().findById(7))?.code).toBe('first');
  });
});

describe('SubmissionRepository.takeSubmitSlot', () => {
  it('lets the first submission through with nothing before it', async () => {
    const author = await insertUser(db());
    expect(await repository().takeSubmitSlot(author.id, noon, 10_000)).toEqual({
      taken: true,
      slot: noon,
      previous: null,
    });
  });

  it('refuses a second submission within the interval, saying when the last one was', async () => {
    const author = await insertUser(db(), { lastSubmittedAt: noon });
    expect(await repository().takeSubmitSlot(author.id, new Date(noon.getTime() + 5000), 10_000)).toEqual({
      taken: false,
      previous: noon,
    });
  });

  it('lets a submission through once the interval has passed', async () => {
    const author = await insertUser(db(), { lastSubmittedAt: noon });
    const later = new Date(noon.getTime() + 10_000);
    expect(await repository().takeSubmitSlot(author.id, later, 10_000)).toEqual({
      taken: true,
      slot: later,
      previous: noon,
    });
  });

  it('gives submissions in the same millisecond different slots when there is no interval', async () => {
    const author = await insertUser(db(), { lastSubmittedAt: noon });
    const taken = await repository().takeSubmitSlot(author.id, noon, 0);
    expect(taken).toEqual({ taken: true, slot: new Date(noon.getTime() + 1), previous: noon });
  });

  it('lets submissions of an unknown account through', async () => {
    expect(await repository().takeSubmitSlot(99, noon, 10_000)).toEqual({ taken: true, slot: noon, previous: null });
  });
});

describe('SubmissionRepository.releaseSubmitSlot', () => {
  it('restores the time before the reservation', async () => {
    const author = await insertUser(db(), { lastSubmittedAt: noon });
    const later = new Date(noon.getTime() + 60_000);
    await repository().takeSubmitSlot(author.id, later, 10_000);
    await repository().releaseSubmitSlot(author.id, later, noon);
    expect(await lastSubmittedAt(author.id)).toEqual(noon);
  });

  it('keeps a later reservation that replaced it', async () => {
    const author = await insertUser(db());
    const first = new Date(noon.getTime() + 60_000);
    const second = new Date(noon.getTime() + 120_000);
    await repository().takeSubmitSlot(author.id, first, 10_000);
    await repository().takeSubmitSlot(author.id, second, 10_000);
    await repository().releaseSubmitSlot(author.id, first, null);
    expect(await lastSubmittedAt(author.id)).toEqual(second);
  });
});

describe('SubmissionRepository.list', () => {
  it("shows a viewer their own submissions to a problem they may not read, but not others'", async () => {
    const admin = await insertUser(db(), { level: UserLevel.ADMIN });
    const hidden = await insertProblem(db(), admin.id, { contentAccess: AccessLevel.HIDDEN });
    const viewer = await insertUser(db());
    const other = await insertUser(db());
    const own = await insertSubmission(db(), { problemId: hidden.id, userId: viewer.id });
    await insertSubmission(db(), { problemId: hidden.id, userId: other.id });

    const { rows, total } = await repository().list(toActor(viewer), {}, page);
    expect({ ids: rows.map((row) => row.id), total }).toEqual({ ids: [own.id], total: 1 });
  });

  it('shows guests the submissions to open problems', async () => {
    const { author, problem } = await authorWithProblem();
    const submission = await insertSubmission(db(), { problemId: problem.id, userId: author.id });
    const { rows } = await repository().list(guest, {}, page);
    expect(rows.map((row) => row.id)).toEqual([submission.id]);
  });

  it('lists the newest first, with the problem title and the author', async () => {
    const { author, problem } = await authorWithProblem();
    await insertSubmission(db(), { problemId: problem.id, userId: author.id });
    const newest = await insertSubmission(db(), { problemId: problem.id, userId: author.id });
    const { rows } = await repository().list(guest, {}, page);
    expect(rows[0]).toMatchObject({ id: newest.id, problemTitle: problem.title, username: author.username });
  });

  it('finds an author by username without regard to case', async () => {
    const { problem } = await authorWithProblem();
    const alice = await insertUser(db(), { username: 'Alice' });
    const bob = await insertUser(db(), { username: 'bob' });
    const hers = await insertSubmission(db(), { problemId: problem.id, userId: alice.id });
    await insertSubmission(db(), { problemId: problem.id, userId: bob.id });
    const { rows } = await repository().list(guest, { username: 'ALICE' }, page);
    expect(rows.map((row) => row.id)).toEqual([hers.id]);
  });

  it('keeps only the submissions to one problem, or with one verdict', async () => {
    const { author, problem } = await authorWithProblem();
    const other = await insertProblem(db(), author.id);
    const wrong = await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.WA });
    const right = await insertSubmission(db(), { problemId: other.id, userId: author.id, verdict: Verdict.AC });
    const toProblem = await repository().list(guest, { problemId: problem.id }, page);
    const accepted = await repository().list(guest, { verdict: Verdict.AC }, page);
    expect([toProblem, accepted].map(({ rows, total }) => [rows.map((row) => row.id), total])).toEqual([
      [[wrong.id], 1],
      [[right.id], 1],
    ]);
  });

  it('keeps only the submissions that count for a contest: its problems, its window and its languages', async () => {
    const { author, problem } = await authorWithProblem();
    const elsewhere = await insertProblem(db(), author.id);
    const within = { problemIds: [problem.id], from: noon, to: minutesFrom(noon, 60), languages: ['cpp' as const] };
    const counted = await insertSubmission(db(), {
      problemId: problem.id,
      userId: author.id,
      createdAt: noon,
      language: 'cpp',
    });
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: minutesFrom(noon, 60) });
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: noon, language: 'py3' });
    await insertSubmission(db(), { problemId: elsewhere.id, userId: author.id, createdAt: noon });

    const { rows } = await repository().list(guest, { within }, page);
    expect(rows.map((row) => row.id)).toEqual([counted.id]);
  });

  it('finds nothing for a contest without problems', async () => {
    const { author, problem } = await authorWithProblem();
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: noon });
    const within = { problemIds: [], from: noon, to: minutesFrom(noon, 60), languages: [] };
    expect((await repository().list(guest, { within }, page)).total).toBe(0);
  });

  it('counts every match while returning one page', async () => {
    const { author, problem } = await authorWithProblem();
    for (let i = 0; i < 3; i++) await insertSubmission(db(), { problemId: problem.id, userId: author.id });
    const { rows, total } = await repository().list(guest, {}, { page: 2, pageSize: 2 });
    expect({ rows: rows.length, total }).toEqual({ rows: 1, total: 3 });
  });
});

describe('SubmissionRepository judge claims', () => {
  async function waiting(row: Partial<typeof submissions.$inferInsert> = {}) {
    const { author, problem } = await authorWithProblem();
    return insertSubmission(db(), { problemId: problem.id, userId: author.id, ...row });
  }

  it('claims a waiting submission for a judge', async () => {
    const submission = await waiting();
    expect(await repository().claim(submission.id, 4)).toMatchObject({ verdict: Verdict.JUDGING, judgeId: 4 });
  });

  it('never claims a submission twice', async () => {
    const submission = await waiting();
    await repository().claim(submission.id, 4);
    expect(await repository().claim(submission.id, 5)).toBeUndefined();
  });

  it('claims only in the languages the judge offers', async () => {
    const submission = await waiting({ language: 'py3' });
    expect(await repository().claim(submission.id, 4, ['c', 'cpp'])).toBeUndefined();
  });

  it('tells the language of a waiting submission, and nothing once it is claimed', async () => {
    const submission = await waiting({ language: 'py3' });
    const before = await repository().waitingLanguage(submission.id);
    await repository().claim(submission.id, 4);
    expect([before, await repository().waitingLanguage(submission.id)]).toEqual(['py3', undefined]);
  });

  it('hands a claim back only for the judge that holds it', async () => {
    const submission = await waiting();
    await repository().claim(submission.id, 4);
    expect([await repository().release(submission.id, 5), await repository().release(submission.id, 4)]).toEqual([
      false,
      true,
    ]);
  });

  it('stores a result only from the judge that holds the claim', async () => {
    const submission = await waiting();
    await repository().claim(submission.id, 4);
    const result = { verdict: Verdict.AC, score: 100, timeMs: 3, memoryKb: 900, compileMessage: '', results: [] };
    expect(await repository().saveResult(submission.id, 5, result)).toBe(false);
    expect(await repository().saveResult(submission.id, 4, result)).toBe(true);
  });

  it('puts back only the claims that started before the cutoff', async () => {
    const stale = await waiting({ verdict: Verdict.JUDGING, judgeId: 4, judgeStartedAt: noon });
    await waiting({ verdict: Verdict.JUDGING, judgeId: 4, judgeStartedAt: minutesFrom(noon, 10) });
    expect(await repository().releaseStale(minutesFrom(noon, 5))).toEqual([stale.id]);
  });

  it('lists submissions waiting since before a time, oldest first, up to a limit', async () => {
    const first = await waiting({ createdAt: noon });
    const second = await waiting({ createdAt: noon });
    await waiting({ createdAt: noon });
    await waiting({ createdAt: minutesFrom(noon, 10) });
    await waiting({ createdAt: noon, verdict: Verdict.AC });
    expect(await repository().waitingIds(minutesFrom(noon, 5), 2)).toEqual([first.id, second.id]);
  });
});

describe('SubmissionRepository.requeue', () => {
  it('resets every submission of a problem to waiting, forgetting the old result, and returns their ids in order', async () => {
    const { author, problem } = await authorWithProblem();
    const judged = { verdict: Verdict.WA, score: 50, compileMessage: 'warning', judgeId: 4 };
    const a = await insertSubmission(db(), { problemId: problem.id, userId: author.id, ...judged });
    const b = await insertSubmission(db(), { problemId: problem.id, userId: author.id, ...judged });

    expect(await repository().requeue({ problemId: problem.id })).toEqual([a.id, b.id]);
    expect(await repository().findById(a.id)).toMatchObject({
      verdict: Verdict.Q,
      score: 0,
      compileMessage: '',
      judgeId: null,
    });
  });
});

describe('SubmissionRepository.review', () => {
  it('stores a comment without touching the verdict', async () => {
    const { author, problem } = await authorWithProblem();
    const submission = await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.WA });
    await repository().review(submission.id, 'Nice try');
    expect(await repository().findById(submission.id)).toMatchObject({ comment: 'Nice try', verdict: Verdict.WA });
  });

  it('overrides the verdict when one is picked, marking it judged', async () => {
    const { author, problem } = await authorWithProblem();
    const submission = await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.WA });
    await repository().review(submission.id, '', Verdict.AC);
    const row = await repository().findById(submission.id);
    expect({ verdict: row?.verdict, judged: row?.judgedAt instanceof Date }).toEqual({
      verdict: Verdict.AC,
      judged: true,
    });
  });
});

describe('SubmissionRepository statistics', () => {
  it('counts submissions, accepted ones and the distinct users who got accepted, per problem', async () => {
    const { author, problem } = await authorWithProblem();
    const other = await insertUser(db());
    for (const [userId, verdict] of [
      [author.id, Verdict.AC],
      [author.id, Verdict.AC],
      [other.id, Verdict.AC],
      [other.id, Verdict.WA],
    ] as const) {
      await insertSubmission(db(), { problemId: problem.id, userId, verdict });
    }
    expect((await repository().countersFor(guest, [problem.id])).get(problem.id)).toEqual({
      problemId: problem.id,
      submissions: 4,
      accepted: 3,
      acceptedUsers: 2,
    });
  });

  it("takes a user's best finished verdict per problem, ignoring those still waiting", async () => {
    const { author, problem } = await authorWithProblem();
    const unsolved = await insertProblem(db(), author.id);
    const pending = await insertProblem(db(), author.id);
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.WA });
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.AC });
    await insertSubmission(db(), { problemId: unsolved.id, userId: author.id, verdict: Verdict.TLE });
    await insertSubmission(db(), { problemId: pending.id, userId: author.id, verdict: Verdict.Q });

    expect(await repository().bestVerdicts(guest, author.id)).toEqual(
      new Map([
        [problem.id, Verdict.AC],
        [unsolved.id, Verdict.TLE],
      ]),
    );
  });

  it("totals a user's submissions and accepted ones", async () => {
    const { author, problem } = await authorWithProblem();
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.AC });
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.RE });
    expect(await repository().totalsOfUser(guest, author.id)).toEqual({ submissions: 2, accepted: 1 });
  });

  it("counts a problem's submissions by verdict, in verdict order", async () => {
    const { author, problem } = await authorWithProblem();
    for (const verdict of [Verdict.WA, Verdict.AC, Verdict.WA]) {
      await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict });
    }
    expect(await repository().verdictHistogram(guest, problem.id)).toEqual([
      { verdict: Verdict.AC, count: 1 },
      { verdict: Verdict.WA, count: 2 },
    ]);
  });

  it('ranks users by the time, then memory, then age of their accepted submission', async () => {
    const { author, problem } = await authorWithProblem();
    const accepted = async (timeMs: number, memoryKb: number) => {
      const user = await insertUser(db());
      return insertSubmission(db(), { problemId: problem.id, userId: user.id, verdict: Verdict.AC, timeMs, memoryKb });
    };
    const slow = await accepted(9, 100);
    const lean = await accepted(1, 100);
    const heavy = await accepted(1, 900);
    const tie = await accepted(1, 100);
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, verdict: Verdict.WA, timeMs: 0 });

    const ranked = await repository().fastestAccepted(guest, problem.id, 10);
    expect(ranked.map((row) => row.id)).toEqual([lean.id, tie.id, heavy.id, slow.id]);
  });

  it('ranks each user once, by their best accepted submission', async () => {
    const { author: slowest, problem } = await authorWithProblem();
    const second = await insertUser(db());
    const first = await insertUser(db());
    const accepted = (userId: number, timeMs: number, memoryKb: number) =>
      insertSubmission(db(), { problemId: problem.id, userId, verdict: Verdict.AC, timeMs, memoryKb });
    await accepted(slowest.id, 9, 100);
    await accepted(first.id, 5, 100);
    await accepted(first.id, 2, 900);
    const best = await accepted(first.id, 2, 100);
    await accepted(first.id, 2, 100);
    const runnerUp = await accepted(second.id, 3, 100);

    // The limit counts users, and cuts off the slowest rather than the newest account.
    const ranked = await repository().fastestAccepted(guest, problem.id, 2);
    expect(ranked.map((row) => [row.username, row.id])).toEqual([
      [first.username, best.id],
      [second.username, runnerUp.id],
    ]);
  });
});

describe('SubmissionRepository.forScoreboard', () => {
  it("returns the participants' submissions to the contest's problems inside its window, oldest first", async () => {
    const { author, problem } = await authorWithProblem();
    const outsider = await insertUser(db());
    const end = minutesFrom(noon, 60);
    const first = await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: noon });
    const second = await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: noon });
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: end });
    await insertSubmission(db(), { problemId: problem.id, userId: outsider.id, createdAt: noon });

    const rows = await repository().forScoreboard(guest, [problem.id], [author.id], noon, end, []);
    expect(rows.map((row) => row.id)).toEqual([first.id, second.id]);
  });

  it('SubmissionRepository_forScoreboard_ExpandsLanguagesToTheirVariants', async () => {
    const { author, problem } = await authorWithProblem();
    const variant = await insertSubmission(db(), {
      problemId: problem.id,
      userId: author.id,
      createdAt: noon,
      language: 'clang-cpp17',
    });
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: noon, language: 'py3' });
    const rows = await repository().forScoreboard(guest, [problem.id], [author.id], noon, minutesFrom(noon, 60), [
      'cpp',
    ]);
    expect(rows.map((row) => row.id)).toEqual([variant.id]);
  });

  it('leaves out languages the contest does not allow', async () => {
    const { author, problem } = await authorWithProblem();
    await insertSubmission(db(), { problemId: problem.id, userId: author.id, createdAt: noon, language: 'py3' });
    const rows = await repository().forScoreboard(guest, [problem.id], [author.id], noon, minutesFrom(noon, 60), [
      'cpp',
    ]);
    expect(rows).toEqual([]);
  });
});
