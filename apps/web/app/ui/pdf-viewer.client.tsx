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

/** The most pixels all pages may take together in a pinch zoom: 256 MB of canvas. */
const MAX_PIXELS = 2 ** 26;

/**
 * Canvas pixels per CSS pixel at the current zoom, for pages of this width. A
 * pinch zoom of a long PDF may stay a little soft, to bound the memory.
 */
function resolution(width: number, numPages: number) {
  const pinch = window.visualViewport?.scale ?? 1;
  // Pages are about as tall as A4.
  const pixels = numPages * width * width * Math.SQRT2;
  const most = pixels ? Math.sqrt(MAX_PIXELS / pixels) : 1;
  return Math.max(devicePixelRatio, Math.min(devicePixelRatio * pinch, most));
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
          <Page
            key={pageNumber}
            pageNumber={pageNumber}
            width={width || undefined}
            devicePixelRatio={resolution(width, numPages)}
            className={css.page}
          />
        ))}
      </Document>
    </div>
  );
}
