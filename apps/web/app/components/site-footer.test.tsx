// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { SiteFooter } from './site-footer';

afterEach(cleanup);

const Footer = () => <SiteFooter build={{ version: '0.0.0', commit: null }} />;

describe('SiteFooter', () => {
  it('SiteFooter_OnTheAboutPage_MarksTheAboutLinkCurrent', async () => {
    const Stub = createRoutesStub([{ path: '/about', Component: Footer }]);
    render(<Stub initialEntries={['/about']} />);
    expect((await screen.findByRole('link', { name: 'About' })).getAttribute('aria-current')).toBe('page');
  });
});
