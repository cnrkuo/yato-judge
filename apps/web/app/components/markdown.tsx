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
  const added: HTMLElement[] = [];
  const labelled: HTMLElement[] = [];
  const frames: [frame: HTMLElement, box: HTMLElement][] = [];
  /** The button, which says what it copies, and a polite status after it that announces "Copied". */
  const copyButton = (className: string, label: string, source: HTMLElement) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = m.ui_copy();
    button.setAttribute('aria-label', label);
    const status = document.createElement('span');
    status.className = 'sr-only';
    status.setAttribute('role', 'status');
    let reset: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      if (!(await copyText(source))) return;
      button.textContent = m.ui_copied();
      status.textContent = m.ui_copied();
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.textContent = m.ui_copy();
        status.textContent = '';
      }, COPIED_MS);
    });
    added.push(button, status);
    return [button, status] as const;
  };

  for (const figure of root.querySelectorAll<HTMLElement>(`figure.${sample.box}`)) {
    const caption = figure.querySelector('figcaption');
    const pre = figure.querySelector('pre');
    if (!caption || !pre) continue;
    // The caption now holds the button too; the figure keeps the caption's own text as its name.
    figure.setAttribute('aria-label', caption.textContent ?? '');
    labelled.push(figure);
    const label = figure.dataset.kind === 'output' ? m.ui_copy_output() : m.ui_copy_input();
    caption.append(...copyButton(sample.copy, label, pre));
  }
  // The button sits in a frame around the box, which scrolls sideways under it.
  for (const box of root.querySelectorAll<HTMLElement>(`.${code.code}`)) {
    const frame = document.createElement('div');
    frame.className = code.frame;
    box.replaceWith(frame);
    frame.append(box, ...copyButton(code.copy, m.ui_copy_code(), box.querySelector('pre') ?? box));
    frames.push([frame, box]);
  }

  return () => {
    for (const item of added) item.remove();
    for (const figure of labelled) figure.removeAttribute('aria-label');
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
