// @vitest-environment jsdom

import { screen } from '@testing-library/react';
import { UserLevel } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import { ContestNav, type ContestNavData, inContest } from './contest-nav';

const contest: ContestNavData = {
  id: 9,
  title: 'Weekly',
  problems: [
    { problemId: 12, tag: 'A', title: 'Sum' },
    { problemId: 15, tag: 'B', title: 'Paths' },
  ],
  scoreboard: true,
};

const user = { id: 1, username: 'ann lee', level: UserLevel.USER };

// The bar's links look like buttons, and say so (`ButtonLink`).
describe('ContestNav', () => {
  it("links the contest's problems inside the contest, marking the current one", async () => {
    await renderPage(() => <ContestNav contest={contest} current={15} />);
    const b = screen.getByRole('button', { name: 'B' });
    expect({
      href: b.getAttribute('href'),
      current: b.getAttribute('aria-current'),
      other: screen.getByRole('button', { name: 'A' }).getAttribute('aria-current'),
    }).toEqual({ href: '/problems/15?contest=9', current: 'page', other: null });
  });

  it('offers the scoreboard only when the viewer may open it', async () => {
    await renderPage(() => <ContestNav contest={{ ...contest, scoreboard: false }} />);
    expect(screen.queryByRole('button', { name: 'Scoreboard' })).toBeNull();
  });

  it('links a logged-in viewer to their own submissions in the contest', async () => {
    await renderPage(() => <ContestNav contest={contest} />, { root: { user } });
    expect(screen.getByRole('button', { name: 'My submissions' }).getAttribute('href')).toBe(
      '/submissions?contest=9&user=ann%20lee',
    );
  });

  it('offers guests no submissions of their own', async () => {
    await renderPage(() => <ContestNav contest={contest} />);
    expect(screen.queryByRole('button', { name: 'My submissions' })).toBeNull();
  });
});

describe('inContest', () => {
  it('keeps a page in its contest, and adds nothing outside one', () => {
    expect([inContest({ id: 9 }), inContest(null)]).toEqual(['?contest=9', '']);
  });
});
