import { ContestProblemState, familyOf, LANGUAGES, type Language, type LanguageFamily } from '@yato/contract';
import { variantOf } from './variants.js';

/** A contest that lists a problem and that a user takes part in. */
export interface ContestEntry {
  endAt: Date;
  /** How the contest lists the problem (`ContestProblemState`). */
  problemState: number;
  /** Languages (`LanguageFamily` ids) the contest allows, each with all its variants; empty when it allows any. */
  languages: readonly LanguageFamily[];
  /** Seconds between a participant's submissions; null for the site's default. */
  submitCooldownSec: number | null;
  problemId: number;
  /** Every problem of its slot (its tag) in the contest, in order; just `problemId` for most. */
  variantProblemIds: readonly number[];
  /** The participant's host number in the contest, which picks their variant. */
  host: number | null;
}

export interface ContestGrant {
  read: boolean;
  submit: boolean;
  /** Languages a submission to the problem may use. */
  languages: readonly Language[];
  /**
   * The submission cooldown of each running contest the submission counts
   * for (null where it keeps the site's default); empty when there is none.
   */
  cooldowns: readonly (number | null)[];
}

export const NO_GRANT: ContestGrant = { read: false, submit: false, languages: LANGUAGES, cooldowns: [] };

/**
 * What the user's running contests allow on a problem that may be hidden
 * from the public: reading it while the contest runs (once it ends, a hidden
 * problem is closed to participants again), and submitting unless the
 * contest made the problem read-only.
 * `entries` only holds contests that have started, list the problem
 * visibly and have the user as a participant.
 *
 * In a slot with variants (one tag on several problems), only the
 * participant's own variant counts as listing the problem.
 *
 * Languages are the other way round. A submission counts for every running
 * contest that lists the problem, whichever page it came from, so it must
 * use a language each of them allows, and wait out each one's submission
 * cooldown. Contests that have ended no longer restrict anything.
 */
export function contestGrant(entries: readonly ContestEntry[], now: Date): ContestGrant {
  // A slot with variants opens only the participant's own problem.
  const own = entries.filter((entry) => variantOf(entry.variantProblemIds, entry.host) === entry.problemId);
  if (own.length === 0) return NO_GRANT;
  const running = own.filter((entry) => now < entry.endAt);
  if (running.length === 0) return NO_GRANT;
  return {
    read: true,
    submit: running.some((entry) => entry.problemState === ContestProblemState.NORMAL),
    languages: LANGUAGES.filter((language) =>
      running.every((entry) => entry.languages.length === 0 || entry.languages.includes(familyOf(language))),
    ),
    cooldowns: running.map((entry) => entry.submitCooldownSec),
  };
}
