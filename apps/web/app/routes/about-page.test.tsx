// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import type { AboutMachine } from '@yato/contract';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import About, { AboutView } from './about';

const emptyContent: ComponentProps<typeof AboutView> = {
  prose: '',
  maintainers: [],
  machines: [],
};

function renderView(overrides: Partial<ComponentProps<typeof AboutView>> = {}) {
  return renderPage(() => <AboutView {...emptyContent} {...overrides} />);
}

function tableNamed(name: string) {
  const table = screen.getByText(name, { selector: 'caption' }).closest('table');
  if (!table) throw new Error(`No table captioned ${name}`);
  return within(table);
}

const machine = (over: Partial<AboutMachine> = {}): AboutMachine => ({
  name: 'bundled',
  online: true,
  lastSeenAt: '2026-12-21T08:00:00.000Z',
  variants: [],
  ...over,
});

/** The card titled `name`, as the element that holds its heading. */
function cardOf(name: string) {
  const card = screen.getByRole('heading', { name }).closest('section');
  if (!card) throw new Error(`No card titled ${name}`);
  return card;
}

/** Every piece of text in the card below its header, in reading order. */
function bodyTexts(card: HTMLElement) {
  const texts: string[] = [];
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    if (text && !card.firstElementChild?.contains(node)) texts.push(text);
  }
  return texts;
}

describe('about page', () => {
  it('AboutView_WithProse_RendersSanitizedMarkdown', async () => {
    await renderView({ prose: '<p>這是<strong>簡介</strong>。</p>' });

    expect(screen.getByText('簡介').tagName).toBe('STRONG');
  });

  it('AboutView_WithoutProse_ShowsPendingMessage', async () => {
    await renderView();

    expect(screen.getByText('The introduction has not been written yet.')).toBeTruthy();
  });

  it('AboutView_WithMaintainers_RendersNameRoleAndAffiliation', async () => {
    await renderView({
      maintainers: [{ name: 'Ada Lovelace', role: 'Maintainer', affiliation: 'Analytical Engine' }],
    });

    const row = screen.getByRole('row', { name: 'Ada Lovelace Maintainer Analytical Engine' });
    expect(
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['Ada Lovelace', 'Maintainer', 'Analytical Engine']);
  });

  it('AboutView_WithMaintainerWebsite_LinksNameToPersonalSite', async () => {
    await renderView({
      maintainers: [
        {
          name: 'Ada Lovelace',
          role: 'Maintainer',
          affiliation: 'Analytical Engine',
          website: 'https://example.com/ada',
        },
      ],
    });

    const link = screen.getByRole('link', { name: 'Ada Lovelace' });
    expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual([
      'https://example.com/ada',
      '_blank',
      'noreferrer noopener',
    ]);
  });

  it('AboutView_WithAffiliationWebsite_LinksAffiliationToItsSite', async () => {
    await renderView({
      maintainers: [
        {
          name: 'Ada Lovelace',
          role: 'Maintainer',
          affiliation: 'Analytical Engine',
          affiliationWebsite: 'https://example.com/engine',
        },
      ],
    });

    const link = screen.getByRole('link', { name: 'Analytical Engine' });
    expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual([
      'https://example.com/engine',
      '_blank',
      'noreferrer noopener',
    ]);
  });

  it('AboutView_WithoutMaintainers_ShowsPendingMessage', async () => {
    await renderView();

    expect(screen.getByText('Maintainer information has not been added yet.')).toBeTruthy();
  });

  it('AboutView_WithoutMaintainers_KeepsTableHeadersVisible', async () => {
    await renderView();

    expect(
      tableNamed('Maintainers')
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Name', 'Role', 'Affiliation']);
  });

  it('AboutView_WithMachines_GroupsEachMachinesVariantsUnderTheirLanguages', async () => {
    await renderView({
      machines: [
        machine({
          variants: [
            { language: 'cpp', toolchain: 'GCC', version: '14.2.0' },
            { language: 'clang-c', toolchain: 'Clang', version: '19.1.7' },
          ],
        }),
      ],
    });

    expect(bodyTexts(cardOf('bundled'))).toEqual(['C++', 'C++17 (GCC)', 'GCC 14.2.0', 'C', 'Clang', 'Clang 19.1.7']);
  });

  it('AboutView_VariantWithCompileCommand_ShowsItInsideAClosedDisclosure', async () => {
    const compile = ['clang++', '-std=c++23', '-stdlib=libc++', '-O2', '-o', 'main', 'main.cpp'];
    await renderView({ machines: [machine({ variants: [{ language: 'clang-cpp23', compile }] })] });

    const details = cardOf('bundled').querySelector('details');
    expect([details?.open, details?.textContent]).toEqual([
      false,
      'C++23 (Clang, libc++)clang++ -std=c++23 -stdlib=libc++ -O2 -o main main.cpp',
    ]);
  });

  it('AboutView_CompileArgumentWithSpaces_IsQuoted', async () => {
    await renderView({
      machines: [machine({ variants: [{ language: 'c', compile: ['gcc', '-DNAME=a b', 'main.c'] }] })],
    });

    expect(screen.getByText("gcc '-DNAME=a b' main.c")).toBeTruthy();
  });

  it('AboutView_VariantWithoutReport_ShowsOnlyItsName', async () => {
    await renderView({ machines: [machine({ variants: [{ language: 'py3' }] })] });

    const card = cardOf('bundled');
    expect([within(card).getByText('CPython').tagName, card.querySelector('details')]).toEqual(['SPAN', null]);
  });

  it('AboutView_OfflineMachine_SaysWhenItWasLastSeen', async () => {
    await renderView({ machines: [machine({ online: false, lastSeenAt: '2026-12-18T08:00:00.000Z' })] });

    const card = within(cardOf('bundled'));
    expect([card.getByText('Offline').tagName, card.getByText(/Last seen/).querySelector('time')?.dateTime]).toEqual([
      'SPAN',
      '2026-12-18T08:00:00.000Z',
    ]);
  });

  it('AboutView_OnlineMachine_ShowsOnlineBadge', async () => {
    await renderView({ machines: [machine()] });

    expect(within(cardOf('bundled')).getByText('Online')).toBeTruthy();
  });

  it('AboutView_WithoutMachines_SaysNoneHasReported', async () => {
    await renderView();

    expect(screen.getByText('No judge machine has reported yet.')).toBeTruthy();
  });

  it('About_WithLoaderData_RendersTheMachinesFromTheApi', async () => {
    const props = {
      loaderData: { prose: null, machines: [machine({ name: 'lab-1' })] },
    } as ComponentProps<typeof About>;
    await renderPage(() => <About {...props} />);

    expect(screen.getByRole('heading', { name: 'lab-1' })).toBeTruthy();
  });
});
