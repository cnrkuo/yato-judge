import './arktype-config.js';
import { type } from 'arktype';
import { ProblemTagsSchema } from './schemas.js';
import { SubtasksSchema } from './subtask-schemas.js';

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
