import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { verdictKind } from '../ui/index';
import { color } from './tokens';

/**
 * The verdict palettes: one colour per kind of verdict, all equally bright.
 * "Equally bright" is measured as OKLCH lightness, which follows perceived
 * brightness across hues (unlike HSL lightness). Contrast against the
 * surfaces is checked with every other colour in contrast.test.ts, in both
 * palettes and with the same thresholds.
 */

const appCss = readFileSync(join(import.meta.dirname, 'app.css'), 'utf8');

type Palette = 'dark' | 'light';

const KINDS = Object.keys(color.verdict);

/** The custom properties of one palette block. */
function palette(palette: Palette): Record<string, string> {
  const selector = new RegExp(`:root\\[data-theme=["']${palette}["']\\]\\s*\\{`);
  const match = selector.exec(appCss);
  if (!match) throw new Error(`No block for the ${palette} palette`);
  const body = appCss.slice(match.index + match[0].length, appCss.indexOf('}', match.index));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name = '', value = '']) => [name, value.trim()]),
  );
}

const PALETTE = { dark: palette('dark'), light: palette('light') } as const;

const colourOf = (kind: string, palette: Palette) => {
  const colour = PALETTE[palette][`--oj-verdict-${kind}`];
  if (!colour) throw new Error(`No ${palette} colour for --oj-verdict-${kind}`);
  const hex = /^#[0-9a-f]{6}$/i.exec(colour)?.[0];
  if (!hex) throw new Error(`Not a hex colour: ${colour}`);
  return hex;
};

/** OKLab lightness (0 = black, 1 = white) of an sRGB colour. */
function oklabLightness(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
}

describe.each(['dark', 'light'] as const)('verdict colours (%s)', (palette) => {
  it('are equally bright', () => {
    const lightness = KINDS.map((kind) => oklabLightness(colourOf(kind, palette)));
    expect(Math.max(...lightness) - Math.min(...lightness)).toBeLessThan(0.01);
  });

  it('are distinct', () => {
    const colours = KINDS.map((kind) => colourOf(kind, palette));
    expect(new Set(colours).size).toBe(colours.length);
  });
});

describe('verdict colours', () => {
  it('give every verdict a kind, following the palette', () => {
    const kinds = Object.fromEntries(Object.entries(Verdict).map(([name, code]) => [name, verdictKind(code)]));
    expect(kinds).toEqual({
      AC: 'accepted',
      PE: 'presentation',
      WA: 'wrong',
      TLE: 'limit',
      MLE: 'limit',
      OLE: 'output',
      RE: 'runtime',
      CE: 'compile',
      RF: 'restricted',
      Q: 'neutral',
      JUDGING: 'neutral',
      JE: 'neutral',
      SE: 'neutral',
    });
  });
});
