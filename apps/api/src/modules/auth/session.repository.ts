import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { type Database, DB } from '../../database/database.module.js';
import { sessions, users } from '../../database/schema.js';
import type { UserRow } from '../user/user.repository.js';

/** What a session is used from; browser and system are null when the client does not say. */
export interface SessionUse {
  address: string;
  browser: string | null;
  system: string | null;
}

@Injectable()
export class SessionRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Opens a session for `user`, active as of now, unless their password is no
   * longer the one `user.passwordHash` holds; returns whether it did. Checking
   * a password takes a while, and a change meanwhile has already ended the
   * sessions it could see. The row lock orders the two: a change either comes
   * first and is seen here, or waits and then ends this session too.
   */
  async create(
    tokenHash: string,
    user: Pick<UserRow, 'id' | 'passwordHash'>,
    expiresAt: Date,
    use: SessionUse,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [unchanged] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
        .for('share');
      if (!unchanged) return false;
      await tx.insert(sessions).values({ tokenHash, userId: user.id, expiresAt, ...use, lastActiveAt: new Date() });
      return true;
    });
  }

  /**
   * Returns the owner of a live session and when its use was last recorded
   * (null: never), or `undefined` when unknown or expired.
   */
  async find(tokenHash: string): Promise<{ user: UserRow; lastActiveAt: Date | null } | undefined> {
    const [row] = await this.db
      .select({ user: users, lastActiveAt: sessions.lastActiveAt })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())));
    return row;
  }

  /**
   * Records what a session is used from, as of now, unless a record made after
   * `olderThan` is there. The update itself checks, so of several requests
   * arriving together only the first writes.
   */
  async recordUse(tokenHash: string, use: SessionUse, olderThan: Date): Promise<void> {
    await this.db
      .update(sessions)
      .set({ ...use, lastActiveAt: new Date() })
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          or(isNull(sessions.lastActiveAt), lte(sessions.lastActiveAt, olderThan)),
        ),
      );
  }

  /** The live sessions of a user, the most recently active first; those never recorded last, newest sign-in first. */
  async listByUser(userId: number) {
    return this.db
      .select({
        id: sessions.id,
        tokenHash: sessions.tokenHash,
        address: sessions.address,
        browser: sessions.browser,
        system: sessions.system,
        createdAt: sessions.createdAt,
        lastActiveAt: sessions.lastActiveAt,
      })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
      .orderBy(sql`${sessions.lastActiveAt} desc nulls last`, desc(sessions.createdAt));
  }

  async delete(tokenHash: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  /** Ends the session `id` if it is the user's; does nothing when it is not, or is already gone. */
  async deleteOwn(userId: number, id: string): Promise<void> {
    await this.db.delete(sessions).where(and(eq(sessions.id, id), eq(sessions.userId, userId)));
  }

  async deleteByUser(userId: number): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  async deleteExpired(): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  }
}
