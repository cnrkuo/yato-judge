// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Language } from '@yato/contract';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LanguageSelect } from './code';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const optionLabels = (select: HTMLElement) => Array.from(select.querySelectorAll('option'), (o) => o.textContent);
const languageMenu = () => screen.getByRole('combobox', { name: 'Language' }) as HTMLSelectElement;
const variantMenu = () => screen.getByLabelText('Variant', { selector: 'select' }) as HTMLSelectElement;

describe('LanguageSelect', () => {
  it('LanguageSelect_ServerRender_GroupsVariantsByLanguage', () => {
    const html = renderToString(<LanguageSelect />);
    expect(html).toContain('<optgroup label="C++">');
  });

  it('LanguageSelect_ServerRender_HasOneSubmittedField', () => {
    const html = renderToString(<LanguageSelect />);
    expect(html.match(/name="language"/g)).toHaveLength(1);
  });

  it('LanguageSelect_AfterMount_ShowsLanguagesInCatalogOrder', async () => {
    render(<LanguageSelect />);
    expect(optionLabels(await screen.findByRole('combobox', { name: 'Language' }))).toEqual([
      'C++',
      'C',
      'Java',
      'Python',
    ]);
  });

  it('LanguageSelect_AfterMount_ShowsTheFirstLanguagesVariants', async () => {
    render(<LanguageSelect />);
    await screen.findByRole('combobox', { name: 'Language' });
    expect(optionLabels(variantMenu())).toEqual([
      'C++17 (GCC)',
      'C++17 (Clang, libc++)',
      'C++23 (GCC)',
      'C++23 (Clang, libc++)',
    ]);
  });

  it('LanguageSelect_AfterMount_SelectsTheDefaultVariant', async () => {
    render(<LanguageSelect />);
    await screen.findByRole('combobox', { name: 'Language' });
    expect(variantMenu().value).toBe(Language.CPP);
  });

  it('LanguageSelect_ChoosingALanguage_OffersOnlyItsVariants', async () => {
    render(<LanguageSelect />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'python');
    expect(optionLabels(variantMenu())).toEqual(['CPython', 'PyPy3']);
  });

  it('LanguageSelect_ChoosingALanguage_PicksItsFirstVariant', async () => {
    render(<LanguageSelect />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'python');
    expect(variantMenu().value).toBe(Language.PYTHON3);
  });

  it('LanguageSelect_ChoosingALanguage_TellsTheFormTheVariantChanged', async () => {
    const heard: string[] = [];
    render(
      <form onChange={(event) => heard.push((event.target as unknown as HTMLSelectElement).value)}>
        <LanguageSelect />
      </form>,
    );
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'python');
    expect(heard.at(-1)).toBe(Language.PYTHON3);
  });

  it('LanguageSelect_LanguageWithOneAllowedVariant_HidesTheVariantMenu', async () => {
    render(<LanguageSelect languages={[Language.CPP, Language.JAVA25]} />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'java');
    expect(variantMenu().hidden).toBe(true);
  });

  it('LanguageSelect_LanguageWithOneAllowedVariant_StillSubmitsIt', async () => {
    render(<LanguageSelect languages={[Language.CPP, Language.JAVA25]} />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'java');
    expect(variantMenu().value).toBe(Language.JAVA25);
  });

  it('LanguageSelect_RememberedVariant_IsRestoredWithItsLanguage', async () => {
    localStorage.setItem('yato_submission_language', Language.PYPY3);
    render(<LanguageSelect />);
    await screen.findByRole('combobox', { name: 'Language' });
    expect(languageMenu().value).toBe('python');
  });

  it('LanguageSelect_RememberedVariant_IsSelected', async () => {
    localStorage.setItem('yato_submission_language', Language.PYPY3);
    render(<LanguageSelect />);
    await screen.findByRole('combobox', { name: 'Language' });
    expect(variantMenu().value).toBe(Language.PYPY3);
  });

  it('LanguageSelect_ChoosingAVariant_IsRemembered', async () => {
    render(<LanguageSelect />);
    await userEvent.selectOptions(
      await screen.findByLabelText('Variant', { selector: 'select' }),
      Language.CLANG_CPP17,
    );
    expect(localStorage.getItem('yato_submission_language')).toBe(Language.CLANG_CPP17);
  });

  it('LanguageSelect_RememberedVariantTheProblemDisallows_IsIgnored', async () => {
    localStorage.setItem('yato_submission_language', Language.PYPY3);
    render(<LanguageSelect languages={[Language.CPP, Language.JAVA]} />);
    await screen.findByRole('combobox', { name: 'Language' });
    expect(variantMenu().value).toBe(Language.CPP);
  });

  const narrowedFromPython = async () => {
    const heard: string[] = [];
    const view = render(
      <form onChange={(event) => heard.push((event.target as unknown as HTMLSelectElement).value)}>
        <LanguageSelect />
      </form>,
    );
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'python');
    view.rerender(
      <form onChange={(event) => heard.push((event.target as unknown as HTMLSelectElement).value)}>
        <LanguageSelect languages={[Language.CPP, Language.JAVA25]} />
      </form>,
    );
    return heard;
  };

  it('LanguageSelect_AllowedLanguagesNarrow_FallsBackToAnAllowedVariant', async () => {
    await narrowedFromPython();
    expect(variantMenu().value).toBe(Language.CPP);
  });

  it('LanguageSelect_AllowedLanguagesNarrow_ShowsTheFallbacksLanguage', async () => {
    await narrowedFromPython();
    expect(languageMenu().value).toBe('cpp');
  });

  it('LanguageSelect_AllowedLanguagesNarrow_TellsTheFormTheFallback', async () => {
    const heard = await narrowedFromPython();
    await waitFor(() => expect(heard.at(-1)).toBe(Language.CPP));
  });
});
