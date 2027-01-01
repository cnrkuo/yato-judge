// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { color } from '~/styles/tokens';
import { renderPage } from '~/testing/render';
import { rulesOf } from '~/testing/styles';
import { Card, css, FormFooter, PageHeader, SettingRow, SettingsList } from './index';

describe('page patterns', () => {
  it('a settings row puts its control after its text', async () => {
    await renderPage(() => (
      <SettingsList>
        <SettingRow
          title="IP restriction"
          description="Only allow lab machines"
          control={<button type="button">Flip</button>}
        />
      </SettingsList>
    ));
    const row = screen.getByText('IP restriction').closest('li') as HTMLElement;
    expect({
      lastChild: row.lastElementChild?.contains(screen.getByRole('button', { name: 'Flip' })),
      textFirst: row.firstElementChild?.textContent,
    }).toEqual({ lastChild: true, textFirst: 'IP restrictionOnly allow lab machines' });
  });

  it('a settings row without a description shows just its title', async () => {
    await renderPage(() => (
      <SettingsList>
        <SettingRow title="Rate limits" control="x" />
      </SettingsList>
    ));
    expect(screen.getByText('Rate limits').parentElement?.children).toHaveLength(1);
  });

  it('a sticky form footer sticks', async () => {
    await renderPage(() => (
      <>
        <FormFooter sticky>
          <button type="submit">Save</button>
        </FormFooter>
        <FormFooter>
          <button type="submit">Create</button>
        </FormFooter>
      </>
    ));
    const classes = (name: string) => screen.getByRole('button', { name }).parentElement?.className.split(/\s+/);
    expect({ sticky: classes('Save')?.includes('sticky'), plain: classes('Create')?.includes('sticky') }).toEqual({
      sticky: true,
      plain: false,
    });
  });

  it('a form footer puts its end actions last, grouped apart from the rest', async () => {
    await renderPage(() => (
      <FormFooter end={<button type="submit">Submit</button>}>
        <button type="button">Load</button>
      </FormFooter>
    ));
    const footer = screen.getByRole('button', { name: 'Load' }).parentElement as HTMLElement;
    const group = screen.getByRole('button', { name: 'Submit' }).parentElement as HTMLElement;
    expect([footer.lastElementChild === group, group.className]).toEqual([true, css.formFooterEnd]);
  });

  it('a card colours its title strip, but not its footer', async () => {
    await renderPage(() => (
      <Card title="Problems" footer={<a href="/problems">All problems</a>}>
        Two Sum
      </Card>
    ));
    const strip = screen.getByRole('heading', { name: 'Problems' }).closest('section')?.firstElementChild;
    const footer = screen.getByRole('link', { name: 'All problems' }).parentElement;
    const background = (element?: Element | null) =>
      rulesOf(element?.className ?? '').flatMap(({ style }) => style.backgroundColor || []);
    expect({ strip: background(strip), footer: background(footer) }).toEqual({ strip: [color.head], footer: [] });
  });

  it('page header tabs render under the title', async () => {
    await renderPage(() => <PageHeader title="Two Sum" tabs={<nav aria-label="Views">tabs</nav>} />);
    const title = screen.getByRole('heading', { name: 'Two Sum' });
    const tabs = screen.getByRole('navigation', { name: 'Views' });
    expect(title.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
