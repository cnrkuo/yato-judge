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

/** A subtask: a name, its points, and testcase-name patterns (`*` matches anything). */
export interface Subtask {
  name: string;
  points: number;
  testcases: string[];
}

/**
 * Subtasks written one per line as `<name> | <points> | <pattern> <pattern>…`.
 * Blank lines are ignored; a subtask may have no patterns. `null` when any
 * line is malformed.
 */
export function parseSubtasks(text: string): Subtask[] | null {
  const subtasks: Subtask[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const fields = line.split('|');
    if (fields.length !== 3) return null;
    const name = (fields[0] ?? '').trim();
    const pointsText = (fields[1] ?? '').trim();
    const points = Number(pointsText);
    const testcases = (fields[2] ?? '').trim().split(/\s+/).filter(Boolean);
    if (name.length < 1 || name.length > 60) return null;
    if (pointsText === '' || !Number.isFinite(points) || points < 0) return null;
    subtasks.push({ name, points, testcases });
  }
  return subtasks;
}

/** The editor's text form of `parseSubtasks`, one subtask per line. */
export const formatSubtasks = (subtasks: readonly Subtask[]) =>
  subtasks
    .map(
      ({ name, points, testcases }) => `${name} | ${points} |${testcases.length > 0 ? ` ${testcases.join(' ')}` : ''}`,
    )
    .join('\n');
