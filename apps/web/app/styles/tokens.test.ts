import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tokens from './tokens';

const appCss = readFileSync(join(import.meta.dirname, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the names for colours, fonts and corners', () => {
  it('names every variable of the stylesheet, and no other', () => {
    const declared = new Set([...appCss.matchAll(/(--oj-[\w-]+)\s*:/g)].map(([, name]) => name));
    const named = new Set([...JSON.stringify(tokens).matchAll(/var\((--oj-[\w-]+)\)/g)].map(([, name]) => name));
    expect([...named].sort()).toEqual([...declared].sort());
  });
});
