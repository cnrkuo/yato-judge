/** How long a Copy button says "Copied". */
export const COPIED_MS = 2000;

/**
 * Copies the text of `source`. The Clipboard API needs a secure origin, and
 * a lab server is often plain HTTP: there the text is selected and copied
 * the old way, and stays selected if even that fails, for Ctrl+C.
 */
export async function copyText(source: HTMLElement): Promise<boolean> {
  const text = source.textContent ?? '';
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused: fall back to the selection.
  }
  const selection = window.getSelection();
  if (!selection) return false;
  const range = document.createRange();
  range.selectNodeContents(source);
  selection.removeAllRanges();
  selection.addRange(range);
  const copied = document.execCommand('copy');
  if (copied) selection.removeAllRanges();
  return copied;
}
