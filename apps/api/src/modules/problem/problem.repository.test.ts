import { AccessLevel, UserLevel } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { toActor } from '../../common/actor.js';
import { insertProblem, insertUser, useTestDatabase } from '../../testing/database.js';
import { guest } from '../../testing/fixtures.js';
import { type NewTestcase, type ProblemListFilter, ProblemRepository } from './problem.repository.js';

const db = useTestDatabase();
const repository = () => new ProblemRepository(db());

const page = { page: 1, pageSize: 50 };
const noFilter: ProblemListFilter = { searchTags: false };

const testcase = (ordinal: number): NewTestcase => ({
  ordinal,
  name: String(ordinal),
  inputSha256: 'a'.repeat(64),
  outputSha256: 'b'.repeat(64),
  inputSize: 1,
  outputSize: 1,
});

/** What `listVisible` shows the actor, by title. */
const visibleTitles = async (actor: Parameters<ProblemRepository['listVisible']>[0], filter = noFilter) =>
  (await repository().listVisible(actor, page, filter)).rows.map((row) => row.title);

describe('ProblemRepository.listVisible', () => {
  it('shows guests only open problems', async () => {
    const admin = await insertUser(db(), { level: UserLevel.ADMIN });
    await insertProblem(db(), admin.id, { title: 'Open' });
    await insertProblem(db(), admin.id, { title: 'For admins', contentAccess: AccessLevel.ADMIN });
    expect(await visibleTitles(guest)).toEqual(['Open']);
  });

  it('shows administrators problems for administrators, but not hidden ones of their peers', async () => {
    const owner = await insertUser(db(), { level: UserLevel.ADMIN });
    const peer = await insertUser(db(), { level: UserLevel.ADMIN });
    await insertProblem(db(), owner.id, { title: 'For admins', contentAccess: AccessLevel.ADMIN });
    await insertProblem(db(), owner.id, { title: 'Hidden', contentAccess: AccessLevel.HIDDEN });
    expect(await visibleTitles(toActor(peer))).toEqual(['For admins']);
  });

  it('shows owners their own hidden problems', async () => {
    const owner = await insertUser(db());
    await insertProblem(db(), owner.id, { title: 'Hidden', contentAccess: AccessLevel.HIDDEN });
    expect(await visibleTitles(toActor(owner))).toEqual(['Hidden']);
  });

  it("shows those who outrank the owner the owner's hidden problems", async () => {
    const owner = await insertUser(db(), { level: UserLevel.ADMIN });
    const root = await insertUser(db(), { level: UserLevel.ROOT });
    await insertProblem(db(), owner.id, { title: 'Hidden', contentAccess: AccessLevel.HIDDEN });
    expect(await visibleTitles(toActor(root))).toEqual(['Hidden']);
  });

  it("keeps a demoted owner's hidden problems from ordinary users, not from administrators", async () => {
    const owner = await insertUser(db(), { level: UserLevel.BANNED });
    const user = await insertUser(db());
    const admin = await insertUser(db(), { level: UserLevel.ADMIN });
    await insertProblem(db(), owner.id, { title: 'Hidden', contentAccess: AccessLevel.HIDDEN });
    expect([await visibleTitles(toActor(user)), await visibleTitles(toActor(admin))]).toEqual([[], ['Hidden']]);
  });

  it('searches titles literally, without regard to case', async () => {
    const owner = await insertUser(db());
    await insertProblem(db(), owner.id, { title: '100% Sum' });
    await insertProblem(db(), owner.id, { title: '1000 Sums' });
    expect(await visibleTitles(guest, { search: '100%', searchTags: false })).toEqual(['100% Sum']);
  });

  it('matches tags with the search only when asked to', async () => {
    const owner = await insertUser(db());
    await insertProblem(db(), owner.id, { title: 'Paths', tags: ['graph'] });
    const titles = [
      await visibleTitles(guest, { search: 'GRAPH', searchTags: false }),
      await visibleTitles(guest, { search: 'GRAPH', searchTags: true }),
    ];
    expect(titles).toEqual([[], ['Paths']]);
  });

  it('keeps the problems having every one of the tags', async () => {
    const owner = await insertUser(db());
    await insertProblem(db(), owner.id, { title: 'Both', tags: ['dp', 'graph'] });
    await insertProblem(db(), owner.id, { title: 'One', tags: ['graph'] });
    expect(await visibleTitles(guest, { tags: ['graph', 'dp'], searchTags: false })).toEqual(['Both']);
  });

  it('counts every visible problem while returning one page', async () => {
    const owner = await insertUser(db());
    for (let i = 0; i < 3; i++) await insertProblem(db(), owner.id);
    const { rows, total } = await repository().listVisible(guest, { page: 2, pageSize: 2 }, noFilter);
    expect({ rows: rows.length, total }).toEqual({ rows: 1, total: 3 });
  });
});

describe('ProblemRepository.tagCounts', () => {
  it('counts each tag over the problems the actor may see, in tag order', async () => {
    const owner = await insertUser(db(), { level: UserLevel.ADMIN });
    await insertProblem(db(), owner.id, { tags: ['graph', 'dp'] });
    await insertProblem(db(), owner.id, { tags: ['graph'] });
    await insertProblem(db(), owner.id, { tags: ['secret'], contentAccess: AccessLevel.HIDDEN });
    expect(await repository().tagCounts(guest)).toEqual([
      { tag: 'dp', problems: 1 },
      { tag: 'graph', problems: 2 },
    ]);
  });
});

describe('ProblemRepository.lastVisibleId', () => {
  it('is 0 when there are no problems', async () => {
    expect(await repository().lastVisibleId(guest)).toBe(0);
  });

  it('ignores newer problems the actor cannot see', async () => {
    const admin = await insertUser(db(), { level: UserLevel.ADMIN });
    const open = await insertProblem(db(), admin.id);
    await insertProblem(db(), admin.id, { contentAccess: AccessLevel.HIDDEN });
    expect(await repository().lastVisibleId(guest)).toBe(open.id);
  });

  it("counts the owner's own hidden problem", async () => {
    const admin = await insertUser(db(), { level: UserLevel.ADMIN });
    await insertProblem(db(), admin.id);
    const hidden = await insertProblem(db(), admin.id, { contentAccess: AccessLevel.HIDDEN });
    expect(await repository().lastVisibleId(toActor(admin))).toBe(hidden.id);
  });
});

describe('ProblemRepository.find', () => {
  it('finds problems by title, by tag or by number', async () => {
    const owner = await insertUser(db());
    const byTitle = await insertProblem(db(), owner.id, { title: 'Shortest paths' });
    const byTag = await insertProblem(db(), owner.id, { title: 'Roads', tags: ['shortest-path'] });
    await insertProblem(db(), owner.id, { title: 'Unrelated' });
    const byNumber = await insertProblem(db(), owner.id, { title: 'Numbered' });

    const found = async (query: string) => (await repository().find(guest, { query }, 10)).map((row) => row.id);
    expect({ shortest: await found('shortest'), number: await found(String(byNumber.id)) }).toEqual({
      shortest: [byTitle.id, byTag.id],
      number: [byNumber.id],
    });
  });

  it('finds only problems the actor may see', async () => {
    const owner = await insertUser(db(), { level: UserLevel.ADMIN });
    await insertProblem(db(), owner.id, { title: 'Hidden paths', contentAccess: AccessLevel.HIDDEN });
    expect(await repository().find(guest, { query: 'paths' }, 10)).toEqual([]);
  });

  it('suggests problems sharing tags with the given ones, most shared first, leaving those out', async () => {
    const owner = await insertUser(db());
    const given = await insertProblem(db(), owner.id, { tags: ['dp', 'graph', 'trees'] });
    const one = await insertProblem(db(), owner.id, { tags: ['graph'] });
    const two = await insertProblem(db(), owner.id, { tags: ['dp', 'trees', 'math'] });
    await insertProblem(db(), owner.id, { tags: ['math'] });

    const found = await repository().find(guest, { like: [given.id] }, 10);
    expect(found.map(({ id, shared }) => ({ id, shared }))).toEqual([
      { id: two.id, shared: 2 },
      { id: one.id, shared: 1 },
    ]);
  });

  it('suggests nothing without a query or problems to go by', async () => {
    const owner = await insertUser(db());
    await insertProblem(db(), owner.id);
    expect(await repository().find(guest, { query: '  ' }, 10)).toEqual([]);
  });
});

describe('ProblemRepository.missingIds', () => {
  it('returns the ids that name no problem', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    expect(await repository().missingIds([problem.id, 404])).toEqual([404]);
  });
});

describe('ProblemRepository.findByIds', () => {
  it('loads each problem with its owner, skipping ids that name none', async () => {
    const owner = await insertUser(db(), { username: 'alice', level: UserLevel.ADMIN });
    const one = await insertProblem(db(), owner.id, { title: 'One' });
    const two = await insertProblem(db(), owner.id, { title: 'Two', contentAccess: AccessLevel.HIDDEN });
    const found = await repository().findByIds([two.id, 404, one.id]);
    const rows = found
      .map(({ problem, owner }) => [
        problem.id,
        problem.title,
        problem.contentAccess,
        owner.id,
        owner.username,
        owner.level,
      ])
      .sort((a, b) => Number(a[0]) - Number(b[0]));
    expect(rows).toEqual([
      [one.id, 'One', AccessLevel.OPEN, owner.id, 'alice', UserLevel.ADMIN],
      [two.id, 'Two', AccessLevel.HIDDEN, owner.id, 'alice', UserLevel.ADMIN],
    ]);
  });

  it('returns nothing for no ids', async () => {
    expect(await repository().findByIds([])).toEqual([]);
  });
});

describe('ProblemRepository.update', () => {
  it('marks the problem as updated', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id, { updatedAt: new Date('2020-01-01T00:00:00Z') });
    await repository().update(problem.id, { title: 'Renamed' });
    const row = (await repository().findById(problem.id))?.problem;
    expect({ title: row?.title, touched: row!.updatedAt > problem.updatedAt }).toEqual({
      title: 'Renamed',
      touched: true,
    });
  });
});

describe('ProblemRepository.replaceTestcases', () => {
  it('swaps the whole testcase set, in order', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    await repository().replaceTestcases(problem.id, [testcase(1), testcase(2), testcase(3)]);
    await repository().replaceTestcases(problem.id, [testcase(2), testcase(1)]);
    const rows = await repository().listTestcases(problem.id);
    expect(rows.map((row) => row.ordinal)).toEqual([1, 2]);
  });

  it('leaves the other problems alone', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    const other = await insertProblem(db(), owner.id);
    await repository().replaceTestcases(other.id, [testcase(1)]);
    await repository().replaceTestcases(problem.id, []);
    expect(await repository().countTestcases(other.id)).toBe(1);
  });

  it('keeps the old set when the new one cannot be stored', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    await repository().replaceTestcases(problem.id, [testcase(1)]);
    // Two testcases with one ordinal break the unique index halfway through.
    await expect(repository().replaceTestcases(problem.id, [testcase(1), testcase(1)])).rejects.toThrow();
    expect(await repository().countTestcases(problem.id)).toBe(1);
  });
});

describe('ProblemRepository attachments', () => {
  it('replaces the size when a file of the same name is uploaded again', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    await repository().upsertAttachment(problem.id, 'a.pdf', 10);
    await repository().upsertAttachment(problem.id, 'a.pdf', 20);
    expect((await repository().listAttachments(problem.id)).map(({ name, size }) => ({ name, size }))).toEqual([
      { name: 'a.pdf', size: 20 },
    ]);
  });

  it('says whether a deleted attachment existed', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    await repository().upsertAttachment(problem.id, 'a.pdf', 10);
    expect([
      await repository().deleteAttachment(problem.id, 'a.pdf'),
      await repository().deleteAttachment(problem.id, 'a.pdf'),
    ]).toEqual([true, false]);
  });

  it('finds an attachment only under its own problem', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    const other = await insertProblem(db(), owner.id);
    await repository().upsertAttachment(problem.id, 'a.pdf', 10);
    expect([
      await repository().hasAttachment(problem.id, 'a.pdf'),
      await repository().hasAttachment(other.id, 'a.pdf'),
    ]).toEqual([true, false]);
  });
});
