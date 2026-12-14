import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A wide table scrolls sideways inside its card; it never squeezes a row
 * into several lines. The rules live in app.css, so they are read as text.
 */

const appCss = readFileSync(join(import.meta.dirname, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of the rule whose selector list contains `selector`. */
function rule(selector: string): string {
  for (const [, selectors = '', body = ''] of appCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors.split(',').some((part) => part.trim().replace(/\s+/g, ' ') === selector)) return body;
  }
  return '';
}

describe('table cells', () => {
  it('keep head cells on one line', () => {
    expect(rule('.oj-table th')).toMatch(/white-space\s*:\s*nowrap/);
  });

  it('keep body cells on one line', () => {
    expect(rule('.oj-table td')).toMatch(/white-space\s*:\s*nowrap/);
  });

  it('keep flex rows inside a cell on one line', () => {
    expect(rule('.oj-table td [class~="flex-wrap"]')).toMatch(/flex-wrap\s*:\s*nowrap/);
  });
});
