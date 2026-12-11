// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_THEME_SCRIPT, currentPalette, initialPalette, watchPalette } from './theme';

const media = () => {
  let matches = false;
  const listeners: (() => void)[] = [];
  const query = {
    get matches() {
      return matches;
    },
    addEventListener: (_type: string, listener: () => void) => void listeners.push(listener),
  };
  return {
    query,
    listeners,
    systemDark: (dark: boolean) => {
      matches = dark;
    },
  };
};

beforeEach(() => {
  document.documentElement.removeAttribute('data-bs-theme');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('initialPalette', () => {
  it('renders a fixed choice as itself, and automatic as dark until the script corrects it', () => {
    expect(initialPalette('light')).toBe('light');
    expect(initialPalette('dark')).toBe('dark');
    expect(initialPalette('auto')).toBe('dark');
  });
});

describe('AUTO_THEME_SCRIPT', () => {
  it('sets the palette from the system, and follows a change to it', () => {
    const { query, listeners, systemDark } = media();
    const matchMedia = vi.fn(() => query);
    vi.stubGlobal('matchMedia', matchMedia);

    new Function(AUTO_THEME_SCRIPT)();

    expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    expect(currentPalette()).toBe('light');
    systemDark(true);
    for (const listener of listeners) listener();
    expect(currentPalette()).toBe('dark');
  });
});

describe('watchPalette', () => {
  it('hears every change of the attribute until its disconnect function runs', async () => {
    const seen: string[] = [];
    const stop = watchPalette((palette) => seen.push(palette));

    document.documentElement.setAttribute('data-bs-theme', 'light');
    await Promise.resolve();
    expect(seen).toEqual(['light']);

    stop();
    document.documentElement.setAttribute('data-bs-theme', 'dark');
    await Promise.resolve();
    expect(seen).toEqual(['light']);
  });
});
