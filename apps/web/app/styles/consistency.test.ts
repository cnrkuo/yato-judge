import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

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

describe('interface consistency', () => {
  it('has files to check', () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  it('styles with Bootstrap plus exactly one stylesheet of our own', () => {
    expect(files(appDir, (name) => name.endsWith('.css') || name.endsWith('.css.ts')).map(rel)).toEqual([
      'styles/app.css',
    ]);
    const manifest = JSON.parse(read(join(appDir, '..', 'package.json'))) as { dependencies: Record<string, string> };
    expect(manifest.dependencies.bootstrap).toMatch(/^\^5\./);
    expect(JSON.stringify(manifest)).not.toMatch(/tailwind|vanilla-extract|react-bootstrap|"@popperjs/);
  });

  it('prefixes every class of its own with oj- so it cannot collide with Bootstrap', () => {
    const css = read(join(appDir, 'styles/app.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    const own = [...css.matchAll(/(?:^|[\s,>+~(])\.([a-zA-Z][\w-]*)/gm)].map(([, name = '']) => name);
    // Bootstrap/Base UI/Shiki/Temml hooks that app.css is allowed to refine.
    const allowed = new Set(['dropdown-item', 'nav-link', 'line', 'math-display', 'temml-error']);
    expect(own.filter((name) => !name.startsWith('oj-') && !allowed.has(name))).toEqual([]);
  });

  it('is dark mode only', () => {
    expect(read(join(appDir, 'root.tsx'))).toMatch(/<html[^>]*data-bs-theme="dark"/);
    const everything = [...sources.map(read), read(join(appDir, 'styles/app.css'))].map(code).join('\n');
    // No colour-mode switching and no light palette anywhere.
    expect(everything).not.toMatch(/prefers-color-scheme|data-bs-theme=['"]?light|setAttribute\(['"]data-bs-theme/);
  });

  it('self-hosts JetBrains Mono and loads no font from a CDN', () => {
    const root = read(join(appDir, 'root.tsx'));
    expect(root).toMatch(/@fontsource\/jetbrains-mono\//);
    expect(read(join(appDir, 'styles/app.css'))).toMatch(/--bs-font-monospace:\s*['"]JetBrains Mono['"]/);
    expect(offenders(sources, /fonts\.(googleapis|gstatic)\.com|use\.typekit|fonts\.bunny/)).toEqual([]);
  });

  it('falls back to the system fonts for Traditional Chinese', () => {
    const stack = /--bs-font-sans-serif:\s*([^;]+);/.exec(read(join(appDir, 'styles/app.css')))?.[1] ?? '';
    for (const font of ['"Noto Sans TC"', '"PingFang TC"', '"Microsoft JhengHei"']) expect(stack).toContain(font);
  });

  it('keeps corners nearly square (at most 3 px)', () => {
    const radii = [...read(join(appDir, 'styles/app.css')).matchAll(/--bs-border-radius(?:-\w+)?:\s*([\d.]+)rem/g)].map(
      (m) => Number(m[1]),
    );
    expect(radii.length).toBeGreaterThanOrEqual(5);
    expect(radii.every((rem) => rem <= 0.1875)).toBe(true);
    expect(offenders(sources, /rounded-(pill|circle|[3-5])\b/)).toEqual([]);
  });

  it('does not load Bootstrap JavaScript (Base UI provides the behaviour)', () => {
    expect(offenders(sources, /from ['"]bootstrap(?!\/dist\/css)|import ['"]bootstrap(?!\/dist\/css)/)).toEqual([]);
  });

  it('never styles inline', () => {
    expect(offenders(components, /\bstyle=\{/)).toEqual([]);
  });

  it('keeps class names out of pages: they come from the UI kit and ui/classes.ts', () => {
    expect(offenders(pages, /className=["'`]/)).toEqual([]);
  });

  it('renders every table through DataTable', () => {
    expect(offenders(pages, /<(table|thead|tbody|tr|td|th)[\s>]/)).toEqual([]);
  });

  it('builds overlays on Base UI, in ui/overlays.tsx only', () => {
    const manifest = read(join(appDir, '..', 'package.json'));
    expect(manifest).toMatch(/"@base-ui\/react": "\d/);
    expect(manifest).not.toMatch(/radix/i);
    expect(offenders(sources, /from ['"](radix-ui|@radix-ui\/)/)).toEqual([]);
    const baseUi = sources.filter((path) => /from ['"]@base-ui\/react/.test(code(read(path)))).map(rel);
    expect(baseUi).toEqual(['ui/overlays.tsx']);
  });

  it('writes no English into the UI kit, the components or the shared libraries', () => {
    const guarded = sources.filter((path) => {
      const name = rel(path);
      return name.startsWith('ui/') || name.startsWith('components/') || name.startsWith('lib/');
    });
    const attribute =
      /\b(?:label|title|placeholder|aria-label|hint|caption|confirmLabel|submitLabel|meta|alt)=["'`][^"'`]*[A-Za-z]{2}/;
    const property = /\b(?:header|label|title|message|error):\s*['"`](?!\$\{)[^'"`]*[A-Za-z]{2}/;
    const textBetweenTags = />[^<>{}()=;]*[A-Za-z]{2,}[^<>{}()=;]*<\//;
    const textOnItsOwnLine = /^\s*[A-Z][a-z]*( [a-z]+)+[.!?]?\s*$/;
    // Class names, errors in the API's own English shape, and the language names as each calls itself.
    const exempt = new Set(['ui/classes.ts', 'lib/body-limit.server.ts', 'lib/locale.ts']);
    const found = guarded
      .filter((path) => !exempt.has(rel(path)))
      .flatMap((path) => {
        const patterns = path.endsWith('.tsx') ? [attribute, property, textBetweenTags, textOnItsOwnLine] : [property];
        // Code samples (`<code>testlib.h</code>`) are not English.
        const lines = code(read(path))
          .replace(/<code>[^<]*<\/code>/g, '<code />')
          .split('\n');
        return lines.flatMap((line, index) =>
          patterns.some((pattern) => pattern.test(line)) ? [`${rel(path)}:${index + 1}: ${line.trim()}`] : [],
        );
      });
    expect(found).toEqual([]);
  });

  it('uses the overlay wrappers instead of browser dialogs', () => {
    expect(offenders(pages, /\b(confirm|alert)\(/)).toEqual([]);
    expect(offenders(pages, /from ['"]@tanstack\/react-table['"]/)).toEqual([]);
  });
});
