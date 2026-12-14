import { useEffect, useRef } from 'react';
import { m } from '~/paraglide/messages';
import { code, prose, sample } from '~/ui/classes';

/** How long a Copy button says "Copied". */
const COPIED_MS = 2000;

/**
 * Copies the text of `source`. The Clipboard API needs a secure origin, and
 * a lab server is often plain HTTP: there the text is selected and copied
 * the old way, and stays selected if even that fails, for Ctrl+C.
 */
async function copyText(source: HTMLElement): Promise<boolean> {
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

/**
 * Gives each sample's caption, and each code box, a Copy button. Called
 * once the page has hydrated, so a page without script shows no button
 * that does nothing. Returns what puts the HTML back as it was.
 */
function addCopyButtons(root: HTMLElement): () => void {
  const buttons: HTMLButtonElement[] = [];
  const frames: [frame: HTMLElement, box: HTMLElement][] = [];
  const copyButton = (className: string, source: HTMLElement) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = m.ui_copy();
    let reset: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      if (!(await copyText(source))) return;
      button.textContent = m.ui_copied();
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.textContent = m.ui_copy();
      }, COPIED_MS);
    });
    buttons.push(button);
    return button;
  };

  for (const figure of root.querySelectorAll<HTMLElement>(`figure.${sample.box}`)) {
    const caption = figure.querySelector('figcaption');
    const pre = figure.querySelector('pre');
    if (caption && pre) caption.append(copyButton(sample.copy, pre));
  }
  // The button sits in a frame around the box, which scrolls sideways under it.
  for (const box of root.querySelectorAll<HTMLElement>(`.${code.code}`)) {
    const frame = document.createElement('div');
    frame.className = code.frame;
    box.replaceWith(frame);
    frame.append(box, copyButton(code.copy, box.querySelector('pre') ?? box));
    frames.push([frame, box]);
  }

  return () => {
    for (const button of buttons) button.remove();
    for (const [frame, box] of frames) frame.replaceWith(box);
  };
}

/**
 * Shows Markdown that a loader has already rendered with `renderMarkdown`
 * (`~/lib/markdown.server`). The HTML is sanitized there, which is what
 * makes injecting it here safe; never pass other HTML to this component.
 */
export function Markdown({ html }: { html: string }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || !html) return;
    return addCopyButtons(root.current);
  }, [html]);
  return <div ref={root} className={prose} dangerouslySetInnerHTML={{ __html: html }} />;
}
