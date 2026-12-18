import { type } from 'arktype';
import { ProblemTagsSchema } from './schemas.js';
import { type ResolvedSubtask, SubtasksSchema } from './subtasks.js';

export { SubtaskSchema, SubtasksSchema } from './subtasks.js';

/** The only package format this version reads and writes. */
export const PACKAGE_FORMAT = 'yato/1';

const VisibilitySchema = type({
  statement: type.enumerated('open', 'admin', 'hidden').default('hidden'),
  source_code: type.enumerated('open', 'hidden').default('hidden'),
});

/**
 * `problem.yaml` at the root of a problem package, after defaults. Every key
 * but `format` and `title` may be omitted. Visibility stays in the package's
 * words; the API maps them to access levels.
 */
export const ProblemManifestSchema = type({
  format: type(`"${PACKAGE_FORMAT}"`),
  title: type('string.trim').to('1 <= string <= 200'),
  tags: ProblemTagsSchema.default(() => []),
  time_limit_ms: type('100 <= number.integer <= 60000').default(1000),
  memory_limit_mb: type('4 <= number.integer <= 4096').default(256),
  strict_output: type('boolean').default(true),
  /** A file in `attachments/` ending in `.pdf`, or null for the Markdown statement. */
  statement_pdf: type('string | null')
    .narrow((value, ctx) => value === null || /\.pdf$/i.test(value) || ctx.mustBe('a PDF file name'))
    .default(null),
  visibility: VisibilitySchema.default(() => ({ statement: 'hidden' as const, source_code: 'hidden' as const })),
  submit_open: type('boolean').default(false),
  scoring: type.enumerated('per-testcase', 'subtasks').default('per-testcase'),
  subtasks: SubtasksSchema.default(() => []),
}).narrow(
  (manifest, ctx) =>
    manifest.scoring !== 'subtasks' || manifest.subtasks.length > 0 || ctx.mustBe('at least one subtask'),
);

export type ProblemManifest = typeof ProblemManifestSchema.infer;

/**
 * Whether a testcase name matches a pattern: `*` matches any run of
 * characters and everything else matches literally, `.` included.
 *
 * This walks the strings with two pointers instead of building a regular
 * expression: a pattern with many stars makes a backtracking regular
 * expression take polynomial time, which would stall the API and editor.
 */
export function matchesTestcase(pattern: string, name: string): boolean {
  let p = 0;
  let n = 0;
  let star = -1;
  let mark = 0;
  while (n < name.length) {
    if (pattern[p] === '*') {
      star = p++;
      mark = n;
    } else if (p < pattern.length && pattern[p] === name[n]) {
      p++;
      n++;
    } else if (star >= 0) {
      p = star + 1;
      n = ++mark;
    } else {
      return false;
    }
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}

/**
 * Each subtask's matching testcase ordinals, ascending, without duplicates.
 * Testcases may belong to several subtasks; a subtask whose patterns match
 * nothing keeps an empty list and earns nothing.
 */
export function resolveSubtasks(
  subtasks: readonly { name: string; points: number; testcases: readonly string[] }[],
  testcases: readonly { name: string; ordinal: number }[],
): ResolvedSubtask[] {
  return subtasks.map(({ name, points, testcases: patterns }) => {
    const ordinals = testcases
      .filter((testcase) => patterns.some((pattern) => matchesTestcase(pattern, testcase.name)))
      .map((testcase) => testcase.ordinal);
    return { name, points, ordinals: [...new Set(ordinals)].sort((a, b) => a - b) };
  });
}
