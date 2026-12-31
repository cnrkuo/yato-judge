import { Tooltip } from '@base-ui/react/tooltip';
import { type ReactElement, type ReactNode, useId, useState } from 'react';
import { overlay as css } from '../classes';

/** Shares the hover delay between tooltips: once one is open, the next opens at once. */
export function TooltipProvider({ delay, children }: { delay: number; children: ReactNode }) {
  return (
    <Tooltip.Provider delay={delay} timeout={300}>
      {children}
    </Tooltip.Provider>
  );
}

/**
 * Explains a terse label (verdict codes, icons) on hover or focus.
 * `children` is the one element it explains. Screen readers hear the
 * explanation as that element's description while it shows.
 */
export function Tip({ label, children }: { label: ReactNode; children: ReactElement }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger render={children} aria-describedby={open ? id : undefined} />
      <Tooltip.Portal>
        <Tooltip.Positioner className={css.tooltipLayer} sideOffset={6}>
          <Tooltip.Popup id={id} role="tooltip" className={css.tooltip}>
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
