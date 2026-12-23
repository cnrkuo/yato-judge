import { AccessLevel, ContestStyle, familyName, type LanguageFamily, ScoreMode } from '@yato/contract';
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
  languages: readonly LanguageFamily[];
  cppReference: boolean;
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
      contest.languages.length > 0 ? contest.languages.map(familyName).join(', ') : m.ui_any(),
    ],
    [
      m.contest_cpp_reference_label(),
      contest.cppReference ? m.contest_cpp_reference_allowed() : m.contest_cpp_reference_not_allowed(),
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

interface ProblemFacts {
  timeLimitMs: number;
  memoryLimitKb: number;
  scoreMode: string;
  hasChecker: boolean;
  interactive: boolean;
  strictOutput: boolean;
}

const timeLimit = (problem: ProblemFacts) => m.problem_time_limit_ms({ count: formatNumber(problem.timeLimitMs) });
const memoryLimit = (problem: ProblemFacts) =>
  m.problem_memory_limit_mb({ count: formatNumber(Math.round(problem.memoryLimitKb / 1024)) });
const scoring = (problem: ProblemFacts) =>
  problem.scoreMode === ScoreMode.GROUP_MIN ? m.problem_scoring_subtasks() : m.problem_scoring_per_testcase();
type Checker = 'interactive' | 'special' | 'exact' | 'standard';
const checkerOf = (problem: ProblemFacts): Checker =>
  problem.interactive ? 'interactive' : problem.hasChecker ? 'special' : problem.strictOutput ? 'exact' : 'standard';
const CHECKER_NAME: Record<Checker, () => string> = {
  interactive: () => m.problem_checker_interactive(),
  special: () => m.problem_checker_special(),
  exact: () => m.problem_checker_exact(),
  standard: () => m.problem_checker_standard(),
};

export function problemDetails(problem: ProblemFacts & { contentAccess: number }): Fact[] {
  return [
    [m.problem_time_limit(), timeLimit(problem), { mono: true }],
    [m.problem_memory_limit(), memoryLimit(problem), { mono: true }],
    [m.problem_scoring(), scoring(problem)],
    // Students need to know whether stray spaces and line breaks count.
    [m.problem_checker(), CHECKER_NAME[checkerOf(problem)]()],
    ...(problem.contentAccess === AccessLevel.OPEN
      ? []
      : [[m.problem_visibility(), m.problem_visibility_hidden()] satisfies Fact]),
  ];
}

/**
 * The problem page's meta line: "1,000 ms · 256 MB · Per testcase ·
 * Standard checker". Without its label, the standard checker says what it is.
 */
export function problemSummary(problem: ProblemFacts): string {
  const checker = checkerOf(problem);
  return [
    timeLimit(problem),
    memoryLimit(problem),
    scoring(problem),
    checker === 'standard' ? m.problem_meta_checker_standard() : CHECKER_NAME[checker](),
  ].join(' · ');
}
