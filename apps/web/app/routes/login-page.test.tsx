// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { formRecorder, renderPage } from '~/testing/render';
import { css } from '~/ui';
import Login from './login';

describe('login page', () => {
  it('posts the destination along with the credentials', async () => {
    const { posted, action } = formRecorder();
    const props = { loaderData: { next: '/contests/9' } } as unknown as ComponentProps<typeof Login>;
    await renderPage(() => <Login {...props} />, { action });
    await userEvent.type(screen.getByLabelText('E-mail or username'), 'alice');
    await userEvent.type(screen.getByLabelText('Password'), 'secret12');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(posted).toEqual([{ next: '/contests/9', identifier: 'alice', password: 'secret12' }]));
  });

  it('the submit is primary and full width', async () => {
    const props = { loaderData: { next: '/' } } as unknown as ComponentProps<typeof Login>;
    await renderPage(() => <Login {...props} />);
    expect(screen.getByRole('button', { name: 'Log in' }).className).toBe(css.button({ block: true }));
  });
});
