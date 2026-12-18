// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Language } from '@yato/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeInput, LanguageSelect, LoadFromFile } from './code';
import type { CodeEditor } from './code-editor.client';
import { mountCodeEditor } from './code-editor.client';

// Monaco cannot run in jsdom; the editor is replaced by a recording fake.
vi.mock('./code-editor.client', () => ({ mountCodeEditor: vi.fn() }));

afterEach(cleanup);

function fakeEditor() {
  return { replace: vi.fn(), setLanguage: vi.fn(), focus: vi.fn(), dispose: vi.fn() } satisfies CodeEditor;
}

/** A submission form as the problem page has it: a language select and the code. */
function renderForm() {
  return render(
    <form aria-label="Submit">
      <LanguageSelect />
      <CodeInput />
    </form>,
  );
}

/** The problem page's form: the code, then a footer with the language and its own Load from file. */
function renderFooterForm() {
  return render(
    <form aria-label="Submit">
      <CodeInput fromFile={false} />
      <LanguageSelect />
      <LoadFromFile />
    </form>,
  );
}

/** The form field itself; once the editor is up it is hidden from assistive technology, and so has no name there. */
const textarea = () => {
  const field = document.querySelector('textarea[name="code"]');
  if (!(field instanceof HTMLTextAreaElement)) throw new Error('no code field');
  return field;
};

beforeEach(() => {
  vi.mocked(mountCodeEditor).mockReset();
  localStorage.clear();
});

describe('LanguageSelect', () => {
  it('defaults to the language last chosen for a submission', async () => {
    const first = render(<LanguageSelect />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), Language.PYTHON3);
    first.unmount();

    render(<LanguageSelect />);
    expect((screen.getByRole('combobox', { name: 'Language' }) as HTMLSelectElement).value).toBe(Language.PYTHON3);
  });

  it('ignores a remembered language the problem does not allow', async () => {
    const first = render(<LanguageSelect />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), Language.PYTHON3);
    first.unmount();

    render(<LanguageSelect languages={[Language.CPP, Language.JAVA]} />);
    expect((screen.getByRole('combobox', { name: 'Language' }) as HTMLSelectElement).value).toBe(Language.CPP);
  });

  it('opens the editor in the language last chosen for a submission', async () => {
    const first = render(<LanguageSelect />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), Language.PYTHON3);
    first.unmount();
    vi.mocked(mountCodeEditor).mockResolvedValue(fakeEditor());

    renderForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    expect(vi.mocked(mountCodeEditor).mock.calls[0]?.[2]).toBe('python');
  });
});

describe('CodeInput', () => {
  it('lets the text box grow with its rows, not pinned to one control height', async () => {
    vi.mocked(mountCodeEditor).mockRejectedValue(new Error('offline'));
    renderForm();
    await waitFor(() => expect(mountCodeEditor).toHaveBeenCalled());
    expect(
      textarea()
        .className.split(/\s+/)
        .filter((name) => /^!?h-\[/.test(name)),
    ).toEqual([]);
  });

  it('keeps the plain text box in charge when the editor cannot load', async () => {
    vi.mocked(mountCodeEditor).mockRejectedValue(new Error('offline'));
    renderForm();
    await waitFor(() => expect(mountCodeEditor).toHaveBeenCalled());
    expect([textarea().required, textarea().getAttribute('aria-hidden')]).toEqual([true, null]);
  });

  it('hands typing over to the editor once it loads', async () => {
    vi.mocked(mountCodeEditor).mockResolvedValue(fakeEditor());
    renderForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    expect(textarea().required).toBe(false);
  });

  it("opens the editor in the language the form's select names, and follows changes", async () => {
    const editor = fakeEditor();
    vi.mocked(mountCodeEditor).mockResolvedValue(editor);
    renderForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), Language.PYTHON3);
    expect([vi.mocked(mountCodeEditor).mock.calls[0]?.[2], editor.setLanguage.mock.calls]).toEqual([
      'cpp',
      [['python']],
    ]);
  });

  it('stops an empty submission and puts the cursor in the editor', async () => {
    const editor = fakeEditor();
    vi.mocked(mountCodeEditor).mockResolvedValue(editor);
    renderForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    const submitted = fireEvent.submit(screen.getByRole('form', { name: 'Submit' }));
    expect([submitted, editor.focus.mock.calls.length]).toEqual([false, 1]);
  });

  it('lets a submission with code through', async () => {
    vi.mocked(mountCodeEditor).mockResolvedValue(fakeEditor());
    renderForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    textarea().value = 'int main() {}';
    expect(fireEvent.submit(screen.getByRole('form', { name: 'Submit' }))).toBe(true);
  });

  it('loads a chosen file into the editor', async () => {
    const editor = fakeEditor();
    vi.mocked(mountCodeEditor).mockResolvedValue(editor);
    renderForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    await userEvent.upload(screen.getByLabelText('or load it from a file'), new File(['print(3)'], 'a.py'));
    await waitFor(() => expect(editor.replace).toHaveBeenCalledWith('print(3)'));
  });

  it('loads a chosen file into the text box when there is no editor', async () => {
    vi.mocked(mountCodeEditor).mockRejectedValue(new Error('offline'));
    renderForm();
    await waitFor(() => expect(mountCodeEditor).toHaveBeenCalled());
    await userEvent.upload(screen.getByLabelText('or load it from a file'), new File(['print(3)'], 'a.py'));
    await waitFor(() => expect(textarea().value).toBe('print(3)'));
  });

  it('says so when the editor cut what went past the length limit', async () => {
    vi.mocked(mountCodeEditor).mockImplementation(async (_host, _source, _language, onLimit) => {
      queueMicrotask(() => onLimit?.(true));
      return fakeEditor();
    });
    renderForm();
    expect(await screen.findByText('Only the first 100,000 characters were kept.')).toBeTruthy();
  });

  it('closes the editor when the input goes away', async () => {
    const editor = fakeEditor();
    vi.mocked(mountCodeEditor).mockResolvedValue(editor);
    const { unmount } = renderForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    act(() => unmount());
    expect(editor.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('LoadFromFile', () => {
  it("stands in for the input's own file picker", async () => {
    vi.mocked(mountCodeEditor).mockRejectedValue(new Error('offline'));
    renderFooterForm();
    await waitFor(() => expect(mountCodeEditor).toHaveBeenCalled());
    expect(
      [...document.querySelectorAll('input[type="file"]')].map((input) => input.closest('label')?.textContent),
    ).toEqual(['Load from file']);
  });

  it("loads a chosen file into the form's editor", async () => {
    const editor = fakeEditor();
    vi.mocked(mountCodeEditor).mockResolvedValue(editor);
    renderFooterForm();
    await waitFor(() => expect(textarea().getAttribute('aria-hidden')).toBe('true'));
    await userEvent.upload(screen.getByLabelText('Load from file'), new File(['print(3)'], 'a.py'));
    await waitFor(() => expect(editor.replace).toHaveBeenCalledWith('print(3)'));
  });

  it("loads a chosen file into the form's text box when there is no editor", async () => {
    vi.mocked(mountCodeEditor).mockRejectedValue(new Error('offline'));
    renderFooterForm();
    await waitFor(() => expect(mountCodeEditor).toHaveBeenCalled());
    await userEvent.upload(screen.getByLabelText('Load from file'), new File(['print(3)'], 'a.py'));
    await waitFor(() => expect(textarea().value).toBe('print(3)'));
  });
});
