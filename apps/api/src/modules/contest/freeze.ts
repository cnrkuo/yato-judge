import { ContestProblemState, PARTICIPATING_STATES } from '@yato/contract';
import { type SQL, sql } from 'drizzle-orm';
import { type Actor, isAdmin } from '../../common/actor.js';
import { languageFamilyOf } from '../../common/language-family.js';
import { contestProblems, contests, contestUsers, submissions } from '../../database/schema.js';

/**
 * Condition on `submissions` rows whose outcome the actor may learn, to be
 * part of every query that tells one user how another did: a frozen
 * scoreboard keeps nothing secret if the same results show elsewhere.
 *
 * Held back is what the scoreboard leaves out while frozen: a participant's
 * submission to one of the contest's problems, in a language it counts, made
 * in its last `freezeSec` seconds. As on the scoreboard, that lasts past the
 * end, until the freeze is set to 0. Authors always see their own, and
 * administrators everything (`undefined`: no condition).
 */
export function unfrozenFor(actor: Actor): SQL | undefined {
  if (isAdmin(actor)) return undefined;
  const participating = sql.join(
    PARTICIPATING_STATES.map((state) => sql`${state}`),
    sql`, `,
  );
  return sql`not exists (
    select 1 from ${contests}
    join ${contestProblems} on ${contestProblems.contestId} = ${contests.id}
    join ${contestUsers} on ${contestUsers.contestId} = ${contests.id}
    where ${submissions.userId} <> ${actor.id}
      and ${contests.freezeSec} > 0
      and ${contestProblems.problemId} = ${submissions.problemId}
      and ${contestProblems.state} <> ${ContestProblemState.HIDDEN}
      and ${contestUsers.userId} = ${submissions.userId}
      and ${contestUsers.state} in (${participating})
      and ${submissions.createdAt} >= greatest(${contests.startAt}, ${contests.endAt} - make_interval(secs => ${contests.freezeSec}))
      and ${submissions.createdAt} < ${contests.endAt}
      and (cardinality(${contests.languages}) = 0 or ${languageFamilyOf(submissions.language)} = any(${contests.languages}))
  )`;
}
