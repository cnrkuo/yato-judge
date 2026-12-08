import { AccessLevel, UserLevel, Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { toActor } from '../../common/actor.js';
import { insertProblem, insertSubmission, insertUser, useTestDatabase } from '../../testing/database.js';
import { guest, minutesFrom } from '../../testing/fixtures.js';
import { BoardRepository, type NewBoard } from './board.repository.js';

const db = useTestDatabase();
const repository = () => new BoardRepository(db());

const start = new Date('2026-12-01T00:00:00Z');
const end = minutesFrom(start, 60);
const board = (ownerId: number, title = 'Training'): NewBoard => ({
  ownerId,
  title,
  announce: '',
  startAt: start,
  endAt: end,
  allowJoin: true,
});

describe('BoardRepository.list', () => {
  it('lists the newest first, with how many users and problems each has', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    await repository().create(board(owner.id, 'Old'), {});
    await repository().create(board(owner.id, 'New'), {
      userIds: [owner.id],
      problems: [{ problemId: problem.id, note: '' }],
    });
    const { rows, total } = await repository().list({ page: 1, pageSize: 50 });
    expect({ rows: rows.map((row) => [row.board.title, row.users, row.problems]), total }).toEqual({
      rows: [
        ['New', 1, 1],
        ['Old', 0, 0],
      ],
      total: 2,
    });
  });
});

describe('BoardRepository.create', () => {
  it('keeps the problems in the order given, with their notes', async () => {
    const owner = await insertUser(db());
    const [first, second] = [await insertProblem(db(), owner.id), await insertProblem(db(), owner.id)];
    const id = await repository().create(board(owner.id), {
      problems: [
        { problemId: second.id, note: 'warm-up' },
        { problemId: first.id, note: '' },
      ],
    });
    expect((await repository().listProblems(id, guest)).map(({ problemId, note }) => ({ problemId, note }))).toEqual([
      { problemId: second.id, note: 'warm-up' },
      { problemId: first.id, note: '' },
    ]);
  });
});

describe('BoardRepository.update', () => {
  it('replaces the members that are given and keeps the others', async () => {
    const owner = await insertUser(db());
    const [alice, bob] = [await insertUser(db()), await insertUser(db())];
    const problem = await insertProblem(db(), owner.id);
    const id = await repository().create(board(owner.id), {
      userIds: [alice.id],
      problems: [{ problemId: problem.id, note: '' }],
    });
    await repository().update(id, {}, { userIds: [bob.id] });
    expect({
      users: (await repository().listUsers(id)).map((u) => u.id),
      problems: (await repository().listProblems(id, guest)).map((p) => p.problemId),
    }).toEqual({ users: [bob.id], problems: [problem.id] });
  });
});

describe('BoardRepository.addUser', () => {
  it('adds a user who joins twice only once', async () => {
    const owner = await insertUser(db());
    const id = await repository().create(board(owner.id), {});
    await repository().addUser(id, owner.id);
    await repository().addUser(id, owner.id);
    expect(await repository().listUsers(id)).toHaveLength(1);
  });
});

describe('BoardRepository.listProblems', () => {
  it("withholds the title of a problem the viewer may not see, keeping the author's note", async () => {
    const owner = await insertUser(db(), { level: UserLevel.ADMIN });
    const open = await insertProblem(db(), owner.id, { title: 'Sum' });
    const hidden = await insertProblem(db(), owner.id, { title: 'Exam', contentAccess: AccessLevel.HIDDEN });
    const id = await repository().create(board(owner.id), {
      problems: [
        { problemId: open.id, note: '' },
        { problemId: hidden.id, note: 'week 2' },
      ],
    });
    const seenBy = async (actor: typeof guest) =>
      (await repository().listProblems(id, actor)).map(({ title, note }) => [title, note]);
    expect([await seenBy(guest), await seenBy(toActor(owner))]).toEqual([
      [
        ['Sum', ''],
        [null, 'week 2'],
      ],
      [
        ['Sum', ''],
        ['Exam', 'week 2'],
      ],
    ]);
  });
});

describe('BoardRepository.results', () => {
  it("takes each member's best score and best finished verdict per problem inside the window", async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    const at = (minutes: number) => minutesFrom(start, minutes);
    for (const [verdict, score, createdAt] of [
      [Verdict.WA, 40, at(5)],
      [Verdict.AC, 100, at(-5)], // before the board starts
      [Verdict.TLE, 60, at(10)],
      [Verdict.JUDGING, 0, at(20)],
    ] as const) {
      await insertSubmission(db(), { problemId: problem.id, userId: owner.id, verdict, score, createdAt });
    }
    expect(await repository().results(guest, [owner.id], [problem.id], start, end)).toEqual([
      { userId: owner.id, problemId: problem.id, score: 60, verdict: Verdict.WA },
    ]);
  });
});
