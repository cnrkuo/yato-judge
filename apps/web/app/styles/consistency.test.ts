import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '~/lib/markdown.server';
import { charactersOf } from '~/testing/woff2';
import * as tokens from './tokens';

/**
 * Enforce the interface rules. If one of these fails, the fix is almost
 * never to relax the test: use a UI-kit component, or add the class to
 * ui/classes.ts.
 */

const appDir = join(import.meta.dirname, '..');

function files(dir: string, match: (name: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path, match);
    return match(entry.name) ? [path] : [];
  });
}

const rel = (path: string) => relative(appDir, path);
const read = (path: string) => readFileSync(path, 'utf8');
/** Comments may mention anything; only code is checked. */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const sources = files(
  appDir,
  (name) => /\.tsx?$/.test(name) && !name.includes('.test.') && !name.endsWith('.d.ts'),
).filter((path) => !relative(appDir, path).startsWith('paraglide/'));
const components = sources.filter((path) => path.endsWith('.tsx'));
/** Everything that is not the UI kit: routes, shared page components, root. */
const pages = components.filter((path) => !rel(path).startsWith('ui/'));

function offenders(paths: string[], pattern: RegExp): string[] {
  return paths.flatMap((path) => {
    const lines = code(read(path)).split('\n');
    return lines.flatMap((line, index) =>
      pattern.test(line) ? [`${rel(path)}:${index + 1}: ${line.trim().slice(0, 80)}`] : [],
    );
  });
}

const fontsCss = code(existsSync(join(appDir, 'styles/fonts.css')) ? read(join(appDir, 'styles/fonts.css')) : '');
const fontFaces = [...fontsCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body = '']) => {
  const value = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(body)?.[1]?.trim() ?? '';
  return {
    family: value('font-family').replaceAll('"', ''),
    style: value('font-style'),
    file: /url\("([^"]+)"\)/.exec(body)?.[1] ?? '',
    ranges: [...value('unicode-range').matchAll(/U\+([\da-f]+)(?:-([\da-f]+))?/gi)].map(
      ([, first = '', last = first]) => [Number.parseInt(first, 16), Number.parseInt(last, 16)] as const,
    ),
  };
});
const STAND_IN = 'Open Sans Stand-in';
const fontPath = (file: string) => join(appDir, file.startsWith('./') ? 'styles' : '../node_modules', file);
/** The file the browser fetches for a character: of the rules whose range has it, it takes the last. */
const fileFor = (character: string, family: string, style = '') => {
  const point = character.codePointAt(0) ?? 0;
  return fontFaces.findLast(
    (face) =>
      face.family === family &&
      face.style === style &&
      face.ranges.some(([first, last]) => first <= point && point <= last),
  )?.file;
};

describe('interface consistency', () => {
  it('has files to check', () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  it('styles with UnoCSS plus exactly one stylesheet of our own, after a reset and the fonts', () => {
    expect(files(appDir, (name) => name.endsWith('.css')).map(rel)).toEqual([
      'styles/app.css',
      'styles/fonts.css',
      'styles/reset.css',
    ]);
    // Fonts only: nothing in it styles an element.
    expect(fontsCss.replace(/@font-face\s*\{[^}]*\}/g, '').trim()).toBe('');
    const manifest = JSON.parse(read(join(appDir, '..', 'package.json'))) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(manifest.devDependencies.unocss).toMatch(/^\^66\./);
    expect({ ...manifest.dependencies, ...manifest.devDependencies }).not.toHaveProperty('bootstrap');
    expect(JSON.stringify(manifest)).not.toMatch(/tailwind|react-bootstrap|"@popperjs/);
    // The generated utilities come first, so app.css can refine them.
    const root = code(read(join(appDir, 'root.tsx')));
    const uno = root.search(/import ['"]virtual:uno\.css['"]/);
    expect(uno).toBeGreaterThanOrEqual(0);
    expect(uno).toBeLessThan(root.search(/import ['"]\.\/styles\/app\.css['"]/));
    // The reset comes before every other stylesheet, so any of them can override it.
    expect(root.search(/import ['"]\.\/styles\/reset\.css['"]/)).toBe(root.search(/import ['"][^'"]+\.css['"]/));
    expect(root).not.toMatch(/(?:from|import) ['"]bootstrap[/'"]/);
  });

  it('prefixes every class of its own with oj- so it cannot collide with UnoCSS utilities', () => {
    const css = read(join(appDir, 'styles/app.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    const own = [...css.matchAll(/(?:^|[\s,>+~(])\.([a-zA-Z][\w-]*)/gm)].map(([, name = '']) => name);
    // Classes that Shiki and the Markdown math pipeline put in their output, which app.css styles.
    const allowed = new Set(['line', 'math-display', 'temml-error']);
    expect(own.filter((name) => !name.startsWith('oj-') && !allowed.has(name))).toEqual([]);
  });

  it('has exactly two theme writers', () => {
    const all = sources.map((path) => [rel(path), code(read(path))] as const);
    const writers = (pattern: RegExp) => all.filter(([, text]) => pattern.test(text)).map(([path]) => path);
    // The inline script, which also follows a change of the system setting.
    expect(writers(/setAttribute\(\s*['"]data-theme['"]/)).toEqual(['lib/theme.ts']);
    expect(writers(/prefers-color-scheme/)).toEqual(['lib/theme.ts']);
    // The server-rendered attribute on <html>, always an expression.
    expect(writers(/data-theme=/)).toEqual(['root.tsx']);
    const root = read(join(appDir, 'root.tsx'));
    expect(root).not.toMatch(/data-theme="(light|dark)"/);
    expect(root).toMatch(/content="light dark"/);
  });

  it('keeps rules for bare elements in the base layer, so that any class beats them', () => {
    /** The selectors of a stylesheet that are in no cascade layer, those in media queries too. */
    const unlayered = (css: string): string[] => {
      const selectors: string[] = [];
      for (let at = 0; at < css.length; ) {
        const open = css.indexOf('{', at);
        if (open < 0) break;
        const head = css.slice(at, open).trim().replace(/\s+/g, ' ');
        let depth = 1;
        let end = open + 1;
        for (; depth > 0 && end < css.length; end++) depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
        if (head.startsWith('@media')) selectors.push(...unlayered(css.slice(open + 1, end - 1)));
        else if (!head.startsWith('@')) selectors.push(head);
        at = end;
      }
      return selectors;
    };
    const outside = ['reset', 'app'].flatMap((name) => unlayered(code(read(join(appDir, `styles/${name}.css`)))));
    expect(outside.filter((selector) => !selector.includes('.oj-'))).toEqual([
      ':root',
      ':root[data-theme="dark"]',
      ':root[data-theme="light"]',
      // Focus shows on every component, so these must beat the component's own border.
      ':focus-visible',
      ':is(input, select, textarea):focus',
    ]);
  });

  it('has no colour literal outside the palette blocks', () => {
    const css = code(read(join(appDir, 'styles/app.css')))
      .replace(/:root\[data-theme="dark"\]\s*\{[\s\S]*?\n\}/, '')
      .replace(/:root\[data-theme="light"\]\s*\{[\s\S]*?\n\}/, '');
    const literals = css.match(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch)\([^)]*\)/gi) ?? [];
    expect(literals).toEqual([]);
  });

  describe('in the .css.ts files', () => {
    const styles = sources.filter((path) => path.endsWith('.css.ts'));
    /** Every `name: value` whose name matches, as [file:line, name, value without quotes]. */
    const declarations = (name: RegExp) =>
      styles.flatMap((path) =>
        code(read(path))
          .split('\n')
          .flatMap((line, index) =>
            [...line.matchAll(/\b(\w+): (`[^`]*`|'[^']*'|[\w.]+)/g)]
              .filter(([, property = '']) => name.test(property))
              .map(([, property = '', value = '']) => [`${rel(path)}:${index + 1}`, property, value] as const),
          ),
      );

    it('has files to check', () => {
      expect(styles.length).toBeGreaterThan(0);
    });

    it('names no colour outside the palettes', () => {
      expect(offenders(styles, /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i)).toEqual([]);
    });

    it("rounds corners only with the theme's radii", () => {
      const corners = declarations(/^border\w*Radius$/);
      expect(corners.filter(([, , value]) => !/^(radius\.\w+|'50%'|'0')$/.test(value))).toEqual([]);
    });

    it('writes a size that has a name by its name', () => {
      const unnamed = (property: RegExp, sizes: Record<string, string>) =>
        declarations(property).filter(([, , value]) =>
          value
            .replace(/[`']/g, '')
            .split(' ')
            .some((part) => Object.values(sizes).includes(part.replace(/^-/, ''))),
        );
      expect([
        ...unnamed(/^(gap|rowGap|columnGap|(padding|margin)\w*)$/, tokens.space),
        ...unnamed(/^fontSize$/, tokens.text),
        ...unnamed(/^(height|minHeight)$/, tokens.height),
      ]).toEqual([]);
    });

    it('forces nothing with !important, except over the styles Temml writes into an element', () => {
      expect(offenders(styles, /!important/).filter((at) => !at.startsWith('ui/prose.css.ts'))).toEqual([]);
    });
  });

  it('self-hosts Open Sans and JetBrains Mono, and loads no font from a CDN', () => {
    const css = read(join(appDir, 'styles/app.css'));
    expect(code(read(join(appDir, 'root.tsx')))).toMatch(/import ['"]\.\/styles\/fonts\.css['"]/);
    expect(new Set(fontFaces.map((face) => face.family))).toEqual(
      new Set(['Open Sans Variable', 'Open Sans Stand-in', 'JetBrains Mono', 'YATO Math']),
    );
    expect(css).toMatch(/--oj-font-sans:\s*['"]Open Sans Variable['"]/);
    expect(css).toMatch(/--oj-font-mono:\s*['"]JetBrains Mono['"]/);
    expect(offenders(sources, /fonts\.(googleapis|gstatic)\.com|use\.typekit|fonts\.bunny/)).toEqual([]);
  });

  it('declares only font files that exist', () => {
    const missing = fontFaces.filter((face) => face.family !== STAND_IN && !existsSync(fontPath(face.file)));
    expect(missing.map((face) => face.file)).toEqual([]);
  });

  it('stands in for Open Sans, until it is there, with fonts of the device, and only for characters it will draw', () => {
    expect(code(read(join(appDir, 'styles/app.css')))).toMatch(
      /--oj-font-sans:\s*"Open Sans Variable", "Open Sans Stand-in", system-ui,/,
    );
    const standIns = fontFaces.filter((face) => face.family === STAND_IN);
    expect(standIns.map((face) => face.file)).toEqual(standIns.map(() => ''));
    const latin = new Set(charactersOf(fontPath(fileFor('a', 'Open Sans Variable', 'normal') ?? '')));
    const claimed = standIns.flatMap(({ ranges }) =>
      ranges.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, k) => first + k)),
    );
    expect(claimed).toContain(' '.codePointAt(0));
    expect(claimed.filter((point) => !latin.has(point))).toEqual([]);
  });

  it('shows its own English with one file per Open Sans style: no other file claims a character of it', () => {
    const written = [read(join(appDir, '../messages/en.json')), ...sources.map((path) => code(read(path)))].join('');
    const characters = [...new Set(written)].filter((character) => character > '\u007f');
    expect(characters).toContain('→');
    const fetched = characters.flatMap((character) => {
      const file = fileFor(character, 'Open Sans Variable', 'normal');
      return file && !file.includes('-latin-wght-') ? [`${character} ${file}`] : [];
    });
    expect(fetched).toEqual([]);
  });

  it('writes formulas with the small math font alone', async () => {
    const formulas = String.raw`
      1 \le N \le 2 \times 10^5 , -10^9 < a_i \neq a_{i+1} \geqslant 0, x \leqslant y
      O(N \log^2 N) = \mathcal{O}\left(\frac{n}{2}\right), \Theta(\sqrt[3]{n}), \Omega(1), \binom{n}{k}, \operatorname{lcm}(a, b)
      \sum_{i=1}^{n} \left\lfloor \frac{a_i}{k} \right\rfloor \bmod 998244353, \prod_{p \mid n} p \pmod m, \int_0^\infty e^{-x} dx
      a \oplus b \otimes c \land d \lor \lnot e, a \equiv b, \gcd(a, b) \nmid c, \lceil x \rceil, \lvert S \rvert, \lVert v \rVert
      \forall x \in S, \exists y \notin T \subseteq U \cup V \cap W \setminus \emptyset, \varnothing, \{1, 2, \dots, n\}, 1 \cdots n
      \mathbb{Z}, \mathbb{R}, \mathbb{N}, \mathbf{v}, \mathrm{ans}, \mathtt{AC}, \texttt{0b01}, \text{if }x, \textbf{no}
      \hat{x}, \widehat{xy}, \bar{x}, \overline{AB}, \vec{v}, \overrightarrow{AB}, \tilde{x}, \dot{x}, \underbrace{a + b}_{2}, x', x''
      \alpha, \beta, \gamma, \delta, \varepsilon, \theta, \lambda, \mu, \pi, \sigma, \varphi, \omega, \Delta, \Sigma, \Phi
      a \to b, a \gets b, a \Rightarrow b, a \iff b, a \mapsto b, \angle ABC = 90^\circ, AB \perp CD, AB \parallel CD, \triangle ABC, \star, \ell
      f(x) = \begin{cases} 0 & x < 0 \\ 1 & \text{otherwise} \end{cases}, \begin{pmatrix} 1 & 0 \\ \vdots & \ddots \end{pmatrix}
    `
      .trim()
      .split('\n');
    const source = formulas.map((tex) => `$${tex.trim()}$`).join('\n\n');
    const html = await renderMarkdown(source, { sampleLabels: { input: '', output: '' } });
    expect(html).not.toContain('temml-error');
    const written = html
      .replace(/<annotation[\s\S]*?<\/annotation>|<[^>]+>/g, '')
      .replace(/&#x([\da-f]+);/gi, (_, point) => String.fromCodePoint(Number.parseInt(point, 16)));
    expect(written).toContain('∑');
    const fetched = new Set([...written].map((character) => fileFor(character, 'YATO Math')));
    fetched.delete(undefined);
    expect([...fetched]).toEqual(['./stix-two-math/tex.woff2']);
  });

  it('has the pieces of tall brackets in the small math font, since Firefox asks for them as characters', () => {
    const pieces = Array.from({ length: 21 }, (_, k) => String.fromCodePoint(0x239b + k));
    expect([pieces[0], pieces.at(-1)]).toEqual(['⎛', '⎯']);
    const fetched = new Set([...pieces, '⏐'].map((piece) => fileFor(piece, 'YATO Math')));
    expect([...fetched]).toEqual(['./stix-two-math/tex.woff2']);
  });

  it('declares for the small math font the characters it has, neither more nor less', () => {
    const face = fontFaces.find(({ file }) => file.startsWith('./stix-two-math/'));
    const declared = face?.ranges.flatMap(([first, last]) =>
      Array.from({ length: last - first + 1 }, (_, k) => first + k),
    );
    expect(declared).toEqual(charactersOf(fontPath(face?.file ?? '')));
  });

  it('names each fallback font once', () => {
    const css = code(read(join(appDir, 'styles/app.css')));
    for (const [, stack = ''] of css.matchAll(/--oj-font-(?:sans|mono):\s*([^;]+);/g)) {
      const names = stack.split(',').map((name) => name.trim().replace(/['"]/g, ''));
      expect(names).toEqual([...new Set(names)]);
    }
  });

  it('links from the document head only to files this site has', () => {
    const root = code(read(join(appDir, 'root.tsx')));
    const linked = [...root.matchAll(/\brel: '[^']+'[^}]*\bhref: '\/([^']+)'/g)].map(([, path = '']) => path);
    expect(linked).toContain('favicon.ico');
    expect(linked.filter((path) => !existsSync(join(appDir, '../public', path)))).toEqual([]);
  });

  it('falls back to the system fonts for Traditional Chinese', () => {
    const stack = /--oj-font-sans:\s*([^;]+);/.exec(read(join(appDir, 'styles/app.css')))?.[1] ?? '';
    for (const font of ['"Noto Sans TC"', '"PingFang TC"', '"Microsoft JhengHei"']) expect(stack).toContain(font);
  });

  it('keeps corners at most 8 px, except pills', () => {
    const css = code(read(join(appDir, 'styles/app.css')));
    const radii = [...css.matchAll(/--oj-radius-[\w-]+:\s*([^;]+);/g)].map(([, value = '']) => value.trim());
    expect(radii.length).toBeGreaterThan(0);
    expect(radii.filter((value) => !/^\d+(\.\d+)?px$/.test(value) || Number.parseFloat(value) > 8)).toEqual([]);
    const corners = [...css.matchAll(/(?<![\w-])border-radius:\s*([^;]+);/g)].map(([, value = '']) => value.trim());
    expect(corners.filter((value) => !/^(var\(--oj-radius-[\w-]+\)|9999px|50%)$/.test(value))).toEqual([]);
    // A misspelt radius would be undefined, and the corner square.
    const declared = new Set([...css.matchAll(/(--oj-radius-[\w-]+):/g)].map(([, name]) => name));
    const used = [...css.matchAll(/var\((--oj-radius-[\w-]+)\)/g)].map(([, name = '']) => name);
    expect(used.filter((name) => !declared.has(name))).toEqual([]);
  });

  it('never styles inline', () => {
    expect(offenders(components, /\bstyle=\{/)).toEqual([]);
  });

  it('keeps class names out of pages: they come from the UI kit and ui/classes.ts', () => {
    expect(offenders(pages, /className=["'`]/)).toEqual([]);
  });

  it('builds className in the UI kit only from classes.ts', () => {
    const kit = components.filter((path) => rel(path).startsWith('ui/'));
    const literals = kit.flatMap((path) => {
      const source = code(read(path));
      const quoted = [...source.matchAll(/className=(["'])[^"']*\1/g)].map(([text]) => text);
      // Every template literal inside a className={…}, with its ${…} parts taken out.
      const templates = [...source.matchAll(/className=\{/g)].flatMap(({ index }) => {
        const start = index + 'className={'.length;
        let depth = 1;
        let end = start;
        for (; end < source.length && depth > 0; end++) {
          if (source[end] === '{') depth++;
          else if (source[end] === '}') depth--;
        }
        return [...source.slice(start, end - 1).matchAll(/`([^`]*)`/g)].map(([, text = '']) => text);
      });
      const written = templates.filter((text) => {
        let rest = text;
        while (/\$\{[^{}]*\}/.test(rest)) rest = rest.replace(/\$\{[^{}]*\}/g, '');
        return rest.trim() !== '';
      });
      return [...quoted, ...written].map((text) => `${rel(path)}: ${text}`);
    });
    expect(literals).toEqual([]);
  });

  it('renders every table through DataTable', () => {
    expect(offenders(pages, /<(table|thead|tbody|tr|td|th)[\s>]/)).toEqual([]);
  });

  it('builds overlays on Base UI, in ui/overlays/ only, one file per widget', () => {
    const manifest = read(join(appDir, '..', 'package.json'));
    expect(manifest).toMatch(/"@base-ui\/react": "\d/);
    expect(manifest).not.toMatch(/radix/i);
    expect(offenders(sources, /from ['"](radix-ui|@radix-ui\/)/)).toEqual([]);
    const baseUi = sources.filter((path) => /from ['"]@base-ui\/react/.test(code(read(path)))).map(rel);
    expect(baseUi.length).toBeGreaterThan(0);
    expect(baseUi.filter((path) => !path.startsWith('ui/overlays/'))).toEqual([]);
    // A file that named two would load both on every page that shows one.
    const widgets = baseUi.map((path) => [...read(join(appDir, path)).matchAll(/from ['"]@base-ui\/react/g)].length);
    expect(new Set(widgets)).toEqual(new Set([1]));
  });

  it('opens native popovers in ui/overlays/ only: menus and dialogs, and the tooltip', () => {
    const popovers = sources.filter((path) => /\bpopover=|popoverTarget|popovertarget/.test(code(read(path)))).map(rel);
    expect(popovers).toEqual(['ui/overlays/popover.tsx', 'ui/overlays/tooltip.tsx']);
  });

  it('writes no English into code: what a reader sees is a message in messages/en.json', () => {
    const attribute =
      /\b(?:label|title|placeholder|aria-label|hint|caption|confirmLabel|submitLabel|meta|alt)=["'`][^"'`]*[A-Za-z]{2}/;
    const property = /\b(?:header|label|title|message|error):\s*['"`](?!\$\{)[^'"`]*[A-Za-z]{2}/;
    const textBetweenTags = />[^<>{}()=;]*[A-Za-z]{2,}[^<>{}()=;]*<\//;
    const textOnItsOwnLine = /^\s*[A-Z][a-z]*( [a-z]+)+[.!?]?\s*$/;
    // Class names, errors in the API's own English shape, and the language names as each calls itself.
    const exempt = new Set(['ui/classes.ts', 'lib/body-limit.server.ts', 'lib/locale.ts']);
    // Sample usernames and ids read the same in every language.
    const examplePlaceholders = 'ann, bob, 11003027';
    const found = sources
      .filter((path) => !exempt.has(rel(path)))
      .flatMap((path) => {
        const patterns = path.endsWith('.tsx') ? [attribute, property, textBetweenTags, textOnItsOwnLine] : [property];
        // Code samples (`<code>testlib.h</code>`) are not English.
        const lines = code(read(path))
          .replace(/<code>[^<]*<\/code>/g, '<code />')
          .split('\n');
        return lines.flatMap((line, index) => {
          const checked = line.replace(/placeholder=["'`]([^"'`]*)["'`]/g, (match, value: string) =>
            value === examplePlaceholders ? '' : match,
          );
          return patterns.some((pattern) => pattern.test(checked)) ? [`${rel(path)}:${index + 1}: ${line.trim()}`] : [];
        });
      });
    expect(found).toEqual([]);
  });

  it('uses the overlay wrappers instead of browser dialogs', () => {
    expect(offenders(pages, /\b(confirm|alert)\(/)).toEqual([]);
    expect(offenders(pages, /from ['"]@tanstack\/react-table['"]/)).toEqual([]);
  });
});
