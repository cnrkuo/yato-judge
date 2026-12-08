// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessLevel, ScoreMode } from '@yato/contract';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formRecorder, renderPage } from '~/testing/render';
import ProblemEdit from './problem-edit';

// Monaco cannot run in jsdom; statement and checker stay plain text boxes.
vi.mock('~/ui/code-editor.client', () => ({ mountCodeEditor: () => Promise.reject(new Error('no editor')) }));

const problem = {
  id: 3,
  title: 'Sum',
  tags: [],
  content: '',
  contentAccess: AccessLevel.OPEN,
  codeviewAccess: AccessLevel.HIDDEN,
  timeLimitMs: 1000,
  memoryLimitKb: 262144,
  scoreMode: ScoreMode.AVERAGE,
  scoreGroups: [],
  checker: '',
  strictOutput: false,
  submitOpen: true,
};

const testcase = { id: 8, ordinal: 0, name: 'sample', inputSize: 4, outputSize: 2 };

function open({
  testcases = [testcase],
  attachments = [] as { name: string; size: number }[],
  actionData,
  action,
}: {
  testcases?: (typeof testcase)[];
  attachments?: { name: string; size: number }[];
  actionData?: object;
  action?: ReturnType<typeof formRecorder>['action'];
} = {}) {
  const props = {
    loaderData: { problem, testcases, attachments },
    actionData,
  } as unknown as ComponentProps<typeof ProblemEdit>;
  return renderPage(() => <ProblemEdit {...props} />, { action });
}

describe('problem editor page', () => {
  it.each([
    ['statement', 'Save'],
    ['testdata', 'Upload testcases'],
    ['attachments', 'Upload'],
    ['rejudge', 'Rejudge all submissions'],
  ])('shows the outcome of a %s form in its own card', async (section, button) => {
    await open({ actionData: { section, ok: false, error: 'Refused' } });
    const card = screen.getByRole('button', { name: button }).closest('section');
    expect(screen.getAllByRole('alert').map((alert) => alert.closest('section'))).toEqual([card]);
  });

  it('shows the tags as they will be stored once the field is left', async () => {
    await open();
    const tags = screen.getByRole('textbox', { name: /^Tags/ }) as HTMLInputElement;
    await userEvent.type(tags, 'Graph, dp, graph');
    await userEvent.tab();
    expect(tags.value).toBe('dp, graph');
  });

  it('removes all testcases once confirmed', async () => {
    const { posted, action } = formRecorder();
    await open({ action });
    await userEvent.click(screen.getByRole('button', { name: 'Remove all' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove all testcases' }));
    await waitFor(() => expect(posted).toEqual([{ intent: 'clear-testdata' }]));
  });

  it('keeps the testcases when the confirmation is cancelled', async () => {
    const { posted, action } = formRecorder();
    await open({ action });
    await userEvent.click(screen.getByRole('button', { name: 'Remove all' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(posted).toEqual([]);
  });

  it('offers no removal when there are no testcases', async () => {
    await open({ testcases: [] });
    expect(screen.queryByRole('button', { name: 'Remove all' })).toBeNull();
  });

  it('deletes the attachment whose button was pressed', async () => {
    const { posted, action } = formRecorder();
    await open({
      action,
      attachments: [
        { name: 'a.png', size: 1 },
        { name: 'b.png', size: 1 },
      ],
    });
    await userEvent.click(screen.getByRole('button', { name: 'Delete b.png' }));
    await waitFor(() => expect(posted).toEqual([{ intent: 'detach', name: 'b.png' }]));
  });
});
