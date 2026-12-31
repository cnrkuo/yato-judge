import { cloneElement, type ReactElement, useEffect, useId, useRef } from 'react';
import { useLocation } from 'react-router';
import { overlay as css } from '../classes';

/** The attribute that holds a label's explanation until someone asks for it. */
const TIP = 'data-tip';

/**
 * Explains a terse label (verdict codes, icons) on hover or focus.
 * `children` is the one element it explains. Screen readers hear the
 * explanation as that element's description while it shows.
 *
 * All a tip adds to the page is an attribute, since a scoreboard has
 * hundreds of them: the page's one `TipLayer` shows whichever is asked for.
 */
export function Tip({ label, children }: { label: string; children: ReactElement }) {
  return cloneElement(children as ReactElement<Record<string, unknown>>, { [TIP]: label });
}

/** Shows the tips of the whole page, one at a time. The root layout has one. */
export function TipLayer() {
  const ref = useRef<HTMLDivElement>(null);
  const { key } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page takes the open tip's label away, and the tip with it.
  useEffect(() => (ref.current ? followTips(ref.current) : undefined), [key]);
  return <div ref={ref} id={useId()} role="tooltip" popover="manual" className={css.tooltip} />;
}

/** The pointer rests this long on a label before its tip opens (all in milliseconds) … */
const OPEN_DELAY = 200;
/** … but not when another closed this short a time ago: reading along a row should not wait at each. */
const NEXT_WITHIN = 300;
/** The time the pointer has to cross from the label to the tip, which stays while the pointer is on it. */
const CLOSE_DELAY = 100;

/**
 * Opens `layer`, a popover, for the label the reader points at or moves the
 * focus to. One set of listeners serves every tip of the page. Returns the
 * function that takes them away and closes the tip.
 */
function followTips(layer: HTMLElement): () => void {
  let open: Element | null = null;
  let next: Element | null = null;
  let opening: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;
  let closedAt = Number.NEGATIVE_INFINITY;

  const hide = () => {
    clearTimeout(opening);
    clearTimeout(closing);
    closing = undefined;
    next = null;
    if (!open) return;
    open.removeAttribute('aria-describedby');
    open = null;
    closedAt = performance.now();
    layer.hidePopover?.();
  };

  const show = (label: Element) => {
    hide();
    open = label;
    layer.textContent = label.getAttribute(TIP);
    label.setAttribute('aria-describedby', layer.id);
    layer.showPopover?.();
    place(layer, label);
  };

  const hover = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const target = event.target as Element;
    const label = target.closest(`[${TIP}]`);
    if (open && (label === open || layer.contains(target))) {
      clearTimeout(opening);
      clearTimeout(closing);
      closing = undefined;
      next = null;
      return;
    }
    // Neither timer starts again as the pointer moves on: only the first step counts.
    if (open) closing ??= setTimeout(hide, CLOSE_DELAY);
    if (label === next) return;
    clearTimeout(opening);
    next = label;
    if (!label) return;
    const reading = open !== null || performance.now() - closedAt <= NEXT_WITHIN;
    opening = setTimeout(() => show(label), reading ? 0 : OPEN_DELAY);
  };

  const events = new AbortController();
  const { signal } = events;
  document.addEventListener('pointerover', hover, { signal });
  document.addEventListener('pointerout', (event) => event.relatedTarget === null && hide(), { signal });
  document.addEventListener('click', hide, { signal });
  document.addEventListener('keydown', (event) => event.key === 'Escape' && hide(), { signal });
  document.addEventListener(
    'focusin',
    ({ target }) => {
      const label = (target as Element).closest(`[${TIP}]`);
      // Not after a click, which focuses too.
      if (label && (target as Element).matches(':focus-visible')) show(label);
    },
    { signal },
  );
  document.addEventListener('focusout', ({ target }) => open?.contains(target as Node) && hide(), { signal });
  // Focus may scroll its label into view after the tip has opened: follow it, in any scroller.
  const follow = () => open && place(layer, open);
  document.addEventListener('scroll', follow, { signal, capture: true, passive: true });
  window.addEventListener('resize', follow, { signal });

  return () => {
    events.abort();
    hide();
  };
}

/** The space between a label and its tip, and between a tip and the edge of the window, in pixels. */
const GAP = 6;
const EDGE = 8;

/** Puts the tip above the middle of its label, or below it where there is no room above. */
function place(layer: HTMLElement, label: Element) {
  const at = label.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = layer;
  const right = document.documentElement.clientWidth - width - EDGE;
  const x = Math.max(EDGE, Math.min(at.left + (at.width - width) / 2, right));
  const above = at.top - GAP - height;
  layer.style.translate = `${Math.round(x)}px ${Math.round(above >= EDGE ? above : at.bottom + GAP)}px`;
}
