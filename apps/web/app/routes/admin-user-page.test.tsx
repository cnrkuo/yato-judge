// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import AdminUser from './admin-user';

describe('admin user page', () => {
  it('Back is a control-height link like the other page headers', async () => {
    const props = {
      loaderData: { username: 'alice', nickname: null, allowedNetworks: [] },
    } as unknown as ComponentProps<typeof AdminUser>;
    await renderPage(() => <AdminUser {...props} />);
    const back = screen.getByRole('link', { name: 'Back to administration' });
    expect([back.getAttribute('href'), back.className]).toEqual(['/admin', css.controlLink]);
  });

  it('Back is a link', async () => {
    const props = {
      loaderData: { username: 'alice', nickname: null, allowedNetworks: [] },
    } as unknown as ComponentProps<typeof AdminUser>;
    await renderPage(() => <AdminUser {...props} />);
    const back = screen.getByRole('link', { name: 'Back to administration' });
    expect(back.getAttribute('href')).toBe('/admin');
    expect(back.getAttribute('role')).toBeNull();
  });

  it('lists the allowed addresses as the form reads them back', async () => {
    const props = {
      loaderData: { username: 'alice', nickname: null, allowedNetworks: ['192.168.222.27/32', '10.0.0.0/8'] },
    } as unknown as ComponentProps<typeof AdminUser>;
    await renderPage(() => <AdminUser {...props} />);
    expect((screen.getByRole('textbox', { name: /^Allowed IP addresses/ }) as HTMLInputElement).value).toBe(
      '192.168.222.27/32 10.0.0.0/8',
    );
  });
});
