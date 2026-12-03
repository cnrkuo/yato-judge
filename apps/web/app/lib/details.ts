import { AccessLevel, ContestStyle, type Language, languageName, ScoreMode } from '@yato/contract';
import { formatDuration, formatSeconds } from './time';

/**
 * The facts of the "Details" cards on the contest and problem pages, as
 * label and text. The pages add the people (organizer, author) as links.
 */

type Fact = [label: string, value: string];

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
      'Rules',
      contest.style === ContestStyle.IOI
        ? 'IOI'
        : // Exactly as the scoreboard counts it: "20 min", or "90 s" when not whole minutes.
          contest.penaltySec > 0
          ? `ICPC, ${formatSeconds(contest.penaltySec)} penalty`
          : 'ICPC, no penalty',
    ],
    ['Languages', contest.languages.length > 0 ? contest.languages.map(languageName).join(', ') : 'Any'],
    ['Cooldown', contest.submitCooldownSec > 0 ? formatSeconds(contest.submitCooldownSec) : 'None'],
    ['Freeze', contest.freezeSec > 0 ? `Last ${formatDuration(contest.freezeSec)}` : 'None'],
    ['Participants', String(contest.participants)],
  ];
}

export function problemDetails(problem: {
  timeLimitMs: number;
  memoryLimitKb: number;
  scoreMode: string;
  hasChecker: boolean;
  strictOutput: boolean;
  contentAccess: number;
}): Fact[] {
  return [
    ['Time limit', `${problem.timeLimitMs} ms`],
    ['Memory limit', `${Math.round(problem.memoryLimitKb / 1024)} MB`],
    ['Scoring', problem.scoreMode === ScoreMode.GROUP_MIN ? 'Subtasks' : 'Per testcase'],
    // Students need to know whether stray spaces and line breaks count.
    ['Checker', problem.hasChecker ? 'Special judge' : problem.strictOutput ? 'Exact match' : 'Standard'],
    ...(problem.contentAccess === AccessLevel.OPEN ? [] : [['Visibility', 'Hidden'] satisfies Fact]),
  ];
}
