// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubClipboard } from '~/testing/clipboard';
import { COPIED_MS } from './clipboard';
import { createCopyButton } from './copy-button';

afterEach(() => {
  vi.useRealTimers();
});

const target = () => {
  const element = document.createElement('pre');
  element.textContent = 'print(3)';
  return element;
};

const buttonFor = () =>
  createCopyButton({
    className: 'copy',
    label: 'Copy code',
    source: target,
  });

describe('createCopyButton', () => {
  it('keeps the accessible name in step with the visible label, then resets', async () => {
    vi.useFakeTimers();
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    const { button, status, dispose } = buttonFor();
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect([button.textContent, button.getAttribute('aria-label'), status.textContent]).toEqual([
      'Copied',
      'Copied',
      'Copied',
    ]);
    await vi.advanceTimersByTimeAsync(COPIED_MS);
    expect([button.textContent, button.getAttribute('aria-label'), status.textContent]).toEqual([
      'Copy',
      'Copy code',
      '',
    ]);
    dispose();
  });

  it('clears the Copied reset when disposed', async () => {
    vi.useFakeTimers();
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    const { button, dispose } = buttonFor();
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(button.textContent).toBe('Copied');
    dispose();
    await vi.advanceTimersByTimeAsync(COPIED_MS);
    expect(button.textContent).toBe('Copied');
  });

  it('ignores a copy that finishes after dispose', async () => {
    vi.useFakeTimers();
    const copied = Promise.withResolvers<void>();
    stubClipboard(vi.fn(() => copied.promise));
    const { button, status, dispose } = buttonFor();
    button.click();
    dispose();
    copied.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect([button.textContent, status.textContent]).toEqual(['Copy', '']);
  });
});
