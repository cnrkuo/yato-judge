import type { ThemePreference } from '@yato/contract';

/** Bootstrap's two palettes, which `data-bs-theme` selects. */
export type Palette = 'light' | 'dark';

/**
 * The palette to render for a stored preference. Automatic renders dark on the
 * server, and the inline script below corrects it before the body is drawn.
 */
export function initialPalette(preference: ThemePreference): Palette {
  return preference === 'auto' ? 'dark' : preference;
}

/**
 * The script that makes Automatic follow the system: it sets the palette from
 * `prefers-color-scheme` as soon as it runs, in `<head>` before first paint,
 * and listens for the system's setting changing while the page is open. The
 * only other writer of `data-bs-theme` is the attribute root.tsx renders.
 */
export const AUTO_THEME_SCRIPT = `(function () {
  var dark = window.matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    document.documentElement.setAttribute('data-bs-theme', dark.matches ? 'dark' : 'light');
  }
  apply();
  dark.addEventListener('change', apply);
})();`;

/** The palette the document is rendering, from the attribute the server or the script set. */
export function currentPalette(): Palette {
  return document.documentElement.getAttribute('data-bs-theme') === 'light' ? 'light' : 'dark';
}

/**
 * Calls `callback` with the new palette whenever `data-bs-theme` changes, and
 * returns the function that stops watching. For code that cannot use CSS
 * variables for its colours, such as the Monaco editor.
 */
export function watchPalette(callback: (palette: Palette) => void): () => void {
  const observer = new MutationObserver(() => callback(currentPalette()));
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] });
  return () => observer.disconnect();
}
