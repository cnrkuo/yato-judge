import { Inject, Injectable } from '@nestjs/common';
import { type LanguageFamily, Verdict, variantsOf } from '@yato/contract';
import { and, asc, count, desc, eq, gte, inArray, lt, notInArray, or, type SQL, sql } from 'drizzle-orm';
import { type Actor, GUEST } from '../../common/actor.js';
import { offsetOf, type PageInput } from '../../common/pagination.js';
import { type Database, DB } from '../../database/database.module.js';
import { problems, type StoredTestResult, submissions, users } from '../../database/schema.js';
import { unfrozenFor } from '../contest/freeze.js';
import type { ScoreboardSubmission } from '../contest/scoreboard.js';
import { visibleTo } from '../problem/problem.repository.js';

export type SubmissionRow = typeof submissions.$inferSelect;

const summaryColumns = {
  id: submissions.id,
  problemId: submissions.problemId,
  problemTitle: problems.title,
  userId: submissions.userId,
  username: users.username,
  language: submissions.language,
  verdict: submissions.verdict,
  score: submissions.score,
  timeMs: submissions.timeMs,
  memoryKb: submissions.memoryKb,
  createdAt: submissions.createdAt,
};

export interface SubmissionFilter {
  problemId?: number;
  /** The author's username, case-insensitive. */
  username?: string;
  verdict?: number;
  /**
   * Submissions to these problems in `[from, to)`, in any variant of one of
   * the language ids in `languages` (any when empty): those that count for a contest.
   */
  within?: { problemIds: number[]; from: Date; to: Date; languages: readonly LanguageFamily[] };
}

/**
 * Submissions in any variant of one of `languages` (language ids, not variant
 * ids); no condition when the list is empty (any language).
 */
const inLanguages = (languages: readonly LanguageFamily[]) =>
  languages.length > 0 ? inArray(submissions.language, variantsOf(languages)) : undefined;

export interface JudgedResult {
  verdict: number;
  score: number;
  timeMs: number;
  memoryKb: number;
  compileMessage: string;
  results: StoredTestResult[];
}

@Injectable()
export class SubmissionRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Reserves the id of a future submission. Only the sequence is touched, so
   * the caller can answer right away while the row itself is written later
   * through the write queue.
   */
  async reserveId(): Promise<number> {
    const result = await this.db.execute<{ id: string }>(
      sql`select nextval(pg_get_serial_sequence('submissions', 'id')) as id`,
    );
    return Number(result.rows[0]!.id);
  }

  /**
   * Takes the user's submission slot at `at`, unless they already took one
   * within the last `intervalMs` (0: always). One statement decides, with
   * the user's row locked, so two requests at once cannot both get through,
   * whichever API instance serves them.
   *
   * The stored time is at least 1 ms after the one before, so every slot
   * taken is a different value, even for requests in the same millisecond;
   * it is returned as `slot`, which identifies this reservation for
   * `releaseSubmitSlot`. `previous` is the time it replaced: to restore it,
   * or, when refused, to say how long to wait.
   */
  async takeSubmitSlot(
    userId: number,
    at: Date,
    intervalMs: number,
  ): Promise<{ taken: true; slot: Date; previous: Date | null } | { taken: false; previous: Date }> {
    const since = new Date(at.getTime() - intervalMs);
    const result = await this.db.execute<{ previous: Date | string | null; slot: Date | string }>(sql`
      with old as (
        select ${users.lastSubmittedAt} as previous from ${users} where ${users.id} = ${userId} for update
      )
      update ${users} set last_submitted_at = greatest(${at}, old.previous + interval '1 millisecond') from old
      where ${users.id} = ${userId} and (old.previous is null or old.previous <= ${since} or ${intervalMs <= 0})
      returning old.previous as previous, ${users.lastSubmittedAt} as slot`);
    const toDate = (value: Date | string | null | undefined) => (value == null ? null : new Date(value));
    const [taken] = result.rows;
    if (taken) return { taken: true, slot: new Date(taken.slot), previous: toDate(taken.previous) };
    const [row] = await this.db.select({ previous: users.lastSubmittedAt }).from(users).where(eq(users.id, userId));
    // No row or no time: nothing to wait for (an account deleted meanwhile).
    return row?.previous ? { taken: false, previous: row.previous } : { taken: true, slot: at, previous: null };
  }

  /**
   * Gives back the reservation `slot` (as `takeSubmitSlot` returned it) of a
   * submission that could not be queued, restoring the time before it. A
   * later reservation has a later time, and is never overwritten.
   */
  async releaseSubmitSlot(userId: number, slot: Date, previous: Date | null): Promise<void> {
    await this.db
      .update(users)
      .set({ lastSubmittedAt: previous })
      .where(and(eq(users.id, userId), eq(users.lastSubmittedAt, slot)));
  }

  /** Inserts a submission under a reserved id. Safe to repeat (redelivery). */
  async insert(
    data: Pick<SubmissionRow, 'id' | 'problemId' | 'userId' | 'language' | 'code' | 'createdAt'>,
  ): Promise<void> {
    await this.db.insert(submissions).values(data).onConflictDoNothing({ target: submissions.id });
  }

  async findById(id: number): Promise<SubmissionRow | undefined> {
    const [row] = await this.db.select().from(submissions).where(eq(submissions.id, id));
    return row;
  }

  /**
   * Lists submissions the actor may see: their own, plus those of problems
   * whose statement is directly visible to them, less what a scoreboard
   * freeze holds back.
   */
  async list(actor: Actor, filter: SubmissionFilter, page: PageInput) {
    const where = and(
      filter.problemId ? eq(submissions.problemId, filter.problemId) : undefined,
      filter.username ? this.byAuthor(filter.username) : undefined,
      filter.verdict !== undefined ? eq(submissions.verdict, filter.verdict) : undefined,
      filter.within ? this.madeWithin(filter.within) : undefined,
      or(eq(submissions.userId, actor.id), inArray(submissions.problemId, this.problemsVisibleTo(actor))),
      unfrozenFor(actor),
    );
    const [rows, [total]] = await Promise.all([
      this.selectSummaries().where(where).orderBy(desc(submissions.id)).limit(page.pageSize).offset(offsetOf(page)),
      this.db.select({ n: count() }).from(submissions).where(where),
    ]);
    return { rows, total: total?.n ?? 0 };
  }

  /** Submissions with their problem's title and their author's username (`summaryColumns`). */
  private selectSummaries() {
    return this.db
      .select(summaryColumns)
      .from(submissions)
      .innerJoin(problems, eq(problems.id, submissions.problemId))
      .innerJoin(users, eq(users.id, submissions.userId));
  }

  private byAuthor(username: string): SQL {
    return sql`${submissions.userId} = (select ${users.id} from ${users} where lower(${users.username}) = ${username.toLowerCase()})`;
  }

  private madeWithin({ problemIds, from, to, languages }: NonNullable<SubmissionFilter['within']>): SQL {
    if (problemIds.length === 0) return sql`false`;
    return and(
      inArray(submissions.problemId, problemIds),
      gte(submissions.createdAt, from),
      lt(submissions.createdAt, to),
      inLanguages(languages),
    ) as SQL;
  }

  /** The ids as a subquery of their own, so the database finds them once and not again for every submission. */
  private problemsVisibleTo(actor: Actor) {
    return this.db
      .select({ id: problems.id })
      .from(problems)
      .innerJoin(users, eq(users.id, problems.ownerId))
      .where(visibleTo(actor));
  }

  async findSummary(id: number) {
    const [row] = await this.selectSummaries().where(eq(submissions.id, id));
    return row;
  }

  /** Whether a scoreboard freeze keeps this submission's outcome from the actor (`unfrozenFor`). */
  async heldByFreeze(actor: Actor, id: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: submissions.id })
      .from(submissions)
      .where(and(eq(submissions.id, id), unfrozenFor(actor)));
    return row === undefined;
  }

  // -------------------------------------------------------------- judge queue

  /**
   * Marks a waiting submission as being judged by `judgeId`; with `languages`,
   * only a submission in one of them. Returns `undefined` when nothing was
   * claimed (already judged, a duplicate task, another language), so a
   * submission is never handed to two judges.
   */
  async claim(id: number, judgeId: number, languages?: readonly string[]): Promise<SubmissionRow | undefined> {
    const [row] = await this.db
      .update(submissions)
      .set({ verdict: Verdict.JUDGING, judgeId, judgeStartedAt: new Date() })
      .where(
        and(
          eq(submissions.id, id),
          eq(submissions.verdict, Verdict.Q),
          languages ? inArray(submissions.language, [...languages]) : undefined,
        ),
      )
      .returning();
    return row;
  }

  /** The language of a submission still waiting for a judge; `undefined` once it is not waiting. */
  async waitingLanguage(id: number): Promise<string | undefined> {
    const [row] = await this.db
      .select({ language: submissions.language })
      .from(submissions)
      .where(and(eq(submissions.id, id), eq(submissions.verdict, Verdict.Q)));
    return row?.language;
  }

  /**
   * Hands a claimed submission back: waiting again, as long as `judgeId`
   * still holds the claim. Returns whether it did.
   */
  async release(id: number, judgeId: number): Promise<boolean> {
    const rows = await this.db
      .update(submissions)
      .set({ verdict: Verdict.Q, judgeId: null, judgeStartedAt: null })
      .where(and(eq(submissions.id, id), eq(submissions.judgeId, judgeId), eq(submissions.verdict, Verdict.JUDGING)))
      .returning({ id: submissions.id });
    return rows.length > 0;
  }

  /** Puts submissions whose judge went silent back to waiting; returns their ids. */
  async releaseStale(startedBefore: Date): Promise<number[]> {
    const rows = await this.db
      .update(submissions)
      .set({ verdict: Verdict.Q, judgeId: null, judgeStartedAt: null })
      .where(and(eq(submissions.verdict, Verdict.JUDGING), sql`${submissions.judgeStartedAt} < ${startedBefore}`))
      .returning({ id: submissions.id });
    return rows.map((row) => row.id);
  }

  /** Ids of submissions that have been waiting since before `createdBefore`, oldest first. */
  async waitingIds(createdBefore: Date, limit: number): Promise<number[]> {
    const rows = await this.db
      .select({ id: submissions.id })
      .from(submissions)
      .where(and(eq(submissions.verdict, Verdict.Q), sql`${submissions.createdAt} < ${createdBefore}`))
      .orderBy(asc(submissions.id))
      .limit(limit);
    return rows.map((row) => row.id);
  }

  /** Stores a judge's result; a no-op unless that judge still holds the claim. */
  async saveResult(id: number, judgeId: number, result: JudgedResult): Promise<boolean> {
    const rows = await this.db
      .update(submissions)
      .set({ ...result, judgedAt: new Date() })
      .where(and(eq(submissions.id, id), eq(submissions.judgeId, judgeId), eq(submissions.verdict, Verdict.JUDGING)))
      .returning({ id: submissions.id });
    return rows.length > 0;
  }

  /** Resets submissions to waiting and returns their ids, oldest first. */
  async requeue(where: { id: number } | { problemId: number }): Promise<number[]> {
    const rows = await this.db
      .update(submissions)
      .set({
        verdict: Verdict.Q,
        score: 0,
        timeMs: 0,
        memoryKb: 0,
        compileMessage: '',
        results: [],
        judgeId: null,
        judgeStartedAt: null,
        judgedAt: null,
      })
      .where('id' in where ? eq(submissions.id, where.id) : eq(submissions.problemId, where.problemId))
      .returning({ id: submissions.id });
    return rows.map((row) => row.id).sort((a, b) => a - b);
  }

  /** Stores the judges' comment and, optionally, a hand-picked verdict. */
  async review(id: number, comment: string, verdict?: number): Promise<void> {
    await this.db
      .update(submissions)
      .set(verdict === undefined ? { comment } : { comment, verdict, judgedAt: new Date() })
      .where(eq(submissions.id, id));
  }

  // --------------------------------------------------------------- statistics

  // The viewer comes first in each: they count only what a scoreboard freeze lets that viewer know.

  /** Per-problem totals for a page of the problem list. */
  async countersFor(
    viewer: Actor,
    problemIds: number[],
  ): Promise<Map<number, { submissions: number; accepted: number; acceptedUsers: number }>> {
    const result = new Map<number, { submissions: number; accepted: number; acceptedUsers: number }>();
    if (problemIds.length === 0) return result;
    const rows = await this.db
      .select({
        problemId: submissions.problemId,
        submissions: count(),
        accepted: sql<number>`count(*) filter (where ${submissions.verdict} = ${Verdict.AC})`.mapWith(Number),
        acceptedUsers:
          sql<number>`count(distinct ${submissions.userId}) filter (where ${submissions.verdict} = ${Verdict.AC})`.mapWith(
            Number,
          ),
      })
      .from(submissions)
      .where(and(inArray(submissions.problemId, problemIds), unfrozenFor(viewer)))
      .groupBy(submissions.problemId);
    for (const row of rows) result.set(row.problemId, row);
    return result;
  }

  /** The user's best finished verdict per problem (AC wins; otherwise any attempt). */
  async bestVerdicts(viewer: Actor, userId: number, problemIds?: number[]): Promise<Map<number, number>> {
    const result = new Map<number, number>();
    if (userId === GUEST.id || problemIds?.length === 0) return result;
    const rows = await this.db
      .select({ problemId: submissions.problemId, best: sql<number>`min(${submissions.verdict})`.mapWith(Number) })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          notInArray(submissions.verdict, [Verdict.Q, Verdict.JUDGING]),
          problemIds ? inArray(submissions.problemId, problemIds) : undefined,
          unfrozenFor(viewer),
        ),
      )
      .groupBy(submissions.problemId);
    for (const row of rows) result.set(row.problemId, row.best);
    return result;
  }

  async totalsOfUser(viewer: Actor, userId: number): Promise<{ submissions: number; accepted: number }> {
    const [row] = await this.db
      .select({
        submissions: count(),
        accepted: sql<number>`count(*) filter (where ${submissions.verdict} = ${Verdict.AC})`.mapWith(Number),
      })
      .from(submissions)
      .where(and(eq(submissions.userId, userId), unfrozenFor(viewer)));
    return row ?? { submissions: 0, accepted: 0 };
  }

  verdictHistogram(viewer: Actor, problemId: number) {
    return this.db
      .select({ verdict: submissions.verdict, count: count() })
      .from(submissions)
      .where(and(eq(submissions.problemId, problemId), unfrozenFor(viewer)))
      .groupBy(submissions.verdict)
      .orderBy(submissions.verdict);
  }

  /**
   * The problem's ranking: the first `limit` users by their best accepted
   * submission, the one with the least time, then memory, then the oldest.
   */
  fastestAccepted(viewer: Actor, problemId: number, limit: number) {
    const best = this.db
      .selectDistinctOn([submissions.userId], summaryColumns)
      .from(submissions)
      .innerJoin(problems, eq(problems.id, submissions.problemId))
      .innerJoin(users, eq(users.id, submissions.userId))
      .where(and(eq(submissions.problemId, problemId), eq(submissions.verdict, Verdict.AC), unfrozenFor(viewer)))
      .orderBy(asc(submissions.userId), asc(submissions.timeMs), asc(submissions.memoryKb), asc(submissions.id))
      .as('best');
    return this.db.select().from(best).orderBy(asc(best.timeMs), asc(best.memoryKb), asc(best.id)).limit(limit);
  }

  /**
   * Submissions in `[from, to)` that count towards a contest, oldest
   * first: in any variant of one of the language ids in `languages`, or in
   * any language when it is empty.
   */
  async forScoreboard(
    viewer: Actor,
    problemIds: number[],
    userIds: number[],
    from: Date,
    to: Date,
    languages: readonly LanguageFamily[],
  ): Promise<ScoreboardSubmission[]> {
    if (problemIds.length === 0 || userIds.length === 0) return [];
    return this.db
      .select({
        id: submissions.id,
        userId: submissions.userId,
        problemId: submissions.problemId,
        verdict: submissions.verdict,
        score: submissions.score,
        language: submissions.language,
        timeMs: submissions.timeMs,
        memoryKb: submissions.memoryKb,
        createdAt: submissions.createdAt,
      })
      .from(submissions)
      .where(
        and(
          inArray(submissions.problemId, problemIds),
          inArray(submissions.userId, userIds),
          gte(submissions.createdAt, from),
          lt(submissions.createdAt, to),
          inLanguages(languages),
          // Another contest's freeze may cover some of them.
          unfrozenFor(viewer),
        ),
      )
      .orderBy(asc(submissions.id));
  }
}
