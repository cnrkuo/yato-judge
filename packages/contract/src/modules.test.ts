import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sources = readdirSync(import.meta.dirname)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => ({ name, text: readFileSync(join(import.meta.dirname, name), 'utf8') }));

/** The modules a file loads when it runs, in order. Type-only imports load nothing. */
const loads = (text: string) =>
  [...text.matchAll(/^(?:import|export)(?! type\b)[^'";]*['"]([^'"]+)['"]/gm)].map(([, from = '']) => from);

describe('modules of the package', () => {
  it('configure ArkType before they load it', () => {
    const late = sources.filter(({ text }) => {
      const from = loads(text);
      return from.includes('arktype') && from[0] !== './arktype-config.js';
    });
    expect(late.map(({ name }) => name)).toEqual([]);
  });

  /*
   * A browser that imports one of these from the package gets that module
   * alone (`sideEffects` in package.json), so nothing it loads may reach
   * ArkType: the library and the schemas are slower to start than the page.
   */
  it.each(['enums.ts', 'networks.ts', 'routes.ts', 'subtasks.ts', 'tags.ts'])('%s loads no schema', (start) => {
    const reached = new Set<string>();
    const visit = (name: string) => {
      if (reached.has(name)) return;
      reached.add(name);
      const source = sources.find((file) => file.name === name);
      if (source) for (const from of loads(source.text)) visit(from.replace(/^\.\/(.*)\.js$/, '$1.ts'));
    };
    visit(start);
    expect(sources.map(({ name }) => name)).toContain(start);
    expect([...reached].filter((name) => /arktype|schemas|contract/.test(name))).toEqual([]);
  });
});
