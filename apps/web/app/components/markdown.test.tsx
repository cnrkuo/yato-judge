// @vitest-environment jsdom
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
    const places = screen.getAllByRole('button', { name: 'Copy' }).map((button) => button.parentElement?.tagName);
    expect(places).toEqual(['FIGCAPTION', 'FIGCAPTION', 'DIV']);
  });

  it('copies the text of its own box, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<Markdown html={statement} />);
    const [, output, code] = screen.getAllByRole('button', { name: 'Copy' });
    fireEvent.click(output as HTMLElement);
    fireEvent.click(code as HTMLElement);
    await waitFor(() => expect(writeText.mock.calls).toEqual([['3'], ['int x;']]));
    expect(output?.textContent).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it('starts over when the HTML changes', () => {
    const { rerender } = render(<Markdown html={statement} />);
    rerender(<Markdown html='<div class="oj-code"><pre><code>x</code></pre></div>' />);
    expect(screen.getAllByRole('button', { name: 'Copy' })).toHaveLength(1);
  });
});
