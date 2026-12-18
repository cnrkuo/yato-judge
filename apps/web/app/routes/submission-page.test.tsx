// @vitest-environment jsdom
import { ORPCError } from '@orpc/client';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Verdict } from '@yato/contract';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import Submission from './submission';

const api = vi.hoisted(() => ({ submission: { get: vi.fn(), watch: vi.fn(), rejudge: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

type Event =
  | { type: 'snapshot'; submission: ReturnType<typeof submission> }
  | { type: 'result'; total: number; result: ReturnType<typeof result> };

/** `submission.watch`'s event stream, fed by the test. */
function stream() {
  const queue: Event[] = [];
  let failure: unknown;
  let wake = () => {};
  async function* events() {
    for (;;) {
      const next = queue.shift();
      if (next) yield next;
      else if (failure) throw failure;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
  }
  return {
    events: events(),
    send: (event: Event) =>
      act(async () => {
        queue.push(event);
        wake();
      }),
    fail: () =>
      act(async () => {
        failure = new ORPCError('SERVICE_UNAVAILABLE');
        wake();
      }),
  };
}

const result = (ordinal: number, verdict: Verdict = Verdict.AC, score = 1) => ({
  testcaseId: 100 + ordinal,
  ordinal,
  verdict,
  timeMs: 1,
  memoryKb: 1,
  score,
  message: '',
});

const submission = (overrides: Record<string, unknown> = {}) => ({
  id: 41,
  problem: { id: 3, title: 'Sum' },
  user: { id: 1, username: 'alice' },
  language: 'py3',
  verdict: Verdict.JUDGING,
  score: 0,
  timeMs: 0,
  memoryKb: 0,
  compileMessage: '',
  comment: '',
  results: [] as ReturnType<typeof result>[],
  subtasks: null,
  code: 'print(3)',
  canRejudge: false,
  canInspectTestdata: false,
  createdAt: '2026-12-01T09:00:00.000Z',
  ...overrides,
});

const loaderData = {
  id: 41,
  codeHtml: '<pre>print(3)</pre>',
  contest: null,
  dehydrated: { mutations: [], queries: [] },
};
const props = (data: object) => ({ loaderData: data, actionData: undefined });
const open = () => renderPage(() => <Submission {...(props(loaderData) as ComponentProps<typeof Submission>)} />);

/** The ordinals (1-based, as shown) of the testcase rows on screen. */
const rows = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]?.textContent);

/** The cells of the table on screen, row by row. */
const cells = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );

/** The labels of the table header on screen. */
const columnHeaders = () => screen.getAllByRole('columnheader').map((cell) => cell.textContent);

/** The row whose Testcases cell reads `testcases`. */
const rowOf = (testcases: string) => {
  const found = screen.getAllByRole('row').find((row) => within(row).queryByText(testcases) !== null);
  if (!found) throw new Error(`no row for testcases "${testcases}"`);
  return found;
};

beforeEach(() => {
  for (const procedure of Object.values(api.submission)) procedure.mockReset();
});

describe('submission page, while the submission is judged', () => {
  it('shows each testcase as the judge finishes it', async () => {
    const live = stream();
    api.submission.get.mockResolvedValue(submission());
    api.submission.watch.mockResolvedValue(live.events);
    await open();
    await live.send({ type: 'result', total: 3, result: result(0) });
    expect(await screen.findByText(/Judging… 1 of 3 testcases done\./)).toBeTruthy();
  });

  it('lists the finished testcases in order, each once, however they arrive', async () => {
    const live = stream();
    api.submission.get.mockResolvedValue(submission());
    api.submission.watch.mockResolvedValue(live.events);
    await open();
    await live.send({ type: 'result', total: 3, result: result(2) });
    await live.send({ type: 'result', total: 3, result: result(0) });
    await live.send({ type: 'result', total: 3, result: result(0) });
    await waitFor(() => expect(rows()).toEqual(['1', '3']));
  });

  it('shows the verdict once the judge has finished, and stops saying it is judging', async () => {
    const live = stream();
    api.submission.get.mockResolvedValue(submission());
    api.submission.watch.mockResolvedValue(live.events);
    await open();
    await live.send({
      type: 'snapshot',
      submission: submission({ verdict: Verdict.WA, results: [result(0, Verdict.WA)] }),
    });
    expect((await screen.findAllByText('Wrong Answer')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Judging…/)).toBeNull();
  });

  it('drops the results of the run in progress when the submission goes back to waiting', async () => {
    const live = stream();
    api.submission.get.mockResolvedValue(submission());
    api.submission.watch.mockResolvedValue(live.events);
    await open();
    await live.send({ type: 'result', total: 3, result: result(0) });
    await live.send({ type: 'snapshot', submission: submission({ verdict: Verdict.Q }) });
    await screen.findByText(/Waiting for a judge…/);
    expect(screen.queryByRole('tab', { name: /Testcases/ })).toBeNull();
  });

  /** Opens the page on a submission being judged, with only the poll's clock faked. */
  async function judging() {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => void vi.useRealTimers());
    const live = stream();
    api.submission.get.mockResolvedValue(submission());
    api.submission.watch.mockResolvedValue(live.events);
    await open();
    await screen.findByText(/Judging…/);
    return live;
  }
  const asked = () => api.submission.get.mock.calls.length;

  it('asks the API again on the poll interval when the live stream breaks', async () => {
    const live = await judging();
    await live.fail();
    const before = asked();
    await act(() => vi.advanceTimersByTimeAsync(0));
    const untilTheInterval = asked();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await vi.waitFor(() => expect([untilTheInterval, asked()]).toEqual([before, before + 1]));
  });

  it('does not poll while the live stream is up', async () => {
    await judging();
    const before = asked();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(asked()).toBe(before);
  });
});

describe('submission page, once judged', () => {
  it('does not open a live stream', async () => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, results: [result(0)] }));
    await open();
    await screen.findByRole('tab', { name: /Testcases/ });
    expect(api.submission.watch).not.toHaveBeenCalled();
  });

  it('labels the message of a compile error as the compiler output', async () => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.CE, compileMessage: 'error: expected ;' }));
    await open();
    expect(await screen.findByRole('tab', { name: 'Compiler output' })).toBeTruthy();
  });

  it('keeps the source from viewers who may not read it', async () => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC }));
    await renderPage(() => (
      <Submission {...(props({ ...loaderData, codeHtml: null }) as ComponentProps<typeof Submission>)} />
    ));
    expect(await screen.findByText('Only the author and administrators can see this source code.')).toBeTruthy();
  });

  it('copies the source code from the source tab', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, results: [result(0)] }));
    await open();
    await userEvent.click(await screen.findByRole('tab', { name: 'Source code' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Copy code' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('print(3)'));
  });

  it('says Copied after copying the source', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, results: [result(0)] }));
    await open();
    await userEvent.click(await screen.findByRole('tab', { name: 'Source code' }));
    const button = await screen.findByRole('button', { name: 'Copy code' });
    await userEvent.click(button);
    await waitFor(() =>
      expect([button.textContent, screen.getByRole('status').textContent]).toEqual(['Copied', 'Copied']),
    );
  });

  it.each([
    [true, '/problems/3/testcases/100'],
    [false, null],
  ])('links testcase numbers to their data for viewers who may inspect it: %s', async (canInspectTestdata, href) => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, results: [result(0)], canInspectTestdata }));
    await open();
    await screen.findByRole('tab', { name: /Testcases/ });
    expect(screen.queryByRole('link', { name: 'Testcase 1' })?.getAttribute('href') ?? null).toBe(href);
  });

  it('shows the submission waiting again after a rejudge', async () => {
    api.submission.get
      .mockResolvedValueOnce(submission({ verdict: Verdict.AC, canRejudge: true }))
      .mockResolvedValue(submission({ verdict: Verdict.Q, canRejudge: true }));
    api.submission.watch.mockResolvedValue(stream().events);
    api.submission.rejudge.mockResolvedValue({ ok: true });
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Rejudge' }));
    expect(await screen.findByText(/Waiting for a judge…/)).toBeTruthy();
  });

  it.each([true, false])('offers to rejudge and review only to those who may (may: %s)', async (canRejudge) => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, canRejudge }));
    await open();
    await screen.findByRole('tab', { name: 'Source code' });
    expect(['Rejudge', 'Save review'].map((name) => screen.queryByRole('button', { name }) !== null)).toEqual([
      canRejudge,
      canRejudge,
    ]);
  });

  it('Rejudge is a secondary header action', async () => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, canRejudge: true }));
    await open();
    const rejudge = await screen.findByRole('button', { name: 'Rejudge' });
    const header = screen.getByRole('heading', { level: 1 }).closest('header');
    expect([header?.contains(rejudge), rejudge.className]).toEqual([true, css.button({ variant: 'secondary' })]);
  });

  it("the review's verdict select and Save line up in one row, both md", async () => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, canRejudge: true }));
    await open();
    const select = await screen.findByRole('combobox', { name: 'Override verdict' });
    const save = screen.getByRole('button', { name: 'Save review' });
    expect({
      oneRow: select.closest('label')?.parentElement === save.parentElement,
      select: select.className.startsWith(css.select),
      save: save.className,
    }).toEqual({ oneRow: true, select: true, save: css.button({ variant: 'secondary' }) });
  });

  it('shows why a rejudge was refused', async () => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, canRejudge: true }));
    api.submission.rejudge.mockRejectedValue(new ORPCError('SERVICE_UNAVAILABLE', { message: 'The queue is down' }));
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Rejudge' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The queue is down.');
  });
});

describe('submission page, with subtasks', () => {
  /** A judged submission to a problem with two subtasks, earning 65 of 100. */
  const grouped = (overrides: Record<string, unknown> = {}) =>
    submission({
      verdict: Verdict.AC,
      score: 65,
      subtasks: [
        { name: 'Small', points: 30, ordinals: [0, 1] },
        { name: 'Large', points: 70, ordinals: [2, 3, 4] },
      ],
      results: [result(0), result(1), result(2), result(3, Verdict.WA, 0.5), result(4)],
      ...overrides,
    });

  it('opens on a tab of subtasks: their names, testcases, verdicts and points', async () => {
    api.submission.get.mockResolvedValue(grouped());
    await open();
    const tab = await screen.findByRole('tab', { name: 'Subtasks (2)' });
    expect(screen.getAllByRole('tab')[0]).toBe(tab);
    expect(cells().map((row) => [row[0], row[1], row[2], row[4]])).toEqual([
      ['1', 'Small', '1–2', '30 / 30'],
      ['2', 'Large', '3–5', '35 / 70'],
    ]);
    expect(within(rowOf('1–2')).getByText('Accepted')).toBeTruthy();
    expect(within(rowOf('3–5')).getByText('Wrong Answer')).toBeTruthy();
  });

  it('marks each testcase on the testcases tab with every subtask that scores it', async () => {
    api.submission.get.mockResolvedValue(
      submission({
        verdict: Verdict.AC,
        score: 100,
        subtasks: [
          { name: 'First', points: 50, ordinals: [0, 1] },
          { name: 'Second', points: 50, ordinals: [1, 2] },
        ],
        results: [result(0), result(1), result(2)],
      }),
    );
    await open();
    await userEvent.click(await screen.findByRole('tab', { name: /Testcases/ }));
    expect(columnHeaders()).toContain('Subtask');
    expect(cells().map((row) => row.slice(0, 2))).toEqual([
      ['1', 'First'],
      ['2', 'First, Second'],
      ['3', 'Second'],
    ]);
  });

  it('says a testcase is not scored when no subtask covers it', async () => {
    api.submission.get.mockResolvedValue(
      submission({
        verdict: Verdict.AC,
        score: 100,
        subtasks: [{ name: 'Paired', points: 100, ordinals: [0, 1] }],
        results: [result(0), result(1), result(2)],
      }),
    );
    await open();
    await userEvent.click(await screen.findByRole('tab', { name: /Testcases/ }));
    expect(cells().map((row) => row.slice(0, 2))).toEqual([
      ['1', 'Paired'],
      ['2', 'Paired'],
      ['3', 'Not scored'],
    ]);
  });

  it('says the subtasks changed after judging when they no longer add up to the score', async () => {
    api.submission.get.mockResolvedValue(grouped({ score: 100 }));
    await open();
    expect(
      await screen.findByText(
        'These subtasks changed after this submission was judged; rejudge it to score it by them.',
      ),
    ).toBeTruthy();
  });

  it('shows no points for a subtask that is still being judged', async () => {
    const live = stream();
    api.submission.get.mockResolvedValue(
      submission({ verdict: Verdict.JUDGING, subtasks: [{ name: 'Half', points: 50, ordinals: [0, 1] }] }),
    );
    api.submission.watch.mockResolvedValue(live.events);
    await open();
    await live.send({ type: 'result', total: 2, result: result(0) });
    await screen.findByRole('tab', { name: 'Subtasks (1)' });
    expect(cells()[0]?.slice(0, 3)).toEqual(['1', 'Half', '1–2']);
    expect(cells()[0]?.[4]).toBe('—');
  });

  it('shows the flat table of a problem scored per testcase', async () => {
    api.submission.get.mockResolvedValue(submission({ verdict: Verdict.AC, score: 100, results: [result(0)] }));
    await open();
    await screen.findByRole('tab', { name: 'Testcases (1)' });
    expect(screen.queryByRole('tab', { name: /Subtasks/ })).toBeNull();
    expect(columnHeaders()).not.toContain('Subtask');
  });
});
