import { createCssVariablesTheme, type ThemeRegistration } from 'shiki/core';

/**
 * The one syntax-highlighting theme of the site, shared by the server's
 * highlighter (lib/highlight.server) and the code editor
 * (ui/code-editor.client), so code looks the same wherever it appears.
 *
 * The theme itself holds no colours. It names CSS variables
 * (`--shiki-token-keyword`, …), which `styles/app.css` defines beside the palettes.
 */
export const highlightTheme: ThemeRegistration = createCssVariablesTheme({
  name: 'yato',
  variablePrefix: '--shiki-',
  fontStyle: true,
});

const VARIABLE = /^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/;

/**
 * The theme with every `var(--shiki-…)` replaced by a concrete colour, for
 * consumers that cannot use CSS variables (Monaco). `colourOf` gets the
 * variable's name and returns its colour, or `undefined` when it has none:
 * such a colour is left out, and the rule keeps only what remains.
 */
export function resolveTheme(
  theme: ThemeRegistration,
  colourOf: (variable: string) => string | undefined,
): ThemeRegistration {
  const resolve = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined;
    const match = VARIABLE.exec(value.trim());
    if (!match) return value;
    return colourOf(match[1] ?? '') ?? match[2]?.trim();
  };
  const colors = Object.fromEntries(
    Object.entries(theme.colors ?? {}).flatMap(([key, value]) => {
      const colour = resolve(value);
      return colour === undefined ? [] : [[key, colour]];
    }),
  );
  const tokenColors = (theme.tokenColors ?? []).flatMap((rule) => {
    const { foreground, background, ...rest } = rule.settings;
    const settings = {
      ...rest,
      ...(resolve(foreground) === undefined ? {} : { foreground: resolve(foreground) }),
      ...(resolve(background) === undefined ? {} : { background: resolve(background) }),
    };
    return Object.keys(settings).length === 0 ? [] : [{ ...rule, settings }];
  });
  return { ...theme, colors, tokenColors };
}
