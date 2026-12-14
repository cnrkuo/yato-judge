import { AccessLevel, ContestStyle, type Language, languageName, ScoreMode } from '@yato/contract';
import { m } from '~/paraglide/messages';
import type { Fact } from '~/ui';
import { formatDuration, formatNumber, formatSeconds } from './time';

/**
 * The facts of the "Details" cards on the contest and problem pages, as
 * label and value. The pages add the people (organizer, author) as links;
 * quantities are marked `mono`.
 */

export function contestDetails(contest: {
  style: ContestStyle;
  penaltySec: number;
  languages: readonly Language[];
  submitCooldownSec: number;
  freezeSec: number;
  participants: number;
}): Fact[] {
  return [
    [
      m.contest_rules(),
      contest.style === ContestStyle.IOI
        ? m.contest_ioi()
        : // Exactly as the scoreboard counts it: "20 min", or "90 s" when not whole minutes.
          contest.penaltySec > 0
          ? m.contest_icpc_penalty({ penalty: formatSeconds(contest.penaltySec) })
          : m.contest_icpc_no_penalty(),
    ],
    [
      m.contest_languages_label(),
      contest.languages.length > 0 ? contest.languages.map(languageName).join(', ') : m.ui_any(),
    ],
    [
      m.contest_cooldown_label(),
      contest.submitCooldownSec > 0 ? formatSeconds(contest.submitCooldownSec) : m.ui_none(),
      contest.submitCooldownSec > 0 ? { mono: true } : undefined,
    ],
    [
      m.contest_freeze_label(),
      contest.freezeSec > 0 ? m.contest_freeze_last({ duration: formatDuration(contest.freezeSec) }) : m.ui_none(),
    ],
    [m.contest_participants(), formatNumber(contest.participants), { mono: true }],
  ];
}

export function problemDetails(problem: {
  timeLimitMs: number;
  memoryLimitKb: number;
  scoreMode: string;
  hasChecker: boolean;
  interactive: boolean;
  strictOutput: boolean;
  contentAccess: number;
}): Fact[] {
  return [
    [m.problem_time_limit(), m.problem_time_limit_ms({ count: formatNumber(problem.timeLimitMs) }), { mono: true }],
    [
      m.problem_memory_limit(),
      m.problem_memory_limit_mb({ count: formatNumber(Math.round(problem.memoryLimitKb / 1024)) }),
      { mono: true },
    ],
    [
      m.problem_scoring(),
      problem.scoreMode === ScoreMode.GROUP_MIN ? m.problem_scoring_subtasks() : m.problem_scoring_per_testcase(),
    ],
    // Students need to know whether stray spaces and line breaks count.
    [
      m.problem_checker(),
      problem.interactive
        ? m.problem_checker_interactive()
        : problem.hasChecker
          ? m.problem_checker_special()
          : problem.strictOutput
            ? m.problem_checker_exact()
            : m.problem_checker_standard(),
    ],
    ...(problem.contentAccess === AccessLevel.OPEN
      ? []
      : [[m.problem_visibility(), m.problem_visibility_hidden()] satisfies Fact]),
  ];
}
