// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Markdown } from './markdown';

afterEach(cleanup);

/** What `renderMarkdown` makes of one sample pair and one fenced code block. */
const statement = [
  '<div class="oj-samples">',
  '<figure class="oj-sample" data-kind="input"><figcaption>Input</figcaption><pre>1 2</pre></figure>',
  '<figure class="oj-sample" data-kind="output"><figcaption>Output</figcaption><pre>3</pre></figure>',
  '</div>',
  '<div class="oj-code"><pre class="shiki"><code><span class="line">int x;</span></code></pre></div>',
].join('');

describe('Markdown', () => {
  it('sends no Copy button in the server HTML, where it would do nothing without script', () => {
    expect(renderToString(<Markdown html={statement} />)).not.toContain('<button');
  });

  it("adds a Copy button to each sample's caption and each code box once hydrated", () => {
    render(<Markdown html={statement} />);
    const places = screen.getAllByRole('button').map((button) => button.parentElement?.tagName);
    expect(places).toEqual(['FIGCAPTION', 'FIGCAPTION', 'DIV']);
  });

  it('names each button for what it copies, though all read "Copy"', () => {
    render(<Markdown html={statement} />);
    expect(
      screen.getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-label')]),
    ).toEqual([
      ['Copy', 'Copy input'],
      ['Copy', 'Copy output'],
      ['Copy', 'Copy code'],
    ]);
  });

  it("keeps the caption's own text as the name of its sample, whatever button the caption holds", () => {
    render(<Markdown html={statement} />);
    expect(screen.getAllByRole('figure').map((figure) => figure.getAttribute('aria-label'))).toEqual([
      'Input',
      'Output',
    ]);
  });

  it('announces Copied politely, and clears it again', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    render(<Markdown html={statement} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() =>
      expect(screen.getAllByRole('status').map((status) => status.textContent)).toEqual(['', '', 'Copied']),
    );
    vi.unstubAllGlobals();
  });

  it('reserves the Copy chip width at the end of a code box, so the chip never covers its longest first line', () => {
    const css = readFileSync(join(import.meta.dirname, '../styles/app.css'), 'utf8');
    const rule = /\.oj-code-frame \.oj-code pre\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(/padding-right:\s*var\(--oj-copy-width,\s*[\d.]+rem\)\s*;/.test(rule)).toBe(true);
  });

  it('copies the text of its own box, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<Markdown html={statement} />);
    const output = screen.getByRole('button', { name: 'Copy output' });
    fireEvent.click(output);
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() => expect(writeText.mock.calls).toEqual([['3'], ['int x;']]));
    expect(output?.textContent).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it('starts over when the HTML changes', () => {
    const { rerender } = render(<Markdown html={statement} />);
    rerender(<Markdown html='<div class="oj-code"><pre><code>x</code></pre></div>' />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
