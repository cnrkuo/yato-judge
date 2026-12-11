import { AccessLevel } from '@yato/contract';
import { m } from '~/paraglide/messages';

/** The problem editor's options for who may read a statement. */
export const ACCESS_OPTIONS: readonly (readonly [AccessLevel, () => string])[] = [
  [AccessLevel.OPEN, () => m.problem_access_everyone()],
  [AccessLevel.ADMIN, () => m.problem_access_admin()],
  [AccessLevel.HIDDEN, () => m.problem_access_hidden()],
];

/** A submitted access level; an unexpected value falls back to the most private one. */
export function parseAccess(value: FormDataEntryValue | null): AccessLevel {
  return ACCESS_OPTIONS.find(([level]) => String(level) === value)?.[0] ?? AccessLevel.HIDDEN;
}

/** A subtask: `[points, testcase count]`. */
export type ScoreGroup = [points: number, count: number];

/**
 * Subtasks written one per line as `<points> <testcase count>` (a comma also
 * separates). Blank lines are ignored. `null` when any line is malformed.
 */
export function parseScoreGroups(text: string): ScoreGroup[] | null {
  const groups: ScoreGroup[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const group = parseScoreGroup(line);
    if (!group) return null;
    groups.push(group);
  }
  return groups;
}

function parseScoreGroup(line: string): ScoreGroup | null {
  const fields = line.trim().split(/[\s,]+/);
  if (fields.length !== 2) return null;
  const [points, count] = fields.map(Number) as [number, number];
  const valid = points >= 0 && Number.isInteger(count) && count >= 1;
  return valid ? [points, count] : null;
}

/** The editor's text form of `parseScoreGroups`. */
export const formatScoreGroups = (groups: readonly (readonly [number, number])[]) =>
  groups.map(([points, count]) => `${points} ${count}`).join('\n');
