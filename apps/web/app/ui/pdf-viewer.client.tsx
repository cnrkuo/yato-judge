import { useEffect, useReducer, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { pdf as css } from './classes';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// pdf.js fetches these resources from this site; see `viteStaticCopy` in
// vite.config.ts. All four names exist in pdf.js 6.5's DocumentInitParameters.
const options = {
  cMapUrl: '/pdfjs/cmaps/',
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
  iccUrl: '/pdfjs/iccs/',
};

/** The most pixels all mounted pages may take together: 256 MB of canvas. */
const MAX_PIXELS = 2 ** 26;

/** A4's height divided by its width, for pages whose own ratio is not known yet. */
const PAGE_RATIO = Math.SQRT2;

/**
 * Canvas pixels per CSS pixel at the current zoom, for the mounted pages. The
 * memory budget is shared by those pages, so a pinch zoom on a long PDF may
 * stay a little soft; it never goes past the device's zoom.
 */
function resolution(width: number, ratios: readonly number[]) {
  const pinch = window.visualViewport?.scale ?? 1;
  const pixels = width * width * ratios.reduce((total, ratio) => total + ratio, 0);
  const most = pixels ? Math.sqrt(MAX_PIXELS / pixels) : 1;
  return Math.min(devicePixelRatio * pinch, most);
}

/**
 * Renders again once the zoom has changed. A canvas is a bitmap: it blurs when
 * zoomed, unless it is drawn again. A pinch never changes the layout, and the
 * browser's zoom may leave the width of the pages as it was.
 */
function useZoomChanges() {
  const [, render] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    // A pinch resizes the viewport on every frame: draw when it rests.
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(render, 150);
    };
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      viewport?.removeEventListener('resize', onResize);
    };
  }, []);
}

/** Every page of the PDF, scaled to the container's width. */
export default function PdfPages({ src, onError }: { src: string; onError: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [numPages, setNumPages] = useState(0);
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => new Set());
  const [ratios, setRatios] = useState<Record<number, number>>({});
  useZoomChanges();

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Mount a page only while its placeholder is within a screen of the viewport,
  // so memory stays bounded however long the PDF is. Not before the width is
  // known: placeholders have no height until then, and all of them would count
  // as on screen at once.
  const measured = width > 0;
  useEffect(() => {
    const element = host.current;
    if (!element || numPages === 0 || !measured) return;
    const placeholders = element.querySelectorAll<HTMLElement>('[data-pdf-page]');
    if (typeof IntersectionObserver === 'undefined') {
      // Very old lab browsers cannot track scroll position. Mount every page
      // and let the shared pixel budget keep their canvases within memory.
      setMounted(new Set(Array.from({ length: numPages }, (_, index) => index + 1)));
      return;
    }
    setMounted(new Set());
    const observer = new IntersectionObserver(
      (entries) => {
        setMounted((current) => {
          const next = new Set(current);
          let changed = false;
          for (const entry of entries) {
            const pageNumber = Number(entry.target.getAttribute('data-pdf-page'));
            if (entry.isIntersecting) {
              if (!next.has(pageNumber)) {
                next.add(pageNumber);
                changed = true;
              }
            } else if (next.delete(pageNumber)) {
              changed = true;
            }
          }
          return changed ? next : current;
        });
      },
      { rootMargin: '100% 0px' },
    );
    for (const placeholder of placeholders) observer.observe(placeholder);
    return () => observer.disconnect();
  }, [numPages, measured]);

  const fallbackRatio = ratios[1] ?? PAGE_RATIO;
  const mountedPages = [...mounted].filter((pageNumber) => pageNumber >= 1 && pageNumber <= numPages);
  const mountedSet = new Set(mountedPages);
  const ratio = resolution(
    width,
    mountedPages.map((pageNumber) => ratios[pageNumber] ?? fallbackRatio),
  );

  // Holds a page's place while it is not drawn, or still loading: an SVG is as
  // wide as the column and as tall as its viewBox's aspect ratio makes it.
  const spacer = (pageNumber: number) => (
    <svg
      className={css.slot}
      viewBox={`0 0 1000 ${Math.round(1000 * (ratios[pageNumber] ?? fallbackRatio))}`}
      aria-hidden="true"
    />
  );

  // Without Suspense, a corrupt file arrives through onLoadError instead of
  // throwing past the card and into the route's error boundary.
  return (
    <div ref={host}>
      <Document
        suspense={false}
        file={src}
        options={options}
        onLoadError={onError}
        onLoadSuccess={({ numPages }) => setNumPages(numPages)}>
        {Array.from({ length: numPages }, (_, index) => index + 1).map((pageNumber) => (
          <div key={pageNumber} data-pdf-page={pageNumber}>
            {mountedSet.has(pageNumber) ? (
              <Page
                pageNumber={pageNumber}
                width={width || undefined}
                devicePixelRatio={ratio}
                className={css.page}
                loading={spacer(pageNumber)}
                onLoadSuccess={({ width: pageWidth, height: pageHeight }) => {
                  const pageRatio = pageWidth ? pageHeight / pageWidth : PAGE_RATIO;
                  setRatios((current) =>
                    current[pageNumber] === pageRatio ? current : { ...current, [pageNumber]: pageRatio },
                  );
                }}
              />
            ) : (
              spacer(pageNumber)
            )}
          </div>
        ))}
      </Document>
    </div>
  );
}
