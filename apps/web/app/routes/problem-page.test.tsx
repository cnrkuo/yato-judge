// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { AccessLevel, ContestPhase, LANGUAGES, Language, ScoreMode, UserLevel, Verdict } from '@yato/contract';
import { type ComponentProps, useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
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

/** Contest 9, which has this problem as A. */
const contest = {
  id: 9,
  title: 'Weekly',
  problems: [{ problemId: 3, tag: 'A', title: 'Sum' }],
  scoreboard: true,
  reference: false,
  phase: ContestPhase.RUNNING,
  startsAt: '2026-12-01T09:00:00.000Z',
  endsAt: '2099-12-01T09:00:00.000Z',
};

function open({
  given = {},
  statement = '<p>Add two numbers.</p>',
  attachments = [] as { name: string; size: number }[],
  verdicts = [] as { verdict: Verdict; count: number }[],
  loggedIn = true,
  inContest = false,
} = {}) {
  const props = {
    loaderData: {
      problem: problem(given),
      statement,
      stats: { verdicts, fastest: [] },
      attachments,
      contest: inContest ? contest : null,
    },
  } as unknown as ComponentProps<typeof Problem>;
  return renderPage(() => <Problem {...props} />, {
    root: { user: loggedIn ? { id: 1, username: 'alice', level: UserLevel.USER } : null },
  });
}

/** The page header: the title, its meta line and any actions, not the tabs below it. */
const pageHeader = () => screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;

describe('problem page header', () => {
  it.each([true, false])('tabs Statement and Submissions, plus Edit for editors (may edit: %s)', async (canEdit) => {
    await open({ given: { canEdit } });
    const tabs = within(screen.getByRole('navigation', { name: 'Problem: Sum' })).getAllByRole('link');
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute('href'), tab.getAttribute('aria-current')])).toEqual([
      ['Statement', '/problems/3', 'page'],
      ['Submissions', '/submissions?problem=3', null],
      ...(canEdit ? [['Edit', '/problems/3/edit', null]] : []),
    ]);
  });

  it('no header buttons for navigation', async () => {
    await open({ given: { canEdit: true } });
    expect(within(pageHeader()).queryAllByRole('button')).toEqual([]);
  });

  it.each([
    [false, '#3 Sum'],
    [true, 'A · Sum'],
  ])(
    'names the problem by its letter in a contest, by its number outside one (in a contest: %s)',
    async (inContest, title) => {
      await open({ inContest });
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
    },
  );

  it('gives the limits, scoring and checker under the title', async () => {
    await open();
    expect(within(pageHeader()).getByText(/ms ·/).textContent).toBe(
      '1,000 ms · 256 MB · Per testcase · Standard checker',
    );
  });
});

describe('problem page submit card', () => {
  it('the submit footer holds the language select, Load from file and Submit', async () => {
    await open();
    const select = screen.getByRole('combobox', { name: 'Language' });
    const load = screen.getByLabelText('Load from file');
    const submit = screen.getByRole('button', { name: 'Submit' });
    // The smallest box around all three: the footer row, below the code.
    let footer = select.parentElement;
    while (footer && !(footer.contains(load) && footer.contains(submit))) footer = footer.parentElement;
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect({
      belowTheCode: footer?.contains(document.querySelector('textarea[name="code"]')),
      inOrder: follows(select, load) && follows(load, submit),
      loadIsSecondary: load.closest('label')?.className.startsWith(css.button({ variant: 'secondary' })),
      submitIsPrimary: submit.className === css.button(),
      oneFilePicker: document.querySelectorAll('input[type="file"]').length,
    }).toEqual({ belowTheCode: false, inOrder: true, loadIsSecondary: true, submitIsPrimary: true, oneFilePicker: 1 });
  });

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
