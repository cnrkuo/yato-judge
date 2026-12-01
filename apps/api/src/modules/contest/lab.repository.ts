import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { type Database, DB } from '../../database/database.module.js';
import { contestSightings, contests, contestUsers, users } from '../../database/schema.js';

/** Running at `now`, with lab networks: the contests that restrict where accounts are used. */
const runningLab = (now: Date) =>
  and(lte(contests.startAt, now), gt(contests.endAt, now), sql`cardinality(${contests.labNetworks}) > 0`);

/** Lab exams: who is registered in a running one, host numbers, and where accounts were seen. */
@Injectable()
export class LabRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** The running contests with lab networks that `userId` is registered in, in any state. */
  runningLabContests(userId: number, now: Date) {
    return this.db
      .select({
        contestId: contests.id,
        title: contests.title,
        labNetworks: contests.labNetworks,
        state: contestUsers.state,
        host: contestUsers.host,
      })
      .from(contestUsers)
      .innerJoin(contests, eq(contests.id, contestUsers.contestId))
      .where(and(eq(contestUsers.userId, userId), runningLab(now)));
  }

  /** Every running contest with lab networks. */
  labContestsAt(now: Date) {
    return this.db
      .select({ contestId: contests.id, labNetworks: contests.labNetworks })
      .from(contests)
      .where(runningLab(now));
  }

  /** Records the participant's host number, unless they already have one. */
  async claimHost(contestId: number, userId: number, host: number): Promise<void> {
    await this.db
      .update(contestUsers)
      .set({ host })
      .where(and(eq(contestUsers.contestId, contestId), eq(contestUsers.userId, userId), isNull(contestUsers.host)));
  }

  /** Notes that `userId` was at `address` at `at`. */
  async sighted(contestId: number, userId: number, address: string, at: Date): Promise<void> {
    await this.db
      .insert(contestSightings)
      .values({ contestId, userId, address, firstSeenAt: at, lastSeenAt: at })
      .onConflictDoUpdate({
        target: [contestSightings.contestId, contestSightings.userId, contestSightings.address],
        set: { lastSeenAt: at },
      });
  }

  /** Everyone seen at the contest's lab addresses, oldest sighting first. */
  sightings(contestId: number) {
    return this.db
      .select({
        userId: users.id,
        username: users.username,
        nickname: users.nickname,
        address: contestSightings.address,
        firstSeenAt: contestSightings.firstSeenAt,
        lastSeenAt: contestSightings.lastSeenAt,
      })
      .from(contestSightings)
      .innerJoin(users, eq(users.id, contestSightings.userId))
      .where(eq(contestSightings.contestId, contestId))
      .orderBy(asc(contestSightings.firstSeenAt));
  }
}
