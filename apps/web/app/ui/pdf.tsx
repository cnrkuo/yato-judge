import { lazy, Suspense, useEffect, useState } from 'react';
import { m } from '~/paraglide/messages';
import { pdf as css } from './classes';

const PdfPages = lazy(() => import('./pdf-viewer.client'));

/**
 * A problem statement that is a PDF: every page drawn in the page itself,
 * without an iframe, so the site's framing headers stay as they are.
 *
 * Until the renderer loads, and if it fails, the card keeps a link to the
 * file, so the statement is never blank.
 */
export function PdfViewer(props: { src: string; title: string }) {
  // A new file starts with a clean slate: an earlier file's failure must not hide it.
  return <PdfCard key={props.src} {...props} />;
}

function PdfCard({ src, title }: { src: string; title: string }) {
  const [mounted, setMounted] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <figure className={css.viewer} aria-label={title}>
      {mounted && !failed && (
        <Suspense fallback={null}>
          <PdfPages src={src} onError={() => setFailed(true)} />
        </Suspense>
      )}
      {failed && <p>{m.ui_pdf_failed()}</p>}
      <figcaption>
        <a href={src} target="_blank" rel="noreferrer">
          {m.ui_pdf_open()}
        </a>
      </figcaption>
    </figure>
  );
}
