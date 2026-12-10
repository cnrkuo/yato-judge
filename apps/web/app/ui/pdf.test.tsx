// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PdfViewer } from './pdf';

// pdf.js cannot run in jsdom; the pages are replaced by a fake that reports
// an error for a corrupt file, as pdf.js would.
vi.mock('./pdf-viewer.client', () => ({
  default: ({ src, onError }: { src: string; onError: () => void }) => {
    useEffect(() => {
      if (src.endsWith('broken.pdf')) onError();
    }, [src, onError]);
    return <canvas data-testid="pdf-page" />;
  },
}));

afterEach(cleanup);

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
});

describe('pdfjs-dist', () => {
  it('is pinned to the version react-pdf uses', () => {
    // jsdom has no file URL for import.meta, so resolve from the app's root.
    const web = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
    const require = createRequire(join(process.cwd(), 'package.json'));
    const reactPdf = JSON.parse(readFileSync(require.resolve('react-pdf/package.json'), 'utf8'));
    expect(web.dependencies['pdfjs-dist']).toBe(reactPdf.dependencies['pdfjs-dist']);
  });
});
