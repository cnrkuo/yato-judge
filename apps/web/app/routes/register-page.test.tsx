// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import Register from './register';

describe('register page', () => {
  it('the submit is primary and full width', async () => {
    const props = {} as unknown as ComponentProps<typeof Register>;
    await renderPage(() => <Register {...props} />);
    expect(screen.getByRole('button', { name: 'Create account' }).className).toBe(css.button({ block: true }));
  });
});
