import { useEffect, useRef } from 'react';
import { m } from '~/paraglide/messages';
import * as code from '~/ui/code.css';
import { type CopyButton, createCopyButton } from '~/ui/copy-button';
import { prose, sample, sampleCopy } from '~/ui/prose.css';

/**
 * Gives each sample's caption, and each code box, a Copy button. Called
 * once the page has hydrated, so a page without script shows no button
 * that does nothing. Returns what puts the HTML back as it was.
 */
function addCopyButtons(root: HTMLElement): () => void {
  const added: CopyButton[] = [];
  const labelled: HTMLElement[] = [];
  const frames: [frame: HTMLElement, box: HTMLElement][] = [];
  const copyButton = (className: string, label: string, source: HTMLElement) => {
    const copy = createCopyButton({ className, label, source: () => source });
    added.push(copy);
    return [copy.button, copy.status] as const;
  };

  for (const figure of root.querySelectorAll<HTMLElement>(`figure.${sample}`)) {
    const caption = figure.querySelector('figcaption');
    const pre = figure.querySelector('pre');
    if (!caption || !pre) continue;
    // The caption now holds the button too; the figure keeps the caption's own text as its name.
    figure.setAttribute('aria-label', caption.textContent ?? '');
    labelled.push(figure);
    const label = figure.dataset.kind === 'output' ? m.ui_copy_output() : m.ui_copy_input();
    caption.append(...copyButton(sampleCopy, label, pre));
  }
  // The button sits in a frame around the box, which scrolls sideways under it.
  for (const box of root.querySelectorAll<HTMLElement>(`.${code.box}`)) {
    const frame = document.createElement('div');
    frame.className = code.frame;
    box.replaceWith(frame);
    frame.append(box, ...copyButton(code.copy, m.ui_copy_code(), box.querySelector('pre') ?? box));
    frames.push([frame, box]);
  }

  return () => {
    for (const copy of added) {
      copy.dispose();
      copy.button.remove();
      copy.status.remove();
    }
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
