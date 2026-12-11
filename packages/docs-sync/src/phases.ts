import { type } from 'arktype';

export const Triage = type({
  pages: type({ path: 'string', reason: 'string', 'new?': 'boolean' }).array(),
});

export const Revision = type({
  'edits?': type({ find: 'string', replace: 'string' }).array(),
  'content?': 'string',
  summary: 'string',
});

export const Review = type({ approved: 'boolean', problems: 'string[]' });

export type TriageReply = typeof Triage.infer;
export type RevisionReply = typeof Revision.infer;
export type ReviewReply = typeof Review.infer;

export const DOC_PATH = /^docs\/[a-z0-9-]+(\/[a-z0-9-]+)*\.md$/;

export function isDocPath(path: string): boolean {
  return DOC_PATH.test(path);
}
