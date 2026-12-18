import { m } from '~/paraglide/messages';
import { css as kit } from './classes';
import { COPIED_MS, copyText } from './clipboard';

export interface CopyButton {
  button: HTMLButtonElement;
  status: HTMLSpanElement;
  dispose: () => void;
}

/**
 * Builds a button that copies the text of the element `source` returns, and
 * a polite status beside it. The accessible name follows the visible text.
 * `dispose` clears a pending reset timer and ignores a copy that finishes
 * after the page part is gone.
 */
export function createCopyButton({
  className,
  label,
  source,
}: {
  className: string;
  /** The accessible name while the button reads "Copy", e.g. "Copy code". */
  label: string;
  source: () => HTMLElement | null;
}): CopyButton {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = m.ui_copy();
  button.setAttribute('aria-label', label);
  const status = document.createElement('span');
  status.className = kit.srOnly;
  status.setAttribute('role', 'status');
  let reset: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const showCopied = (copied: boolean) => {
    button.textContent = copied ? m.ui_copied() : m.ui_copy();
    button.setAttribute('aria-label', copied ? m.ui_copied() : label);
    status.textContent = copied ? m.ui_copied() : '';
  };
  const onClick = async () => {
    const target = source();
    if (!target || !(await copyText(target)) || disposed) return;
    showCopied(true);
    clearTimeout(reset);
    reset = setTimeout(() => {
      if (!disposed) showCopied(false);
    }, COPIED_MS);
  };
  button.addEventListener('click', onClick);
  return {
    button,
    status,
    dispose: () => {
      disposed = true;
      clearTimeout(reset);
      button.removeEventListener('click', onClick);
    },
  };
}
