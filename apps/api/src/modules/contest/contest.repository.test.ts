import { ContestProblemState, TeamState } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { insertContest, insertProblem, insertUser, useTestDatabase } from '../../testing/database.js';
import { guest, minutesFrom } from '../../testing/fixtures.js';
import { ContestRepository } from './contest.repository.js';

const db = useTestDatabase();
const repository = () => new ContestRepository(db());

const page = { page: 1, pageSize: 50 };
const start = new Date('2026-12-01T09:00:00Z');

describe('ContestRepository.list', () => {
  it('lists the latest start first', async () => {
    const owner = await insertUser(db());
    await insertContest(db(), owner.id, { title: 'Earlier', startAt: start });
    await insertContest(db(), owner.id, { title: 'Later', startAt: minutesFrom(start, 60) });
    const { rows } = await repository().list(page);
    expect(rows.map((row) => row.contest.title)).toEqual(['Later', 'Earlier']);
  });

  it('counts only participants who take part', async () => {
    const owner = await insertUser(db());
    const contest = await insertContest(db(), owner.id);
    for (const state of [TeamState.ACCEPTED, TeamState.HIDDEN, TeamState.UNOFFICIAL, TeamState.PENDING]) {
      await repository().setParticipant(contest.id, (await insertUser(db())).id, state);
    }
    expect((await repository().list(page)).rows[0]?.participants).toBe(3);
  });
});

describe('ContestRepository.create', () => {
  it('stores the problems in the order given', async () => {
    const owner = await insertUser(db());
    const [b, a] = [await insertProblem(db(), owner.id), await insertProblem(db(), owner.id)];
    const { id: _, createdAt: __, ...data } = await insertContest(db(), owner.id);
    const id = await repository().create(data, [
      { problemId: b.id, tag: 'A', state: ContestProblemState.NORMAL },
      { problemId: a.id, tag: 'B', state: ContestProblemState.HIDDEN },
    ]);
    expect((await repository().listProblems(id)).map(({ problemId, tag }) => ({ problemId, tag }))).toEqual([
      { problemId: b.id, tag: 'A' },
      { problemId: a.id, tag: 'B' },
    ]);
  });
});

describe('ContestRepository.update', () => {
  it('replaces the problem list when one is given', async () => {
    const owner = await insertUser(db());
    const [first, second] = [await insertProblem(db(), owner.id), await insertProblem(db(), owner.id)];
    const contest = await insertContest(db(), owner.id);
    await repository().update(contest.id, {}, [{ problemId: first.id, tag: 'A', state: ContestProblemState.NORMAL }]);
    await repository().update(contest.id, {}, [{ problemId: second.id, tag: 'A', state: ContestProblemState.NORMAL }]);
    expect((await repository().listProblems(contest.id)).map((p) => p.problemId)).toEqual([second.id]);
  });

  it('keeps the problem list when none is given', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    const contest = await insertContest(db(), owner.id);
    await repository().update(contest.id, {}, [{ problemId: problem.id, tag: 'A', state: ContestProblemState.NORMAL }]);
    await repository().update(contest.id, { title: 'Renamed' });
    const after = await repository().findById(contest.id);
    expect({ title: after?.contest.title, problems: (await repository().listProblems(contest.id)).length }).toEqual({
      title: 'Renamed',
      problems: 1,
    });
  });
});

describe('ContestRepository participants', () => {
  it('knows nothing of guests', async () => {
    const owner = await insertUser(db());
    const contest = await insertContest(db(), owner.id);
    expect(await repository().registrationOf(contest.id, guest.id)).toBeUndefined();
  });

  it("gives a registration the host number of the participant's first allowed address", async () => {
    const owner = await insertUser(db());
    const student = await insertUser(db(), { allowedNetworks: ['192.168.222.27/32'] });
    const contest = await insertContest(db(), owner.id);
    await repository().setParticipant(contest.id, student.id, TeamState.ACCEPTED);
    expect(await repository().registrationOf(contest.id, student.id)).toEqual({
      state: TeamState.ACCEPTED,
      host: 27,
    });
  });

  it('keeps the note when only the state changes', async () => {
    const owner = await insertUser(db());
    const student = await insertUser(db());
    const contest = await insertContest(db(), owner.id);
    await repository().setParticipant(contest.id, student.id, TeamState.PENDING, 'Room 3');
    await repository().setParticipant(contest.id, student.id, TeamState.ACCEPTED);
    expect(await repository().listParticipants(contest.id)).toMatchObject([
      { userId: student.id, state: TeamState.ACCEPTED, note: 'Room 3' },
    ]);
  });
});

describe('ContestRepository.entriesFor', () => {
  /** A started contest listing `problem` under tag A, with `student` taking part. */
  async function setup(options: { state?: number; problemState?: number; startAt?: Date } = {}) {
    const owner = await insertUser(db());
    const student = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    const contest = await insertContest(db(), owner.id, {
      startAt: options.startAt ?? start,
      endAt: minutesFrom(start, 180),
      languages: ['cpp'],
      submitCooldownSec: 30,
    });
    await repository().update(contest.id, {}, [
      { problemId: problem.id, tag: 'A', state: options.problemState ?? ContestProblemState.NORMAL },
    ]);
    await repository().setParticipant(contest.id, student.id, options.state ?? TeamState.ACCEPTED);
    return { owner, student, problem, contest };
  }

  it("describes the participant's entry: the contest's rules for the problem", async () => {
    const { student, problem, contest } = await setup();
    expect(await repository().entriesFor(student.id, problem.id, minutesFrom(start, 10))).toEqual([
      {
        endAt: contest.endAt,
        problemState: ContestProblemState.NORMAL,
        languages: ['cpp'],
        submitCooldownSec: 30,
        host: null,
        problemId: problem.id,
        variantProblemIds: [problem.id],
      },
    ]);
  });

  it.each([
    ['the contest has not started', { startAt: minutesFrom(start, 60) }],
    ['the problem is hidden in it', { problemState: ContestProblemState.HIDDEN }],
    ['the registration is still pending', { state: TeamState.PENDING }],
  ])('grants nothing when %s', async (_, options) => {
    const { student, problem } = await setup(options);
    expect(await repository().entriesFor(student.id, problem.id, minutesFrom(start, 10))).toEqual([]);
  });

  it('lists every problem sharing the tag, hidden ones too, as the variants', async () => {
    const { owner, student, problem, contest } = await setup();
    const variant = await insertProblem(db(), owner.id);
    const other = await insertProblem(db(), owner.id);
    await repository().update(contest.id, {}, [
      { problemId: problem.id, tag: 'A', state: ContestProblemState.NORMAL },
      { problemId: variant.id, tag: 'A', state: ContestProblemState.HIDDEN },
      { problemId: other.id, tag: 'B', state: ContestProblemState.NORMAL },
    ]);
    const [entry] = await repository().entriesFor(student.id, problem.id, minutesFrom(start, 10));
    expect(entry?.variantProblemIds).toEqual([problem.id, variant.id]);
  });
});

describe('ContestRepository.referenceAllowed', () => {
  const now = minutesFrom(start, 10);

  /** Enters the user in a contest that allows the reference and runs for an hour from `start`, unless told otherwise. */
  async function enter(
    userId: number,
    { state = TeamState.ACCEPTED, ...row }: Parameters<typeof insertContest>[2] & { state?: TeamState } = {},
  ) {
    const owner = await insertUser(db());
    const contest = await insertContest(db(), owner.id, {
      startAt: start,
      endAt: minutesFrom(start, 60),
      cppReference: true,
      ...row,
    });
    await repository().setParticipant(contest.id, userId, state);
  }

  it.each([TeamState.ACCEPTED, TeamState.HIDDEN, TeamState.UNOFFICIAL])('lets state %i read', async (state) => {
    const student = await insertUser(db());
    await enter(student.id, { state });
    expect(await repository().referenceAllowed(student.id, now)).toBe(true);
  });

  it.each([
    ['the contest does not allow it', { cppReference: false }],
    ['nobody ever touched the setting', { cppReference: undefined }],
    ['the contest starts in a minute', { startAt: minutesFrom(now, 1) }],
    ['the contest ends at this instant', { endAt: now }],
    ['the registration is pending', { state: TeamState.PENDING }],
    ['the participant was rejected', { state: TeamState.REJECTED }],
    ['the participant dropped out', { state: TeamState.DROPPED }],
  ])('refuses when %s', async (_, options) => {
    const student = await insertUser(db());
    await enter(student.id, options);
    expect(await repository().referenceAllowed(student.id, now)).toBe(false);
  });

  it('needs only one running contest that allows it, from its first instant', async () => {
    const student = await insertUser(db());
    await enter(student.id, { cppReference: false });
    await enter(student.id, { startAt: now });
    expect(await repository().referenceAllowed(student.id, now)).toBe(true);
  });

  it("ignores other people's contests", async () => {
    const student = await insertUser(db());
    const other = await insertUser(db());
    await enter(other.id);
    expect(await repository().referenceAllowed(student.id, now)).toBe(false);
  });
});
