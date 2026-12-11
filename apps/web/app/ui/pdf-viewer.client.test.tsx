// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
      else onLoadSuccess({ numPages: 2 });
    }, [file, onLoadSuccess, onLoadError]);
    return <div>{children}</div>;
  },
  Page: ({ pageNumber, width }: { pageNumber: number; width?: number }) => (
    <canvas data-testid="page" data-page={pageNumber} data-width={width ?? ''} />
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

  it('reports a PDF it cannot read', async () => {
    const onError = vi.fn();
    render(<PdfPages src="/problems/1/attachments/broken.pdf" onError={onError} />);
    expect(onError).toHaveBeenCalled();
  });
});
