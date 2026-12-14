// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import ProblemTestcase from './problem-testcase';

type File = { kind: 'input' | 'answer'; size: number; truncated: boolean; binary: boolean; html: string | null };

const input = (overrides: Partial<File> = {}): File => ({
  kind: 'input',
  size: 4,
  truncated: false,
  binary: false,
  html: '<pre>1 2</pre>',
  ...overrides,
});

function open({ file = input(), previous = null as number | null, next = null as number | null } = {}) {
  const props = {
    loaderData: {
      problem: { id: 3, title: 'Sum' },
      testcase: { id: 8, ordinal: 1, name: 'sample' },
      count: 3,
      previous,
      next,
      files: [file],
    },
  } as unknown as ComponentProps<typeof ProblemTestcase>;
  return renderPage(() => <ProblemTestcase {...props} />);
}

describe('testcase page', () => {
  it.each([
    ['binary', input({ binary: true, html: null }), 'This file is not text. Download it to inspect the bytes.'],
    ['empty', input({ size: 0, html: null }), 'Empty file.'],
  ])('explains why a %s file is not shown', async (_, file, why) => {
    await open({ file });
    expect(screen.getByText(why)).toBeTruthy();
  });

  it('says when only the start of a file is shown', async () => {
    await open({ file: input({ truncated: true, size: 10_000_000 }) });
    expect(screen.getByText(/^Showing the first/)).toBeTruthy();
  });

  it('downloads the whole file', async () => {
    await open();
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/problems/3/testcases/8/input');
  });

  it.each([
    ['both neighbours', 7, 9, ['/problems/3/testcases/7', '/problems/3/testcases/9', '/problems/3/edit']],
    ['no neighbours', null, null, ['/problems/3/edit']],
  ])('links to %s and back to the list', async (_, previous, next, links) => {
    await open({ previous, next });
    expect(screen.queryAllByRole('button')).toEqual([]);
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs.filter((href) => links.includes(href ?? ''))).toEqual(links);
  });
});
