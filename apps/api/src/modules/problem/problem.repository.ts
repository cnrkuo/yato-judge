import { Inject, Injectable } from '@nestjs/common';
import { UserLevel } from '@yato/contract';
import { and, asc, count, desc, eq, gt, ilike, inArray, notInArray, or, type SQL, sql } from 'drizzle-orm';
import type { Actor } from '../../common/actor.js';
import { likePattern } from '../../common/like.js';
import { offsetOf, type PageInput } from '../../common/pagination.js';
import { type Database, DB } from '../../database/database.module.js';
import { attachments, problems, testcases, users } from '../../database/schema.js';

export type ProblemRow = typeof problems.$inferSelect;
export type ProblemPatch = Partial<Omit<ProblemRow, 'id' | 'ownerId' | 'createdAt'>>;
export type TestcaseRow = typeof testcases.$inferSelect;
export type NewTestcase = Omit<TestcaseRow, 'id' | 'problemId'>;
export type AttachmentRow = typeof attachments.$inferSelect;

export interface ProblemWithOwner {
  problem: ProblemRow;
  owner: { id: number; username: string; level: number };
}

/**
 * SQL form of `satisfies(actor, owner, problem.contentAccess)`; lets list
 * queries filter by visibility inside the database.
 */
export function visibleTo(actor: Actor): SQL {
  return or(
    eq(problems.ownerId, actor.id),
    gt(sql`${actor.level}`, sql`greatest(${users.level}, ${UserLevel.USER})`),
    gt(sql`${actor.level}`, problems.contentAccess),
  )!;
}

const tagMatches = (pattern: string): SQL =>
  sql`exists (select 1 from unnest(${problems.tags}) as t(tag) where t.tag ilike ${pattern})`;

/** Problems having every one of the tags. */
const hasTags = (tags: readonly string[]): SQL =>
  sql`${problems.tags} @> array[${sql.join(
    tags.map((tag) => sql`${tag}`),
    sql`, `,
  )}]::varchar[]`;

export interface ProblemListFilter {
  search?: string;
  /** Problems having all of them. */
  tags?: readonly string[];
  /** Whether `search` also matches tags (administrators only). */
  searchTags: boolean;
}

export interface FoundProblem {
  id: number;
  title: string;
  contentAccess: number;
  tags: string[];
  shared: number;
}

@Injectable()
export class ProblemRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async create(ownerId: number, data: Pick<ProblemRow, 'title' | 'contentAccess' | 'codeviewAccess'>): Promise<number> {
    const [row] = await this.db
      .insert(problems)
      .values({ ownerId, ...data })
      .returning({ id: problems.id });
    return row!.id;
  }

  async findById(id: number): Promise<ProblemWithOwner | undefined> {
    const [row] = await this.db
      .select({ problem: problems, owner: { id: users.id, username: users.username, level: users.level } })
      .from(problems)
      .innerJoin(users, eq(users.id, problems.ownerId))
      .where(eq(problems.id, id));
    return row;
  }

  /** Several problems with their owners, in one query; missing ids are left out. */
  async findByIds(ids: readonly number[]): Promise<ProblemWithOwner[]> {
    if (ids.length === 0) return [];
    return this.db
      .select({ problem: problems, owner: { id: users.id, username: users.username, level: users.level } })
      .from(problems)
      .innerJoin(users, eq(users.id, problems.ownerId))
      .where(inArray(problems.id, [...ids]));
  }

  /** The ids among `ids` that name no problem. */
  async missingIds(ids: readonly number[]): Promise<number[]> {
    if (ids.length === 0) return [];
    const found = await this.db
      .select({ id: problems.id })
      .from(problems)
      .where(inArray(problems.id, [...ids]));
    const known = new Set(found.map((row) => row.id));
    return ids.filter((id) => !known.has(id));
  }

  async update(id: number, patch: ProblemPatch): Promise<void> {
    await this.db
      .update(problems)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(problems.id, id));
  }

  async listVisible(actor: Actor, page: PageInput, filter: ProblemListFilter) {
    const pattern = likePattern(filter.search ?? '');
    const where = and(
      visibleTo(actor),
      !filter.search
        ? undefined
        : filter.searchTags
          ? or(ilike(problems.title, pattern), tagMatches(pattern))
          : ilike(problems.title, pattern),
      filter.tags?.length ? hasTags(filter.tags) : undefined,
    );
    const [rows, [total]] = await Promise.all([
      this.db
        .select({ id: problems.id, title: problems.title, contentAccess: problems.contentAccess, tags: problems.tags })
        .from(problems)
        .innerJoin(users, eq(users.id, problems.ownerId))
        .where(where)
        .orderBy(asc(problems.id))
        .limit(page.pageSize)
        .offset(offsetOf(page)),
      this.db.select({ n: count() }).from(problems).innerJoin(users, eq(users.id, problems.ownerId)).where(where),
    ]);
    return { rows, total: total?.n ?? 0 };
  }

  /** Every tag on a problem the actor may see, with how many such problems carry it. */
  async tagCounts(actor: Actor): Promise<{ tag: string; problems: number }[]> {
    const tagged = this.db
      .select({ tag: sql<string>`unnest(${problems.tags})`.as('tag') })
      .from(problems)
      .innerJoin(users, eq(users.id, problems.ownerId))
      .where(visibleTo(actor))
      .as('tagged');
    return this.db
      .select({ tag: tagged.tag, problems: count() })
      .from(tagged)
      .groupBy(tagged.tag)
      .orderBy(asc(tagged.tag));
  }

  /** The highest number among the problems the actor may see; 0 when there are none. */
  async lastVisibleId(actor: Actor): Promise<number> {
    const [row] = await this.db
      .select({ last: sql<number>`coalesce(max(${problems.id}), 0)`.mapWith(Number) })
      .from(problems)
      .innerJoin(users, eq(users.id, problems.ownerId))
      .where(visibleTo(actor));
    return row?.last ?? 0;
  }

  /**
   * The contest editor's search, among problems the actor may see. With a
   * query: the title or a tag contains it, or it is the problem's number.
   * Otherwise, with `like`: problems sharing a tag with those, most shared
   * tags first, leaving them out.
   */
  async find(actor: Actor, input: { query?: string; like?: number[] }, limit: number): Promise<FoundProblem[]> {
    const columns = {
      id: problems.id,
      title: problems.title,
      contentAccess: problems.contentAccess,
      tags: problems.tags,
    };
    const query = input.query?.trim();
    if (query) {
      const pattern = likePattern(query);
      const rows = await this.db
        .select(columns)
        .from(problems)
        .innerJoin(users, eq(users.id, problems.ownerId))
        .where(
          and(
            visibleTo(actor),
            or(
              ilike(problems.title, pattern),
              tagMatches(pattern),
              /^\d{1,9}$/.test(query) ? eq(problems.id, Number(query)) : undefined,
            ),
          ),
        )
        .orderBy(asc(problems.id))
        .limit(limit);
      return rows.map((row) => ({ ...row, shared: 0 }));
    }
    if (!input.like?.length) return [];
    const wanted = this.db.$with('wanted').as(
      this.db
        .selectDistinct({ tag: sql<string>`unnest(${problems.tags})`.as('tag') })
        .from(problems)
        .innerJoin(users, eq(users.id, problems.ownerId))
        .where(and(visibleTo(actor), inArray(problems.id, input.like))),
    );
    const shared = sql<number>`(select count(*) from unnest(${problems.tags}) as t(tag) where t.tag in (select tag from ${wanted}))::int`;
    return this.db
      .with(wanted)
      .select({ ...columns, shared })
      .from(problems)
      .innerJoin(users, eq(users.id, problems.ownerId))
      .where(
        and(
          visibleTo(actor),
          notInArray(problems.id, input.like),
          sql`${problems.tags} && array(select tag from ${wanted})::varchar[]`,
        ),
      )
      .orderBy(desc(shared), asc(problems.id))
      .limit(limit);
  }

  // ---------------------------------------------------------------- testcases

  listTestcases(problemId: number): Promise<TestcaseRow[]> {
    return this.db.select().from(testcases).where(eq(testcases.problemId, problemId)).orderBy(asc(testcases.ordinal));
  }

  async countTestcases(problemId: number): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(testcases).where(eq(testcases.problemId, problemId));
    return row?.n ?? 0;
  }

  async findTestcase(id: number): Promise<TestcaseRow | undefined> {
    const [row] = await this.db.select().from(testcases).where(eq(testcases.id, id));
    return row;
  }

  /** Atomically swaps the whole testcase set of a problem. */
  async replaceTestcases(problemId: number, rows: NewTestcase[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(testcases).where(eq(testcases.problemId, problemId));
      if (rows.length > 0) {
        await tx.insert(testcases).values(rows.map((row) => ({ ...row, problemId })));
      }
      await tx.update(problems).set({ updatedAt: new Date() }).where(eq(problems.id, problemId));
    });
  }

  // -------------------------------------------------------------- attachments

  listAttachments(problemId: number): Promise<AttachmentRow[]> {
    return this.db.select().from(attachments).where(eq(attachments.problemId, problemId)).orderBy(attachments.name);
  }

  async upsertAttachment(problemId: number, name: string, size: number): Promise<void> {
    await this.db
      .insert(attachments)
      .values({ problemId, name, size })
      .onConflictDoUpdate({ target: [attachments.problemId, attachments.name], set: { size } });
  }

  async deleteAttachment(problemId: number, name: string): Promise<boolean> {
    const rows = await this.db
      .delete(attachments)
      .where(and(eq(attachments.problemId, problemId), eq(attachments.name, name)))
      .returning({ name: attachments.name });
    return rows.length > 0;
  }

  async hasAttachment(problemId: number, name: string): Promise<boolean> {
    const [row] = await this.db
      .select({ name: attachments.name })
      .from(attachments)
      .where(and(eq(attachments.problemId, problemId), eq(attachments.name, name)));
    return row !== undefined;
  }
}
