// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import About, { AboutView } from './about';

const emptyContent: ComponentProps<typeof AboutView> = {
  prose: '',
  maintainers: [],
  toolchains: [],
};

function renderView(overrides: Partial<ComponentProps<typeof AboutView>> = {}) {
  return renderPage(() => <AboutView {...emptyContent} {...overrides} />);
}

function tableNamed(name: string) {
  const table = screen.getByText(name, { selector: 'caption' }).closest('table');
  if (!table) throw new Error(`No table captioned ${name}`);
  return within(table);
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

  it('AboutView_WithoutToolchains_ShowsPendingMessage', async () => {
    await renderView();

    expect(screen.getByText('No toolchain versions have been reported yet.')).toBeTruthy();
  });

  it('About_WithReportedToolchains_RendersLatestVersions', async () => {
    const props = {
      loaderData: {
        toolchains: [
          { name: 'GCC', version: '99.0.1', standard: 'C11, C++17, C++23' },
          { name: 'CPython', version: '3.99.1', standard: 'Python 3.99' },
        ],
        prose: null,
      },
    } as ComponentProps<typeof About>;
    await renderPage(() => <About {...props} />);

    const table = tableNamed('Language toolchains');
    expect([
      table.getAllByRole('columnheader').map((cell) => cell.textContent),
      ...table
        .getAllByRole('row')
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole('cell')
            .map((cell) => cell.textContent),
        ),
    ]).toEqual([
      ['Toolchain', 'Version', 'Standard'],
      ['GCC', '99.0.1', 'C11, C++17, C++23'],
      ['CPython', '3.99.1', 'Python 3.99'],
    ]);
  });
});
