import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * WCAG 2.2 AA contrast for every foreground/background pair the interface
 * uses, computed from the real stylesheets: Bootstrap's colour modes as
 * shipped, plus the two palettes in styles/app.css. Upgrading Bootstrap or
 * touching a colour re-checks everything, in both palettes with the same
 * thresholds.
 *
 * Thresholds: 4.5 : 1 for text, 3 : 1 for the borders that identify a
 * control (WCAG 1.4.11). The browser-level audit of real pages is
 * `pnpm audit:contrast` (scripts/audit-contrast.mjs).
 */

const bootstrapCss = readFileSync(createRequire(import.meta.url).resolve('bootstrap/dist/css/bootstrap.css'), 'utf8');
const appCss = readFileSync(join(import.meta.dirname, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Custom-property declarations of the first block whose selector matches. */
function declarations(css: string, selector: RegExp): Record<string, string> {
  const match = selector.exec(css);
  if (!match) throw new Error(`No block for ${selector}`);
  const body = css.slice(match.index + match[0].length, css.indexOf('}', match.index));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name = '', value = '']) => [name, value.trim()]),
  );
}

type Palette = 'light' | 'dark';

/**
 * The custom properties in effect for a palette, in cascade order: Bootstrap's
 * light root, its dark block for dark, then our non-colour root and the
 * palette's own block.
 */
function paletteVars(palette: Palette): Record<string, string> {
  const bootstrap = {
    ...declarations(bootstrapCss, /:root,\s*\[data-bs-theme=light\]\s*\{/),
    ...(palette === 'dark' ? declarations(bootstrapCss, /\[data-bs-theme=dark\]\s*\{/) : {}),
  };
  const app = {
    ...declarations(appCss, /^:root\s*\{/m),
    ...declarations(appCss, new RegExp(`:root\\[data-bs-theme=["']${palette}["']\\]\\s*\\{`)),
  };
  return { ...bootstrap, ...app };
}

const PALETTE = { light: paletteVars('light'), dark: paletteVars('dark') } as const;
type Vars = Record<string, string>;

const scoped = (selector: RegExp, palette: Palette) => ({
  ...PALETTE[palette],
  ...declarations(appCss, selector),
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
  if (text === 'white') return [255, 255, 255, 1];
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

function ratio(foreground: string, background: string, scope: Vars): number {
  const page = parse('var(--bs-body-bg)', scope);
  const bg = over(parse(background, scope), page);
  const fg = over(parse(foreground, scope), bg);
  const [light = 0, dark = 0] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

/** Surfaces text appears on: page and cards, card headers / table headers / navbar, hover. */
const SURFACES = { page: 'var(--bs-body-bg)', raised: 'var(--bs-tertiary-bg)', hover: 'var(--bs-secondary-bg)' };
const TONES = ['primary', 'secondary', 'success', 'danger', 'warning', 'info'];

function check(pairs: [name: string, foreground: string, background: string][], minimum: number, scope: Vars) {
  const failures = pairs
    .map(([name, fg, bg]) => [name, ratio(fg, bg, scope)] as const)
    .filter(([, value]) => value < minimum)
    .map(([name, value]) => `${name}: ${value} : 1`);
  expect(failures, `below ${minimum} : 1`).toEqual([]);
}

const onSurfaces = (name: string, colour: string): [string, string, string][] =>
  Object.entries(SURFACES).map(([surface, bg]) => [`${name} on ${surface}`, colour, bg]);

describe.each(['dark', 'light'] as const)('contrast (%s mode, WCAG AA)', (palette) => {
  const vars = PALETTE[palette];

  it(`reads the ${palette} palette`, () => {
    expect(resolve('var(--bs-body-bg)', vars)).toBe(palette === 'dark' ? '#0d1117' : '#ffffff');
    expect(ratio('#ffffff', '#000000', vars)).toBe(21);
  });

  it('body, secondary and link text on every surface', () => {
    // .navbar: --bs-navbar-color is 65 % of the emphasis colour.
    const navbar = `rgba(${resolve('var(--bs-emphasis-color-rgb)', vars)}, 0.65)`;
    check(
      [
        ...onSurfaces('body text', 'var(--bs-body-color)'),
        ...onSurfaces('secondary text (hints, meta, table headers, placeholders)', 'var(--bs-secondary-color)'),
        ...onSurfaces('link', 'var(--bs-link-color)'),
        ...onSurfaces('hovered link', 'var(--bs-link-hover-color)'),
        ['navbar link', navbar, 'var(--bs-tertiary-bg)'],
        ['inline code', 'var(--bs-code-color)', 'var(--bs-body-bg)'],
      ],
      4.5,
      vars,
    );
  });

  it('every tone as text, as a badge, as an alert and as a scoreboard cell', () => {
    check(
      TONES.flatMap((tone): [string, string, string][] => [
        ...onSurfaces(`${tone} text`, `var(--bs-${tone}-text-emphasis)`),
        [`${tone} on its subtle fill`, `var(--bs-${tone}-text-emphasis)`, `var(--bs-${tone}-bg-subtle)`],
      ]),
      4.5,
      vars,
    );
  });

  it('buttons in every state', () => {
    const secondary = scoped(/\.oj-btn-secondary\s*\{/, palette);
    check(
      [
        ['secondary button', 'var(--bs-btn-color)', 'var(--bs-body-bg)'],
        ['secondary button in a card header', 'var(--bs-btn-color)', 'var(--bs-tertiary-bg)'],
        ['secondary button, hover', 'var(--bs-btn-hover-color)', 'var(--bs-btn-hover-bg)'],
        ['secondary button, active', 'var(--bs-btn-active-color)', 'var(--bs-btn-active-bg)'],
      ],
      4.5,
      secondary,
    );
    const danger = scoped(/\.oj-btn-danger\s*\{/, palette);
    check(
      [
        ['danger button', 'var(--bs-btn-color)', 'var(--bs-body-bg)'],
        // Hover and active fill with Bootstrap's danger red.
        ['danger button, hover', 'var(--bs-btn-hover-color)', 'var(--bs-danger)'],
      ],
      4.5,
      danger,
    );
    check(
      [
        ['primary button', 'var(--bs-white)', 'var(--bs-btn-bg)'],
        ['primary button, hover', 'var(--bs-white)', 'var(--bs-btn-hover-bg)'],
        ['primary button, active', 'var(--bs-white)', 'var(--bs-btn-active-bg)'],
      ],
      5,
      scoped(/\.oj-btn-primary\s*\{/, palette),
    );
    check(
      [
        ['dropdown item, highlighted', 'var(--bs-emphasis-color)', 'var(--bs-secondary-bg)'],
        ['tooltip', 'var(--bs-body-bg)', 'var(--bs-emphasis-color)'],
        ['own scoreboard row', 'var(--bs-body-color)', 'var(--bs-primary-bg-subtle)'],
      ],
      4.5,
      vars,
    );
  });

  it('menus (Base UI menus dressed as Bootstrap dropdowns)', () => {
    const menu = scoped(/\.oj-pop\s*\{/, palette);
    check(
      [
        ['menu section header', 'var(--bs-dropdown-header-color)', 'var(--bs-body-bg)'],
        ['menu item', 'var(--bs-body-color)', 'var(--bs-body-bg)'],
      ],
      4.5,
      menu,
    );
  });

  it('control borders stand out from the page (non-text, 3 : 1)', () => {
    check(
      [
        ['input, select and checkbox border', 'var(--bs-gray-600)', 'var(--bs-body-bg)'],
        ['secondary button border', 'var(--bs-btn-border-color)', 'var(--bs-body-bg)'],
        ['focus ring colour', 'var(--bs-primary)', 'var(--bs-body-bg)'],
      ],
      3,
      scoped(/\.oj-btn-secondary\s*\{/, palette),
    );
  });

  it('every verdict colour on every surface', () => {
    const kinds = Object.keys(vars).filter((name) => name.startsWith('--oj-verdict-'));
    expect(kinds).toHaveLength(9);
    check(
      kinds.flatMap((kind) => onSurfaces(kind, `var(${kind})`)),
      4.5,
      vars,
    );
  });

  it('every syntax-highlighting colour on the code background', () => {
    const code = scoped(/\.oj-code\s*\{/, palette);
    const tokens = Object.keys(code).filter((name) => name.startsWith('--shiki-') && name !== '--shiki-background');
    expect(tokens.length).toBeGreaterThan(8);
    check(
      tokens.map((token): [string, string, string] => [token, `var(${token})`, 'var(--bs-tertiary-bg)']),
      4.5,
      code,
    );
  });
});

describe('the palettes in styles/app.css', () => {
  const dark = declarations(appCss, /:root\[data-bs-theme="dark"\]\s*\{/);
  const light = declarations(appCss, /:root\[data-bs-theme="light"\]\s*\{/);
  const root = declarations(appCss, /^:root\s*\{/m);

  it('defines the same custom properties in both, so neither misses a colour', () => {
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
  });

  it('keeps non-colour values out of the palettes: fonts and corner radii are one set', () => {
    for (const [name, value] of Object.entries(root)) {
      expect(dark, name).not.toHaveProperty(name);
      expect(light, name).not.toHaveProperty(name);
      expect(value).not.toBe('');
    }
    for (const name of ['--bs-font-sans-serif', '--bs-font-monospace']) expect(root[name]).toBeDefined();
    expect(Object.keys(root).filter((name) => name.startsWith('--bs-border-radius')).length).toBeGreaterThanOrEqual(5);
  });

  it('companions every --name-rgb with the hex of --name, in both palettes', () => {
    for (const palette of [dark, light]) {
      for (const [name, value] of Object.entries(palette)) {
        const rgb = /^--(.+)-rgb$/.exec(name)?.[1];
        if (rgb) expect(value.replace(/\s+/g, ' '), name).toBe(hexAsRgb(palette[`--${rgb}`] ?? ''));
      }
    }
  });

  it('has no colour literal outside the two palette blocks', () => {
    const outside = appCss
      .replace(/:root\[data-bs-theme="dark"\]\s*\{[\s\S]*?\n\}/, '')
      .replace(/:root\[data-bs-theme="light"\]\s*\{[\s\S]*?\n\}/, '');
    const literals = outside.match(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch)\([^)]*\)/gi) ?? [];
    // The dialog backdrop suits both palettes, and the editor focus ring is Bootstrap's own.
    expect(literals).toEqual(['rgba(0, 0, 0, 0.5)', '#86b7fe', 'rgba(13, 110, 253, 0.25)']);
  });
});

/** `13, 17, 23` for `#0d1117`, as Bootstrap writes its translucent-fill companions. */
function hexAsRgb(hex: string): string {
  const value = hex.trim();
  if (!/^#[0-9a-f]{6}$/i.test(value)) return '';
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).join(', ');
}
