import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * WCAG 2.2 AA contrast for every foreground/background pair the interface
 * uses, computed from the two palettes in styles/app.css alone. Touching a
 * colour re-checks everything, in both palettes with the same thresholds.
 *
 * Thresholds: 4.5 : 1 for text, 3 : 1 for the borders that identify a
 * control and for the focus ring (WCAG 1.4.11). The browser-level audit of
 * real pages is `pnpm audit:contrast` (scripts/audit-contrast.mjs).
 */

const appCss = readFileSync(join(import.meta.dirname, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first block whose selector matches. */
function block(css: string, selector: RegExp): string {
  const match = selector.exec(css);
  if (!match) throw new Error(`No block for ${selector}`);
  return css.slice(match.index + match[0].length, css.indexOf('}', match.index));
}

/** Custom-property declarations of the first block whose selector matches. */
function declarations(css: string, selector: RegExp): Record<string, string> {
  return Object.fromEntries(
    [...block(css, selector).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name = '', value = '']) => [
      name,
      value.trim(),
    ]),
  );
}

type Palette = 'light' | 'dark';
type Vars = Record<string, string>;

const ROOT = /^:root\s*\{/m;
const paletteBlock = (palette: Palette) => new RegExp(`:root\\[data-theme="${palette}"\\]\\s*\\{`);

/** The custom properties in effect for a palette: the non-colour root, then the palette's own block. */
const paletteVars = (palette: Palette): Vars => ({
  ...declarations(appCss, ROOT),
  ...declarations(appCss, paletteBlock(palette)),
});

type Rgba = [number, number, number, number];

function resolve(value: string, scope: Vars, depth = 0): string {
  if (depth > 10) throw new Error(`Cyclic variable in ${value}`);
  return value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const next = scope[name];
    if (next === undefined) throw new Error(`Undefined variable ${name}`);
    return resolve(next, scope, depth + 1);
  });
}

function parse(value: string, scope: Vars): Rgba {
  const text = resolve(value, scope).trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).concat(1) as Rgba;
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(text)?.[1];
  if (rgba) {
    const [r = 0, g = 0, b = 0, a = 1] = rgba.split(',').map(Number);
    return [r, g, b, a];
  }
  throw new Error(`Cannot parse colour ${value} → ${text}`);
}

/** Composites a translucent colour over an opaque one. */
const over = ([r, g, b, a]: Rgba, [br, bg, bb]: Rgba): Rgba => [
  r * a + br * (1 - a),
  g * a + bg * (1 - a),
  b * a + bb * (1 - a),
  1,
];

function luminance([r, g, b]: Rgba): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** `background` is composited over `base` (the page unless given), then `foreground` over that. */
function ratio(foreground: string, background: string, scope: Vars, base = 'var(--oj-page)'): number {
  const bg = over(parse(background, scope), parse(base, scope));
  const fg = over(parse(foreground, scope), bg);
  const [light = 0, dark = 0] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

/** Surfaces text sits on: page, cards, table heads, row hover, the own row and menu highlight, popups. */
const SURFACES = ['page', 'panel', 'head', 'hover', 'own', 'raised'];
const TONES = ['success', 'danger', 'warning', 'info'];

type Pair = [name: string, foreground: string, background: string, base?: string];

function check(pairs: Pair[], minimum: number, scope: Vars) {
  const failures = pairs
    .map(([name, fg, bg, base]) => [name, ratio(fg, bg, scope, base)] as const)
    .filter(([, value]) => value < minimum)
    .map(([name, value]) => `${name}: ${value} : 1`);
  expect(failures, `below ${minimum} : 1`).toEqual([]);
}

const on = (name: string, surfaces: string[]): Pair[] =>
  surfaces.map((surface) => [`${name} on ${surface}`, `var(--oj-${name})`, `var(--oj-${surface})`]);

describe.each(['dark', 'light'] as const)('contrast (%s palette, WCAG AA)', (palette) => {
  it(`reads the ${palette} palette`, () => {
    const vars = paletteVars(palette);
    expect(resolve('var(--oj-page)', vars)).toBe(palette === 'dark' ? '#121212' : '#f0f0f0');
    expect(resolve('var(--oj-panel)', vars)).toBe(palette === 'dark' ? '#1b1b1b' : '#f9f9f9');
    expect(ratio('#ffffff', '#000000', vars)).toBe(21);
  });

  it('every text tier and link on every surface', () => {
    check(
      ['strong', 'body', 'muted', 'faint', 'link', 'link-hover'].flatMap((tier) => on(tier, SURFACES)),
      4.5,
      paletteVars(palette),
    );
  });

  it('the page and cards are never pure white or near-black', () => {
    const vars = paletteVars(palette);
    for (const surface of ['page', 'panel']) {
      const value = luminance(parse(`var(--oj-${surface})`, vars));
      expect(value, surface).toBeGreaterThanOrEqual(0.005);
      expect(value, surface).toBeLessThanOrEqual(0.95);
    }
  });

  it('main button text on ink', () => {
    check([['on-ink on ink', 'var(--oj-on-ink)', 'var(--oj-ink)']], 4.5, paletteVars(palette));
  });

  it("every tone's text on its tint and on the surfaces", () => {
    check(
      TONES.flatMap((tone): Pair[] => [
        [`${tone} on its tint over page`, `var(--oj-${tone})`, `var(--oj-${tone}-bg)`],
        [`${tone} on its tint over panel`, `var(--oj-${tone})`, `var(--oj-${tone}-bg)`, 'var(--oj-panel)'],
        ...on(tone, ['page', 'panel', 'raised']),
      ]),
      4.5,
      paletteVars(palette),
    );
  });

  it('every verdict on page, panel, hover and own', () => {
    const vars = paletteVars(palette);
    const verdicts = Object.keys(vars).filter((name) => name.startsWith('--oj-verdict-'));
    expect(verdicts).toHaveLength(9);
    check(
      verdicts.flatMap((verdict) => on(verdict.slice('--oj-'.length), ['page', 'panel', 'hover', 'own'])),
      4.5,
      vars,
    );
  });

  it('every syntax colour on the code background', () => {
    const code = { ...paletteVars(palette), ...declarations(appCss, /\.oj-code\s*\{/) };
    const tokens = Object.keys(code).filter((name) => name.startsWith('--shiki-') && name !== '--shiki-background');
    expect(tokens.length).toBeGreaterThan(8);
    check(
      tokens.map((token): Pair => [token, `var(${token})`, 'var(--oj-code-bg)']),
      4.5,
      code,
    );
  });

  it('control borders, ink and the focus ring stand out', () => {
    check(
      [
        ...on('control', ['page', 'panel', 'head']),
        ...on('ink', ['page', 'panel']),
        ...on('ring', ['page', 'panel', 'raised']),
      ],
      3,
      paletteVars(palette),
    );
  });

  it('placeholder text is faint, which passes on the page', () => {
    // Inputs sit on the page; the preflight's default (half of currentColor) would not pass.
    const colour = /(?:^|;)\s*color\s*:\s*([^;]+);/.exec(block(appCss, /^::placeholder\s*\{/m))?.[1] ?? '';
    check([['placeholder on page', colour, 'var(--oj-page)']], 4.5, paletteVars(palette));
  });

  it('muted text on the header bar', () => {
    check([['muted on the bar', 'var(--oj-muted)', 'var(--oj-bar)']], 4.5, paletteVars(palette));
  });

  it('declares its colour scheme for native widgets', () => {
    expect(block(appCss, paletteBlock(palette))).toMatch(new RegExp(`color-scheme:\\s*${palette}\\s*;`));
  });
});

describe('the palettes in styles/app.css', () => {
  it('defines the same custom properties in both, so neither misses a colour', () => {
    const dark = declarations(appCss, paletteBlock('dark'));
    const light = declarations(appCss, paletteBlock('light'));
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
  });

  it('keeps non-colour values out of the palettes: fonts and corner radii are one set', () => {
    const root = declarations(appCss, ROOT);
    const dark = declarations(appCss, paletteBlock('dark'));
    const light = declarations(appCss, paletteBlock('light'));
    for (const [name, value] of Object.entries(root)) {
      expect(dark, name).not.toHaveProperty(name);
      expect(light, name).not.toHaveProperty(name);
      expect(value).not.toBe('');
    }
    for (const name of ['--oj-font-sans', '--oj-font-mono']) expect(root[name]).toBeDefined();
    expect(Object.keys(root).filter((name) => name.startsWith('--oj-radius-'))).toHaveLength(4);
  });

  it('has no colour literal outside the two palette blocks', () => {
    const outside = appCss
      .replace(/:root\[data-theme="dark"\]\s*\{[\s\S]*?\n\}/, '')
      .replace(/:root\[data-theme="light"\]\s*\{[\s\S]*?\n\}/, '');
    const literals = outside.match(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch)\([^)]*\)/gi) ?? [];
    expect(literals).toEqual([]);
  });
});
