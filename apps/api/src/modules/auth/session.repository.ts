import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, lt } from 'drizzle-orm';
import { type Database, DB } from '../../database/database.module.js';
import { sessions, users } from '../../database/schema.js';
import type { UserRow } from '../user/user.repository.js';

@Injectable()
export class SessionRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Opens a session for `user`, unless their password is no longer the one
   * `user.passwordHash` holds; returns whether it did. Checking a password
   * takes a while, and a change meanwhile has already ended the sessions it
   * could see. The row lock orders the two: a change either comes first and is
   * seen here, or waits and then ends this session too.
   */
  async create(tokenHash: string, user: Pick<UserRow, 'id' | 'passwordHash'>, expiresAt: Date): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [unchanged] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
        .for('share');
      if (!unchanged) return false;
      await tx.insert(sessions).values({ tokenHash, userId: user.id, expiresAt });
      return true;
    });
  }

  /** Returns the owner of a live session, or `undefined` when unknown or expired. */
  async findUser(tokenHash: string): Promise<UserRow | undefined> {
    const [row] = await this.db
      .select({ user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())));
    return row?.user;
  }

  async delete(tokenHash: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  async deleteByUser(userId: number): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  async deleteExpired(): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  }
}
