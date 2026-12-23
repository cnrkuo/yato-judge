import { Inject, Injectable } from '@nestjs/common';
import { ContestProblemState, hostNumber, type LanguageFamily, PARTICIPATING_STATES } from '@yato/contract';
import { and, asc, count, desc, eq, gt, inArray, lte, ne, sql } from 'drizzle-orm';
import { GUEST } from '../../common/actor.js';
import { offsetOf, type PageInput } from '../../common/pagination.js';
import { type Database, DB } from '../../database/database.module.js';
import { contestProblems, contests, contestUsers, problems, users } from '../../database/schema.js';
import type { ContestEntry } from './grants.js';

export type ContestRow = typeof contests.$inferSelect;
export type NewContest = Omit<ContestRow, 'id' | 'createdAt'>;
export type ContestPatch = Partial<Omit<NewContest, 'ownerId'>>;
export interface ContestProblemInput {
  problemId: number;
  tag: string;
  state: number;
}

const participating = [...PARTICIPATING_STATES];

@Injectable()
export class ContestRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(page: PageInput) {
    const participants = sql<number>`(
      select count(*) from ${contestUsers}
      where ${contestUsers.contestId} = ${contests.id} and ${inArray(contestUsers.state, participating)}
    )`.mapWith(Number);
    const [rows, [total]] = await Promise.all([
      this.db
        .select({ contest: contests, participants })
        .from(contests)
        .orderBy(desc(contests.startAt), desc(contests.id))
        .limit(page.pageSize)
        .offset(offsetOf(page)),
      this.db.select({ n: count() }).from(contests),
    ]);
    return { rows, total: total?.n ?? 0 };
  }

  async findById(id: number) {
    const [row] = await this.db
      .select({ contest: contests, owner: { id: users.id, username: users.username } })
      .from(contests)
      .innerJoin(users, eq(users.id, contests.ownerId))
      .where(eq(contests.id, id));
    return row;
  }

  async create(data: NewContest, problemList: ContestProblemInput[]): Promise<number> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.insert(contests).values(data).returning({ id: contests.id });
      const id = row!.id;
      if (problemList.length > 0) {
        await tx.insert(contestProblems).values(problemList.map((p, priority) => ({ ...p, contestId: id, priority })));
      }
      return id;
    });
  }

  async update(id: number, patch: ContestPatch, problemList?: ContestProblemInput[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      if (Object.keys(patch).length > 0) await tx.update(contests).set(patch).where(eq(contests.id, id));
      if (problemList) {
        await tx.delete(contestProblems).where(eq(contestProblems.contestId, id));
        if (problemList.length > 0) {
          await tx
            .insert(contestProblems)
            .values(problemList.map((p, priority) => ({ ...p, contestId: id, priority })));
        }
      }
    });
  }

  /** All problems of a contest in display order, including hidden ones. */
  listProblems(contestId: number) {
    return this.db
      .select({
        problemId: contestProblems.problemId,
        tag: contestProblems.tag,
        state: contestProblems.state,
        title: problems.title,
        // Who may read the problem outside the contest (see `satisfies`).
        contentAccess: problems.contentAccess,
        ownerId: problems.ownerId,
        ownerLevel: users.level,
      })
      .from(contestProblems)
      .innerJoin(problems, eq(problems.id, contestProblems.problemId))
      .innerJoin(users, eq(users.id, problems.ownerId))
      .where(eq(contestProblems.contestId, contestId))
      .orderBy(asc(contestProblems.priority));
  }

  // -------------------------------------------------------------- participants

  async stateOf(contestId: number, userId: number): Promise<number | undefined> {
    if (userId === GUEST.id) return undefined;
    const [row] = await this.db
      .select({ state: contestUsers.state })
      .from(contestUsers)
      .where(and(eq(contestUsers.contestId, contestId), eq(contestUsers.userId, userId)));
    return row?.state;
  }

  /** The user's registration in the contest, with the host number their allowed IP gives them. */
  async registrationOf(contestId: number, userId: number): Promise<{ state: number; host: number | null } | undefined> {
    if (userId === GUEST.id) return undefined;
    const [row] = await this.db
      .select({ state: contestUsers.state, allowedNetworks: users.allowedNetworks })
      .from(contestUsers)
      .innerJoin(users, eq(users.id, contestUsers.userId))
      .where(and(eq(contestUsers.contestId, contestId), eq(contestUsers.userId, userId)));
    return row && { state: row.state, host: hostNumber(row.allowedNetworks) };
  }

  async setParticipant(contestId: number, userId: number, state: number, note?: string): Promise<void> {
    await this.db
      .insert(contestUsers)
      .values({ contestId, userId, state, note: note ?? '' })
      .onConflictDoUpdate({
        target: [contestUsers.contestId, contestUsers.userId],
        set: note === undefined ? { state } : { state, note },
      });
  }

  listParticipants(contestId: number) {
    return this.db
      .select({
        userId: users.id,
        username: users.username,
        nickname: users.nickname,
        state: contestUsers.state,
        note: contestUsers.note,
        allowedNetworks: users.allowedNetworks,
        createdAt: contestUsers.createdAt,
      })
      .from(contestUsers)
      .innerJoin(users, eq(users.id, contestUsers.userId))
      .where(eq(contestUsers.contestId, contestId))
      .orderBy(asc(contestUsers.createdAt));
  }

  /** Whether the user takes part in a contest that is running and allows the C++ reference; one is enough. */
  async referenceAllowed(userId: number, now: Date): Promise<boolean> {
    const [contest] = await this.db
      .select({ id: contests.id })
      .from(contestUsers)
      .innerJoin(contests, eq(contests.id, contestUsers.contestId))
      .where(
        and(
          eq(contestUsers.userId, userId),
          inArray(contestUsers.state, participating),
          eq(contests.cppReference, true),
          lte(contests.startAt, now),
          gt(contests.endAt, now),
        ),
      )
      .limit(1);
    return contest !== undefined;
  }

  // ------------------------------------------------------ problem access grants

  /**
   * The started contests that list `problemId` visibly and have `userId` as
   * a participant; `contestGrant()` turns them into access rights and
   * language restrictions.
   */
  async entriesFor(userId: number, problemId: number, now: Date): Promise<ContestEntry[]> {
    if (userId === GUEST.id) return [];
    const rows = await this.db
      .select({
        contestId: contests.id,
        tag: contestProblems.tag,
        allowedNetworks: users.allowedNetworks,
        endAt: contests.endAt,
        problemState: contestProblems.state,
        languages: contests.languages,
        submitCooldownSec: contests.submitCooldownSec,
      })
      .from(contestProblems)
      .innerJoin(contests, eq(contests.id, contestProblems.contestId))
      .innerJoin(contestUsers, and(eq(contestUsers.contestId, contests.id), eq(contestUsers.userId, userId)))
      .innerJoin(users, eq(users.id, contestUsers.userId))
      .where(
        and(
          eq(contestProblems.problemId, problemId),
          ne(contestProblems.state, ContestProblemState.HIDDEN),
          inArray(contestUsers.state, participating),
          lte(contests.startAt, now),
        ),
      );
    if (rows.length === 0) return [];
    // Every problem sharing the tag in those contests, hidden ones too: they pick the variant.
    const slots = await this.db
      .select({ contestId: contestProblems.contestId, tag: contestProblems.tag, problemId: contestProblems.problemId })
      .from(contestProblems)
      .where(
        inArray(
          contestProblems.contestId,
          rows.map((row) => row.contestId),
        ),
      )
      .orderBy(asc(contestProblems.priority));
    return rows.map(({ contestId, tag, allowedNetworks, languages, ...row }) => ({
      ...row,
      languages: languages as LanguageFamily[],
      host: hostNumber(allowedNetworks),
      problemId,
      variantProblemIds: slots.filter((p) => p.contestId === contestId && p.tag === tag).map((p) => p.problemId),
    }));
  }
}
