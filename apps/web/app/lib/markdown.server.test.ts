import { describe, expect, it } from 'vitest';
import * as code from '~/ui/code.css';
import { sample, samples } from '~/ui/prose.css';
import { renderMarkdown } from './markdown.server';

const sampleLabels = { input: 'Input', output: 'Output' };
const render = (source: string, options: { assetBase?: string } = {}) =>
  renderMarkdown(source, { ...options, sampleLabels });

describe('renderMarkdown', () => {
  it('renders inline math as MathML', async () => {
    const html = await render('Given $a^2 + b$ here.');
    expect(html).toMatch(/<p>Given <math[^>]*>.*<msup>.*<\/math> here\.<\/p>/s);
    expect(html).not.toContain('display="block"');
    expect(html).not.toContain('katex');
    expect(html).not.toContain('$');
  });

  it('renders display math as a block inside a scroll container', async () => {
    const html = await render('$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$');
    expect(html).toMatch(/<div class="math-display"><math[^>]*display="block"/);
    expect(html).toContain('<mfrac>');
    expect(html).not.toContain('<pre>');
  });

  it('treats a one-line $$…$$ paragraph as display math, but not $$…$$ inside a sentence', async () => {
    const alone = await render('Before.\n\n$$ x^2 + y^2 = z^2 $$\n\nAfter.');
    expect(alone).toMatch(/<p>Before\.<\/p>\s*<div class="math-display"><math[^>]*display="block"/);
    const inSentence = await render('We know $$x^2$$ is positive.');
    expect(inSentence).not.toContain('math-display');
    expect(inSentence).toMatch(/<p>We know <math/);
    expect(await render('$x^2$')).not.toContain('math-display');
  });

  it('leaves dollars in code alone and keeps GitHub tables', async () => {
    const html = await render('`$x$` costs\n\n```\n$$y$$\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<code>$x$</code>');
    expect(html).toMatch(/<pre class="shiki[^>]*>.*\$\$y\$\$/s);
    expect(html).toContain('<table>');
    expect(html).not.toContain('<math');
  });

  it('highlights fenced code with Shiki using theme variables, not fixed colours', async () => {
    const html = await render('```cpp\nint main() { return 0; } // done\n```');
    expect(html).toContain('class="shiki');
    expect(html).toContain('var(--shiki-token-keyword)');
    expect(html).toContain('var(--shiki-token-comment)');
    expect(html).not.toMatch(/color:\s*#[0-9a-f]{3,8}/i);
    // Unknown languages fall back to plain text instead of failing.
    expect(await render('```brainfuck\n+++\n```')).toContain('+++');
  });

  it('reports malformed TeX inline instead of failing the page', async () => {
    const html = await render('Broken $\\frac{1$ math and $x$ after.');
    expect(html).toContain('temml-error');
    expect(html).toMatch(/<math[^>]*>.*<mi>x<\/mi>/s);
  });

  it('drops raw HTML, scripts and script URLs', async () => {
    const html = await render(
      '<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>\n\n[click](javascript:alert(3)) ![p](javascript:alert(4))',
    );
    expect(html).not.toMatch(/<script|onerror|javascript:/i);
    expect(html).toContain('click');
  });

  it('does not let TeX smuggle in links or markup', async () => {
    const html = await render('$\\href{javascript:alert(1)}{x}$ and $\\text{<img src=x onerror=alert(1)>}$');
    expect(html).not.toMatch(/href=|<img|javascript:[^<]*"/i);
  });

  it('resolves relative images and links against the asset base', async () => {
    const html = await render(
      '![fig](figure.png) [data](./data.zip) [site](https://example.com) [top](#top) [abs](/x)',
      {
        assetBase: '/problems/7/attachments',
      },
    );
    expect(html).toContain('src="/problems/7/attachments/figure.png"');
    expect(html).toContain('href="/problems/7/attachments/data.zip"');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('href="#top"');
    expect(html).toContain('href="/x"');
  });

  it('returns an empty string for an empty source', async () => {
    expect(await render('  \n')).toBe('');
  });
});

describe('renderMarkdown samples', () => {
  const box = (kind: 'input' | 'output', caption: string, text: string) =>
    `<figure class="${sample}" data-kind="${kind}"><figcaption>${caption}</figcaption><pre>${text}</pre></figure>`;

  it('an input block followed by an output block becomes one labelled pair', async () => {
    const html = await render('```input\n1 2\n3 4\n```\n\n```output\n3\n7\n```');
    expect(html).toBe(
      `<div class="${samples}">${box('input', 'Input', '1 2\n3 4')}${box('output', 'Output', '3\n7')}</div>`,
    );
  });

  it('an input block alone becomes one labelled box', async () => {
    const html = await render('```input\n1 2\n```\n\nPrint their sum.');
    expect(html).toBe(`${box('input', 'Input', '1 2')}\n<p>Print their sum.</p>`);
  });

  it('an output block first stays alone', async () => {
    const html = await render('```output\n3\n```\n\n```input\n1 2\n```\n\n```output\n3\n```');
    expect(html).toBe(
      `${box('output', 'Output', '3')}\n<div class="${samples}">${box('input', 'Input', '1 2')}${box('output', 'Output', '3')}</div>`,
    );
  });

  it('pairs an output block only when nothing stands between it and its input', async () => {
    const html = await render('```input\n1 2\n```\n\nThen:\n\n```output\n3\n```');
    expect(html).not.toContain(samples);
    expect(html.match(/<figure /g)).toHaveLength(2);
  });

  it('captions the boxes with the labels it is given', async () => {
    const html = await renderMarkdown('```input\n1\n```', { sampleLabels: { input: '輸入', output: '輸出' } });
    expect(html).toBe(box('input', '輸入', '1'));
  });

  it('untagged code blocks render as before', async () => {
    for (const source of ['```\nplain\n```', '```cpp\nint x;\n```', '```inputs\n1 2\n```']) {
      const html = await render(source);
      expect(html.startsWith(`<div class="${code.box}"><pre class="shiki`)).toBe(true);
      expect(html).not.toContain('<figure');
    }
  });

  it('sanitizing keeps the sample classes and still drops scripts', async () => {
    const html = await render(
      `<script>alert(1)</script>\n\n\`\`\`input\n<script>alert(2)</script>\n\`\`\`\n\n<figure class="${sample}" onclick="alert(3)">raw</figure>`,
    );
    expect(html).toBe(box('input', 'Input', '&#x3C;script>alert(2)&#x3C;/script>'));
    expect(html).not.toMatch(/<script|onclick/i);
  });
});
