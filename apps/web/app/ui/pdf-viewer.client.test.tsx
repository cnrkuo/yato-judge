// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useRef } from 'react';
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
  Page: ({
    pageNumber,
    width,
    devicePixelRatio,
    onLoadSuccess,
  }: {
    pageNumber: number;
    width?: number;
    devicePixelRatio: number;
    onLoadSuccess?: (page: { width: number; height: number }) => void;
  }) => {
    const callback = useRef(onLoadSuccess);
    callback.current = onLoadSuccess;
    useEffect(() => {
      if (width) callback.current?.({ width, height: width * Math.SQRT2 });
    }, [width]);
    return <canvas data-testid="page" data-page={pageNumber} data-width={width ?? ''} data-ratio={devicePixelRatio} />;
  },
}));

const resizeObservers: ResizeObserverCallback[] = [];
class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    resizeObservers.push(callback);
  }
  observe() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', FakeResizeObserver);

type FakeIntersection = { callback: IntersectionObserverCallback; targets: Set<Element> };
const intersectionObservers: FakeIntersection[] = [];
let inView = (pageNumber: number) => pageNumber <= 3;

class FakeIntersectionObserver {
  private entry: FakeIntersection;

  constructor(callback: IntersectionObserverCallback) {
    this.entry = { callback, targets: new Set() };
    intersectionObservers.push(this.entry);
  }

  observe(target: Element) {
    this.entry.targets.add(target);
    const pageNumber = Number(target.getAttribute('data-pdf-page'));
    this.entry.callback(
      [{ target, isIntersecting: inView(pageNumber) } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }

  unobserve(target: Element) {
    this.entry.targets.delete(target);
  }

  disconnect() {
    this.entry.targets.clear();
  }

  takeRecords() {
    return [];
  }
}
vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);

/** Reports pages entering or leaving the area where the viewer mounts them. */
function intersect(pages: number[], intersecting = true) {
  act(() => {
    for (const observer of intersectionObservers) {
      const entries = [...observer.targets]
        .filter((target) => pages.includes(Number(target.getAttribute('data-pdf-page'))))
        .map((target) => ({ target, isIntersecting: intersecting }) as IntersectionObserverEntry);
      if (entries.length > 0) observer.callback(entries, {} as IntersectionObserver);
    }
  });
}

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
  resizeObservers.length = 0;
  intersectionObservers.length = 0;
  inView = (pageNumber) => pageNumber <= 3;
});

afterEach(cleanup);

describe('PdfPages', () => {
  /** Reports the width of the column the pages are drawn in. */
  function measure(width = 640) {
    act(() => {
      resizeObservers.at(-1)?.([{ contentRect: { width } }] as ResizeObserverEntry[], {} as ResizeObserver);
    });
  }

  const shownPages = () => screen.getAllByTestId('page').map((page) => page.getAttribute('data-page'));

  it('draws every page at the width of the container', async () => {
    render(<PdfPages src="/problems/1/attachments/s.pdf" onError={vi.fn()} />);
    measure();
    expect(await screen.findAllByTestId('page')).toHaveLength(2);
    expect(screen.getAllByTestId('page').map((page) => page.getAttribute('data-width'))).toEqual(['640', '640']);
  });

  it('mounts no page before the width of the column is known', async () => {
    // Placeholders have no height until then, so every one of them would count as on screen.
    inView = () => true;
    render(<PdfPages src="/problems/1/attachments/long.pdf" onError={vi.fn()} />);
    await waitFor(() => expect(document.querySelectorAll('[data-pdf-page]')).toHaveLength(40));
    expect(screen.queryAllByTestId('page')).toHaveLength(0);
  });

  /** Renders a PDF in a 640 px column; returns the resolution its first mounted page is drawn at. */
  async function renderPages(src: string) {
    render(<PdfPages src={src} onError={vi.fn()} />);
    measure();
    await screen.findAllByTestId('page');
    return () => Number(screen.getAllByTestId('page')[0]?.getAttribute('data-ratio'));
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

  it('mounts only the pages near the screen of a long PDF', async () => {
    await renderPages('/problems/1/attachments/long.pdf');
    expect(shownPages()).toEqual(['1', '2', '3']);
    expect(document.querySelectorAll('[data-pdf-page]')).toHaveLength(40);
    // The other pages keep their place with a spacer of a page's shape.
    const spacers = document.querySelectorAll('[data-pdf-page] svg');
    expect(spacers).toHaveLength(37);
    expect(spacers[0]?.getAttribute('viewBox')).toBe(`0 0 1000 ${Math.round(1000 * Math.SQRT2)}`);
  });

  it('mounts a page that scrolls into view and unmounts one that scrolls away', async () => {
    await renderPages('/problems/1/attachments/long.pdf');

    intersect([20]);
    await waitFor(() => expect(shownPages()).toContain('20'));

    intersect([1], false);
    await waitFor(() => expect(shownPages()).not.toContain('1'));
  });

  it('never draws more canvas pixels than the memory budget allows for many pages', async () => {
    const ratio = await renderPages('/problems/1/attachments/long.pdf');
    intersect(Array.from({ length: 40 }, (_, index) => index + 1));
    zoomTo({ browser: 4, pinch: 2 });
    await waitFor(() => expect(screen.getAllByTestId('page')).toHaveLength(40));

    await waitFor(() => {
      const pixels = 40 * 640 * 640 * Math.SQRT2 * ratio() ** 2;
      expect(ratio()).toBeGreaterThan(1);
      expect(pixels).toBeLessThanOrEqual(2 ** 26 * (1 + 1e-9));
    });
  });

  it('reports a PDF it cannot read', async () => {
    const onError = vi.fn();
    render(<PdfPages src="/problems/1/attachments/broken.pdf" onError={onError} />);
    expect(onError).toHaveBeenCalled();
  });
});
