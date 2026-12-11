import { useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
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

/** Every page of the PDF, scaled to the container's width. */
export default function PdfPages({ src, onError }: { src: string; onError: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [numPages, setNumPages] = useState(0);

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
          <Page key={pageNumber} pageNumber={pageNumber} width={width || undefined} className={css.page} />
        ))}
      </Document>
    </div>
  );
}
