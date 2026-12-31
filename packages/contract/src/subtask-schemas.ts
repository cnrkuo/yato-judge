import './arktype-config.js';
import { type Type, type } from 'arktype';
import { MAX_PATTERN_LENGTH, MAX_PATTERNS_PER_SUBTASK, MAX_SUBTASKS } from './subtasks.js';

/** A subtask in a problem's package or editor: named, worth points, and selecting testcases by pattern. */
export const SubtaskSchema = type({
  name: type('string.trim').to('1 <= string <= 60'),
  points: 'number >= 0',
  testcases: type(`string <= ${MAX_PATTERN_LENGTH}`).array().atMostLength(MAX_PATTERNS_PER_SUBTASK),
});

/** Subtasks whose names are unique within the problem. */
export const SubtasksSchema = SubtaskSchema.array()
  .atMostLength(MAX_SUBTASKS)
  .narrow(
    (subtasks, ctx) =>
      new Set(subtasks.map((subtask) => subtask.name)).size === subtasks.length ||
      ctx.mustBe('subtasks with unique names'),
  ) as unknown as Type<{ name: string; points: number; testcases: string[] }[]>;

/** A subtask once its patterns name concrete testcases. */
export const ResolvedSubtaskSchema = type({
  name: 'string',
  points: 'number',
  /** Zero-based testcase ordinals, ascending and without duplicates. */
  ordinals: 'number.integer[]',
});
