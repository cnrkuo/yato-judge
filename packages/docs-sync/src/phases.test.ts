import { describe, expect, it } from 'vitest';
import { isDocPath, Review, Revision, Triage } from './phases.ts';

describe('isDocPath', () => {
  it.each(['docs/a.md', 'docs/diving-deeper/new-topic.md', 'docs/reference/contract.md'])('accepts %s', (path) => {
    expect(isDocPath(path)).toBe(true);
  });

  it.each(['../x.md', 'SECURITY.md', 'docs/../x.md', 'docs/A.md', 'docs/a.txt', 'docs//a.md'])('refuses %s', (path) => {
    expect(isDocPath(path)).toBe(false);
  });
});

describe('reply schemas', () => {
  it('accepts triage pages with an optional new flag', () => {
    expect(Triage.assert({ pages: [{ path: 'docs/a.md', reason: 'Changed.', new: true }] }).pages).toHaveLength(1);
  });

  it('accepts a revision with edits or with full content', () => {
    expect(Revision.assert({ edits: [{ find: 'a', replace: 'b' }], summary: 'Edited.' }).edits).toHaveLength(1);
    expect(Revision.assert({ content: '# Page', summary: 'Added.' }).content).toBe('# Page');
  });

  it('accepts a review with its problems', () => {
    expect(Review.assert({ approved: false, problems: ['Unsupported claim.'] }).problems).toEqual([
      'Unsupported claim.',
    ]);
  });
});
