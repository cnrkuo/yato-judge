// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessLevel, ScoreMode } from '@yato/contract';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formRecorder, renderPage } from '~/testing/render';
import { css } from '~/ui';
import * as formCss from '~/ui/form.css';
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
  subtasks: [],
  checker: '',
  interactive: false,
  strictOutput: false,
  submitOpen: true,
};

const testcase = { id: 8, ordinal: 0, name: 'sample', inputSize: 4, outputSize: 2 };

function open({
  testcases = [testcase],
  attachments = [] as { name: string; size: number }[],
  problemOverrides = {},
  actionData,
  action,
}: {
  testcases?: (typeof testcase)[];
  attachments?: { name: string; size: number }[];
  problemOverrides?: Record<string, unknown>;
  actionData?: object;
  action?: ReturnType<typeof formRecorder>['action'];
} = {}) {
  const props = {
    loaderData: { problem: { ...problem, ...problemOverrides }, testcases, attachments },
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

  it('turns the checker field into an interactor field when switched on', async () => {
    await open();
    expect(screen.getByRole('textbox', { name: 'Checker' })).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: 'Interactive' }));
    expect(screen.getByRole('textbox', { name: 'Interactor (C++ with testlib.h)' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Checker' })).toBeNull();
  });

  it('saves whether the problem is interactive', async () => {
    const { posted, action } = formRecorder();
    await open({ action });
    await userEvent.click(screen.getByRole('switch', { name: 'Interactive' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted[0]).toMatchObject({ intent: 'save', interactive: 'on' }));
  });

  it('keeps the interactor field on when the problem already is interactive', async () => {
    await open({ problemOverrides: { interactive: true, checker: 'int main() {}' } });
    expect(screen.getByRole('textbox', { name: 'Interactor (C++ with testlib.h)' })).toBeTruthy();
  });

  it('shows the tags as they will be stored once the field is left', async () => {
    await open();
    const tags = screen.getByRole('textbox', { name: /^Tags/ }) as HTMLInputElement;
    await userEvent.type(tags, 'Graph, dp, graph');
    await userEvent.tab();
    expect(tags.value).toBe('dp, graph');
  });

  it('marks a subtask whose patterns match no testcase', async () => {
    await open({
      problemOverrides: {
        subtasks: [
          { name: 'Big', points: 50, testcases: ['big-*'] },
          { name: 'Sample', points: 50, testcases: ['sample'] },
        ],
      },
    });
    expect(screen.getByText(/Big.*matches no testcase/)).toBeTruthy();
    expect(screen.queryByText(/Sample.*matches no testcase/)).toBeNull();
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

describe('problem editor layout', () => {
  it('puts Save, primary, in a sticky footer inside the main form', async () => {
    await open();
    const save = screen.getByRole('button', { name: 'Save' });
    const footer = save.parentElement;
    expect(footer?.className).toBe(formCss.footerSticky);
    expect(save.className).toBe(css.button({ variant: 'primary' }));
    expect(footer?.parentElement).toBe(save.closest('form'));
    expect(save.closest('form')?.contains(screen.getByRole('textbox', { name: 'Title' }))).toBe(true);
  });

  it('links to the problem', async () => {
    await open();
    expect(screen.getByRole('link', { name: 'View problem' }).getAttribute('href')).toBe('/problems/3');
    expect(screen.queryByRole('button', { name: 'View problem' })).toBeNull();
  });

  it('keeps each sidebar card buttons in one footer row, Remove all as danger', async () => {
    await open();
    const upload = screen.getByRole('button', { name: 'Upload testcases' });
    const removeAll = screen.getByRole('button', { name: 'Remove all' });
    expect(upload.parentElement).toBe(removeAll.parentElement);
    expect(upload.parentElement?.className).toBe(formCss.footer);
    expect(removeAll.className).toBe(css.button({ variant: 'danger' }));
    for (const name of ['Use this PDF', 'Replace from a package', 'Upload', 'Rejudge all submissions']) {
      expect(screen.getByRole('button', { name }).parentElement?.className).toBe(formCss.footer);
    }
    const replace = screen.getByRole('button', { name: 'Replace from a package' });
    expect(replace.parentElement).toBe(screen.getByRole('link', { name: 'Download as a package' }).parentElement);
  });

  it('makes an attachment Delete a small danger button', async () => {
    await open({ attachments: [{ name: 'a.png', size: 1 }] });
    expect(screen.getByRole('button', { name: 'Delete a.png' }).className).toBe(
      css.button({ variant: 'danger', size: 'sm' }),
    );
  });
});

describe('problem editor package card', () => {
  it('downloads the whole problem as a package', async () => {
    await open();
    expect(screen.getByRole('link', { name: 'Download as a package' }).getAttribute('href')).toBe(
      '/problems/3/package.zip',
    );
  });

  it('replaces the problem from a chosen package, saying what that replaces', async () => {
    await open();
    expect(screen.getByText(/every attachment and every testcase/)).toBeTruthy();
    const form = screen.getByLabelText('Replacement package').closest('form');
    expect(form?.querySelector('input[name=intent]')?.getAttribute('value')).toBe('replace-package');
    expect(form?.querySelector('input[type=file]')?.getAttribute('accept')).toBe('.zip,application/zip');
    expect(screen.getByRole('button', { name: 'Replace from a package' })).toBeTruthy();
  });
});

describe('problem editor PDF statement', () => {
  it('offers to upload a PDF while the statement is Markdown', async () => {
    await open();
    expect(screen.getByLabelText('PDF statement')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use this PDF' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use the Markdown statement' })).toBeNull();
  });

  it('names the PDF in use and offers to return to the Markdown', async () => {
    await open({ problemOverrides: { statementPdf: 's.pdf' } });
    expect(screen.getByRole('link', { name: 's.pdf' }).getAttribute('href')).toBe('/problems/3/attachments/s.pdf');
    expect(screen.getByRole('button', { name: 'Use the Markdown statement' })).toBeTruthy();
    expect(screen.getByText(/Hidden while the PDF statement is in use/)).toBeTruthy();
  });

  it('wires the upload form to the PDF statement intent', async () => {
    await open();
    const form = screen.getByRole('button', { name: 'Use this PDF' }).closest('form');
    expect(form?.querySelector('input[name=intent]')?.getAttribute('value')).toBe('statement-pdf');
    expect(form?.querySelector('input[type=file]')?.getAttribute('accept')).toBe('application/pdf,.pdf');
  });

  it('posts the return to the Markdown statement', async () => {
    const { posted, action } = formRecorder();
    await open({ action, problemOverrides: { statementPdf: 's.pdf' } });
    await userEvent.click(screen.getByRole('button', { name: 'Use the Markdown statement' }));
    await waitFor(() => expect(posted).toEqual([{ intent: 'statement-markdown' }]));
  });
});
