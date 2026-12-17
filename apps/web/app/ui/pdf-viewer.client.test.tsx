// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PdfPages from './pdf-viewer.client';

// pdf.js cannot draw in jsdom; react-pdf is replaced by recording elements.
vi.mock('react-pdf', () => ({
  pdfjs: { GlobalWorkerOptions: {} },
  Document: ({
    file,
    children,
    onLoadSuccess,
    onLoadError,
  }: {
    file: string;
    children: React.ReactNode;
    onLoadSuccess: (pdf: { numPages: number }) => void;
    onLoadError: () => void;
  }) => {
    useEffect(() => {
      if (file.endsWith('broken.pdf')) onLoadError();
      else onLoadSuccess({ numPages: file.endsWith('long.pdf') ? 40 : 2 });
    }, [file, onLoadSuccess, onLoadError]);
    return <div>{children}</div>;
  },
  Page: ({ pageNumber, width, devicePixelRatio }: { pageNumber: number; width?: number; devicePixelRatio: number }) => (
    <canvas data-testid="page" data-page={pageNumber} data-width={width ?? ''} data-ratio={devicePixelRatio} />
  ),
}));

const observers: ResizeObserverCallback[] = [];
class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    observers.push(callback);
  }
  observe() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', FakeResizeObserver);

/** The zoom as the browser reports it: jsdom has no visual viewport. */
function zoomTo({ browser = 1, pinch = 1 }) {
  vi.stubGlobal('devicePixelRatio', browser);
  act(() => {
    Object.assign(viewport, { scale: pinch }).dispatchEvent(new Event('resize'));
  });
}

let viewport: EventTarget;
beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { scale: 1 });
  vi.stubGlobal('visualViewport', viewport);
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(cleanup);

describe('PdfPages', () => {
  it('draws every page at the width of the container', async () => {
    render(<PdfPages src="/problems/1/attachments/s.pdf" onError={vi.fn()} />);
    expect(await screen.findAllByTestId('page')).toHaveLength(2);
    act(() => {
      observers[0]?.([{ contentRect: { width: 640 } }] as ResizeObserverEntry[], {} as ResizeObserver);
    });
    expect(screen.getAllByTestId('page').map((page) => page.getAttribute('data-width'))).toEqual(['640', '640']);
  });

  /** Renders a PDF in a 640 px column; returns the resolution its pages are drawn at. */
  async function renderPages(src: string) {
    render(<PdfPages src={src} onError={vi.fn()} />);
    const pages = await screen.findAllByTestId('page');
    act(() => {
      observers.at(-1)?.([{ contentRect: { width: 640 } }] as ResizeObserverEntry[], {} as ResizeObserver);
    });
    return () => Number(pages[0]?.getAttribute('data-ratio'));
  }

  it('draws the pages again at the resolution of the browser zoom', async () => {
    const ratio = await renderPages('/problems/1/attachments/s.pdf');
    expect(ratio()).toBe(1);
    zoomTo({ browser: 1.25 });
    await waitFor(() => expect(ratio()).toBe(1.25));
  });

  it('draws the pages again at the resolution of a pinch zoom', async () => {
    const ratio = await renderPages('/problems/1/attachments/s.pdf');
    zoomTo({ browser: 2, pinch: 3 });
    await waitFor(() => expect(ratio()).toBe(6));
  });

  it('holds a long PDF to a resolution whose canvases fit in memory', async () => {
    const ratio = await renderPages('/problems/1/attachments/long.pdf');
    zoomTo({ pinch: 5 });
    await waitFor(() => expect(ratio()).toBeGreaterThan(1));
    expect(ratio()).toBeLessThan(3);
  });

  it('never draws below the resolution of the screen, however long the PDF', async () => {
    const ratio = await renderPages('/problems/1/attachments/long.pdf');
    zoomTo({ browser: 4 });
    await waitFor(() => expect(ratio()).toBe(4));
  });

  it('reports a PDF it cannot read', async () => {
    const onError = vi.fn();
    render(<PdfPages src="/problems/1/attachments/broken.pdf" onError={onError} />);
    expect(onError).toHaveBeenCalled();
  });
});
