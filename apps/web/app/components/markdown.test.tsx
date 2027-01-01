// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderMarkdown } from '~/lib/markdown.server';
import { stubClipboard } from '~/testing/clipboard';
import { rulesOf } from '~/testing/styles';
import { box, frame } from '~/ui/code.css';
import { sample, samples } from '~/ui/prose.css';
import { Markdown } from './markdown';

afterEach(cleanup);

/** What `renderMarkdown` makes of one sample pair and one fenced code block. */
const statement = [
  `<div class="${samples}">`,
  `<figure class="${sample}" data-kind="input"><figcaption>Input</figcaption><pre>1 2</pre></figure>`,
  `<figure class="${sample}" data-kind="output"><figcaption>Output</figcaption><pre>3</pre></figure>`,
  '</div>',
  `<div class="${box}"><pre class="shiki"><code><span class="line">int x;</span></code></pre></div>`,
].join('');

describe('Markdown', () => {
  it('keeps the heading of the footnotes for screen readers only', async () => {
    const html = await renderMarkdown('Fast[^1].\n\n[^1]: Under a second.', {
      sampleLabels: { input: 'Input', output: 'Output' },
    });
    render(<Markdown html={html} />);
    const { position, width, height, overflow } = getComputedStyle(screen.getByRole('heading', { name: 'Footnotes' }));
    expect({ position, width, height, overflow }).toEqual({
      position: 'absolute',
      width: '1px',
      height: '1px',
      overflow: 'hidden',
    });
  });

  it('looks for one class name in the HTML of the server, not for several', () => {
    expect([box, sample, samples].filter((name) => name.includes(' '))).toEqual([]);
  });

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
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    render(<Markdown html={statement} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() =>
      expect(screen.getAllByRole('status').map((status) => status.textContent)).toEqual(['', '', 'Copied']),
    );
  });

  it('reserves the Copy chip width at the end of a code box, so the chip never covers its longest first line', () => {
    const rule = rulesOf(frame).find(({ selector }) => selector.endsWith(' pre'));
    expect(rule?.style.paddingRight).toMatch(/^var\(--oj-copy-width, [\d.]+rem\)$/);
  });

  it('copies the text of its own box, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    render(<Markdown html={statement} />);
    const output = screen.getByRole('button', { name: 'Copy output' });
    fireEvent.click(output);
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() => expect(writeText.mock.calls).toEqual([['3'], ['int x;']]));
    expect(output?.textContent).toBe('Copied');
  });

  it('starts over when the HTML changes', () => {
    const { rerender } = render(<Markdown html={statement} />);
    rerender(<Markdown html={`<div class="${box}"><pre><code>x</code></pre></div>`} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
