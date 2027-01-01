// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Callout, Notice } from './index';
import * as tone from './tone.css';

afterEach(cleanup);

describe('Callout', () => {
  it('renders a Callout without a tone as an info notice', () => {
    render(<Callout>Heads up</Callout>);
    expect(screen.getByRole('status').className).toBe(tone.alert.info);
  });
});

describe('Notice', () => {
  it.each([
    ['ends an error with a full stop', 'Wrong password', 'Wrong password.'],
    ['keeps the punctuation an error has', 'Fix these lines:', 'Fix these lines:'],
  ])('%s', (_, error, shown) => {
    render(<Notice result={{ ok: false, error }} />);
    expect(screen.getByRole('alert').textContent).toBe(shown);
  });

  it('confirms a success that has a message', () => {
    render(<Notice result={{ ok: true, message: 'Saved.' }} />);
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });

  it.each([
    ['before any action', undefined],
    ['for a success without a message', { ok: true }],
  ])('shows nothing %s', (_, result) => {
    const { container } = render(<Notice result={result} />);
    expect(container.innerHTML).toBe('');
  });
});
