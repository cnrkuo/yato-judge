// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { AccessLevel, LANGUAGES, Language, ScoreMode, UserLevel, Verdict } from '@yato/contract';
import { type ComponentProps, useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import Problem from './problem';

// Monaco cannot run in jsdom; the source stays a plain text box.
vi.mock('~/ui/code-editor.client', () => ({ mountCodeEditor: () => Promise.reject(new Error('no editor')) }));

// pdf.js cannot run in jsdom; a page of the PDF stands in for the viewer.
vi.mock('~/ui/pdf-viewer.client', () => ({
  default: ({ onError }: { onError: () => void }) => {
    useEffect(() => onError, [onError]);
    return <canvas data-testid="pdf-page" />;
  },
}));

const problem = (overrides: Record<string, unknown> = {}) => ({
  id: 3,
  title: 'Sum',
  canEdit: false,
  canSubmit: true,
  languages: LANGUAGES,
  scoreMode: ScoreMode.AVERAGE,
  subtasks: [],
  timeLimitMs: 1000,
  memoryLimitKb: 262144,
  hasChecker: false,
  strictOutput: false,
  contentAccess: AccessLevel.OPEN,
  owner: { id: 2, username: 'teacher' },
  ...overrides,
});

function open({
  given = {},
  statement = '<p>Add two numbers.</p>',
  attachments = [] as { name: string; size: number }[],
  verdicts = [] as { verdict: Verdict; count: number }[],
  loggedIn = true,
} = {}) {
  const props = {
    loaderData: {
      problem: problem(given),
      statement,
      stats: { verdicts, fastest: [] },
      attachments,
      contest: null,
    },
  } as unknown as ComponentProps<typeof Problem>;
  return renderPage(() => <Problem {...props} />, {
    root: { user: loggedIn ? { id: 1, username: 'alice', level: UserLevel.USER } : null },
  });
}

describe('problem page submit card', () => {
  it('asks a guest to log in and come back', async () => {
    await open({ given: { canSubmit: false }, loggedIn: false });
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login?next=/problems/3');
  });

  it('tells a user when submissions are closed', async () => {
    await open({ given: { canSubmit: false } });
    expect(screen.getByText('Submissions are closed for this problem.')).toBeTruthy();
  });

  it.each([
    [[Language.CPP], true],
    [LANGUAGES, false],
  ])('notes a limit on the languages only when there is one: %s', async (languages, said) => {
    await open({ given: { languages } });
    expect(screen.queryByText('Your contest allows only these languages.') !== null).toBe(said);
  });
});

describe('problem page', () => {
  it('says when there is no statement', async () => {
    await open({ statement: '' });
    expect(screen.getByText('This problem has no statement yet.')).toBeTruthy();
  });

  it.each([true, false])('offers to edit only to those who may (may edit: %s)', async (canEdit) => {
    await open({ given: { canEdit } });
    expect(screen.queryByRole('button', { name: 'Edit' }) !== null).toBe(canEdit);
  });

  it.each([
    [ScoreMode.GROUP_MIN, true],
    [ScoreMode.AVERAGE, false],
  ])('lists the subtasks under %s scoring: %s', async (scoreMode, listed) => {
    await open({ given: { scoreMode, subtasks: [{ name: 'Small', points: 40, testcases: ['small-*'] }] } });
    expect(screen.queryByRole('heading', { name: 'Subtasks' }) !== null).toBe(listed);
  });

  it('lists each attachment with its size, rounded up to whole KB', async () => {
    await open({ attachments: [{ name: 'figure.png', size: 1025 }] });
    const link = screen.getByRole('link', { name: 'figure.png' });
    expect([link.getAttribute('href'), link.parentElement?.textContent]).toEqual([
      '/problems/3/attachments/figure.png',
      'figure.png2 KB',
    ]);
  });

  it("shows each verdict's share of the submissions", async () => {
    await open({
      verdicts: [
        { verdict: Verdict.AC, count: 1 },
        { verdict: Verdict.WA, count: 2 },
      ],
    });
    const shares = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell').at(-1)?.textContent);
    expect(shares).toEqual(['33%', '67%']);
  });
});

describe('problem page PDF statement', () => {
  it('shows the PDF instead of the Markdown statement', async () => {
    await open({ given: { statementPdf: 's.pdf' }, statement: '<p>Add two numbers.</p>' });
    const link = await screen.findByRole('link', { name: 'Open the PDF' });
    expect(link.getAttribute('href')).toBe('/problems/3/attachments/s.pdf');
    expect(screen.queryByText('Add two numbers.')).toBeNull();
  });

  it('shows the Markdown statement when no PDF is set', async () => {
    await open({ given: { statementPdf: null } });
    expect(screen.getByText('Add two numbers.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open the PDF' })).toBeNull();
  });
});
