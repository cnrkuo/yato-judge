import { Inject, Injectable } from '@nestjs/common';
import { UserLevel } from '@yato/contract';
import { and, count, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { likePattern } from '../../common/like.js';
import { offsetOf, type PageInput } from '../../common/pagination.js';
import { type Database, DB } from '../../database/database.module.js';
import { sessions, users } from '../../database/schema.js';

export type UserRow = typeof users.$inferSelect;
export type NewUser = Pick<UserRow, 'email' | 'username' | 'passwordHash' | 'level'> &
  Partial<Pick<UserRow, 'allowedNetworks'>>;
export type UserPatch = Partial<
  Pick<
    UserRow,
    | 'username'
    | 'nickname'
    | 'introduction'
    | 'avatarUrl'
    | 'passwordHash'
    | 'level'
    | 'allowedNetworks'
    | 'locale'
    | 'theme'
  >
>;

@Injectable()
export class UserRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async findById(id: number): Promise<UserRow | undefined> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id));
    return row;
  }

  /** Usernames are unique without regard to case, so the lookup ignores it. */
  async findByUsername(username: string): Promise<UserRow | undefined> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.username})`, username.toLowerCase()));
    return row;
  }

  async findByUsernames(usernames: string[]): Promise<UserRow[]> {
    if (usernames.length === 0) return [];
    const lower = usernames.map((username) => username.toLowerCase());
    return this.db
      .select()
      .from(users)
      .where(inArray(sql`lower(${users.username})`, lower));
  }

  /** Looks a user up by e-mail or username (both case-insensitive). */
  async findByIdentifier(identifier: string): Promise<UserRow | undefined> {
    const needle = identifier.toLowerCase();
    const [row] = await this.db
      .select()
      .from(users)
      .where(or(eq(sql`lower(${users.email})`, needle), eq(sql`lower(${users.username})`, needle)));
    return row;
  }

  /** Which of a new account's identifiers is already in use, if any (case-insensitive). */
  async registrationClash(email: string, username: string): Promise<'email' | 'username' | null> {
    const [clash] = await this.db
      .select({ email: users.email })
      .from(users)
      .where(
        or(
          eq(sql`lower(${users.email})`, email.toLowerCase()),
          eq(sql`lower(${users.username})`, username.toLowerCase()),
        ),
      )
      .limit(1);
    if (!clash) return null;
    return clash.email.toLowerCase() === email.toLowerCase() ? 'email' : 'username';
  }

  /** Whether another account than `exceptUserId` already uses `username` (case-insensitive). */
  async usernameTaken(username: string, exceptUserId: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(sql`lower(${users.username})`, username.toLowerCase()), ne(users.id, exceptUserId)))
      .limit(1);
    return row !== undefined;
  }

  /**
   * Creates a self-registered account; the very first one becomes the site
   * owner. Registrations take a lock for this, so of several that arrive at an
   * empty table only one finds it empty.
   */
  async register(data: Omit<NewUser, 'level'>): Promise<UserRow> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('users.register'))`);
      const [anyone] = await tx.select({ id: users.id }).from(users).limit(1);
      const level = anyone ? UserLevel.USER : UserLevel.ROOT;
      const [row] = await tx
        .insert(users)
        .values({ ...data, level })
        .returning();
      return row!;
    });
  }

  async update(id: number, patch: UserPatch): Promise<UserRow | undefined> {
    const [row] = await this.db.update(users).set(patch).where(eq(users.id, id)).returning();
    return row;
  }

  /**
   * Saves a change that must shut other sessions out, such as a new password,
   * and ends the user's sessions, all but the one with `keepTokenHash`. In one
   * transaction: the change never stands with the old sessions still open.
   *
   * With `ifPasswordHash`, does neither unless that is still the stored hash,
   * so of two changes made from the same password only one goes through.
   * Returns whether the change was saved.
   */
  async updateAndEndSessions(
    id: number,
    patch: UserPatch,
    { keepTokenHash, ifPasswordHash }: { keepTokenHash?: string; ifPasswordHash?: string } = {},
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [saved] = await tx
        .update(users)
        .set(patch)
        .where(and(eq(users.id, id), ifPasswordHash ? eq(users.passwordHash, ifPasswordHash) : undefined))
        .returning({ id: users.id });
      if (!saved) return false;
      await tx
        .delete(sessions)
        .where(and(eq(sessions.userId, id), keepTokenHash ? ne(sessions.tokenHash, keepTokenHash) : undefined));
      return true;
    });
  }

  /** Creates every account in one transaction: all of them, or none. */
  async createMany(rows: NewUser[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.transaction(async (tx) => {
      await tx.insert(users).values(rows);
    });
  }

  /** Which of these usernames and e-mail addresses are taken (compared case-insensitively). */
  async clashes(usernames: string[], emails: string[]): Promise<{ usernames: string[]; emails: string[] }> {
    if (usernames.length === 0 && emails.length === 0) return { usernames: [], emails: [] };
    const lower = (values: string[]) => values.map((value) => value.toLowerCase());
    const rows = await this.db
      .select({ username: users.username, email: users.email })
      .from(users)
      .where(
        or(
          inArray(sql`lower(${users.username})`, lower(usernames)),
          inArray(sql`lower(${users.email})`, lower(emails)),
        ),
      );
    const taken = {
      usernames: new Set(rows.map((r) => r.username.toLowerCase())),
      emails: new Set(rows.map((r) => r.email.toLowerCase())),
    };
    return {
      usernames: usernames.filter((name) => taken.usernames.has(name.toLowerCase())),
      emails: emails.filter((email) => taken.emails.has(email.toLowerCase())),
    };
  }

  async list(page: PageInput, search?: string): Promise<{ rows: UserRow[]; total: number }> {
    const pattern = search ? likePattern(search) : undefined;
    const where = pattern ? or(ilike(users.username, pattern), ilike(users.email, pattern)) : undefined;
    const [rows, [total]] = await Promise.all([
      this.db.select().from(users).where(where).orderBy(users.id).limit(page.pageSize).offset(offsetOf(page)),
      this.db.select({ n: count() }).from(users).where(where),
    ]);
    return { rows, total: total?.n ?? 0 };
  }
}
