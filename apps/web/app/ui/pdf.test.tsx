// @vitest-environment jsdom

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PdfViewer } from './pdf';

// pdf.js cannot run in jsdom; the pages are replaced by a fake that reports
// an error for a corrupt file, and throws while drawing another, as pdf.js would.
vi.mock('./pdf-viewer.client', () => ({
  default: ({ src, onError }: { src: string; onError: () => void }) => {
    useEffect(() => {
      if (src.endsWith('broken.pdf')) onError();
      if (src.endsWith('undrawable.pdf')) throw new TypeError('getOrInsertComputed is not a function');
    }, [src, onError]);
    return <canvas data-testid="pdf-page" />;
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const source = '/problems/1/attachments/s.pdf';

describe('PdfViewer', () => {
  it('links to the PDF and renders no pages on the server', () => {
    const html = renderToString(<PdfViewer src={source} title="A" />);
    expect(html).toContain(`href="${source}"`);
    expect(html).toContain('Open the PDF');
    expect(html).not.toContain('<canvas');
  });

  it('loads the pages in the browser', async () => {
    render(<PdfViewer src={source} title="A" />);
    expect(await screen.findByTestId('pdf-page')).toBeInstanceOf(HTMLCanvasElement);
  });

  it('says so when the PDF cannot be shown, keeping the link', async () => {
    render(<PdfViewer src="/x/broken.pdf" title="A" />);
    expect(await screen.findByText('The PDF could not be shown here.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open the PDF' }).getAttribute('href')).toBe('/x/broken.pdf');
  });

  it('keeps an error thrown while drawing from reaching the page around it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <main>
        <PdfViewer src="/x/undrawable.pdf" title="A" />
        <button type="submit">Submit</button>
      </main>,
    );
    expect(await screen.findByText('The PDF could not be shown here.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open the PDF' }).getAttribute('href')).toBe('/x/undrawable.pdf');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDefined();
  });

  it('tries the next PDF afresh after one that could not be shown', async () => {
    const { rerender } = render(<PdfViewer src="/x/broken.pdf" title="A" />);
    await screen.findByText('The PDF could not be shown here.');
    rerender(<PdfViewer src={source} title="B" />);
    expect(await screen.findByTestId('pdf-page')).toBeInstanceOf(HTMLCanvasElement);
    expect(screen.queryByText('The PDF could not be shown here.')).toBeNull();
  });
});

describe('pdfjs-dist', () => {
  it('is pinned to the version react-pdf uses', () => {
    // jsdom has no file URL for import.meta, so find the app from the cwd,
    // which is the app itself in its own run and the repository in coverage.
    const appRoot = [join(process.cwd(), 'apps/web'), process.cwd()].find(
      (dir) =>
        existsSync(join(dir, 'package.json')) &&
        JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === '@yato/web',
    );
    if (!appRoot) throw new Error('cannot find apps/web from the working directory');
    const web = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8'));
    const require = createRequire(join(appRoot, 'package.json'));
    const reactPdf = JSON.parse(readFileSync(require.resolve('react-pdf/package.json'), 'utf8'));
    expect(web.dependencies['pdfjs-dist']).toBe(reactPdf.dependencies['pdfjs-dist']);
  });
});
