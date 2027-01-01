import { style } from '@vanilla-extract/css';
import { color, space, text } from '../../styles/tokens';
import { raised } from './raised.css';

const width = 'min(30rem, calc(100vw - 2rem))';

// ---- Base UI's dialog (Confirm), over a backdrop of its own

export const overlay = style({ position: 'fixed', inset: 0, zIndex: 1050, backgroundColor: color.backdrop });
export const dialog = style([
  raised,
  { position: 'fixed', top: '50%', left: '50%', zIndex: 1055, width, transform: 'translate(-50%, -50%)' },
]);

/**
 * A native dialog (Dialog): popover="auto" in the top layer, centred by
 * inset 0 and auto margins. Both are set here because the reset zeroes margins.
 */
export const panel = style([
  raised,
  {
    inset: 0,
    width,
    maxHeight: 'calc(100vh - 2rem)',
    margin: 'auto',
    padding: 0,
    overflow: 'auto',
    color: color.body,
    '::backdrop': { backgroundColor: color.backdrop },
  },
]);

export const body = style({ padding: space.md });
export const head = style({
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: space.md,
  marginBottom: space.sm,
});
export const title = style({ margin: 0, color: color.strong, fontSize: text.lg, fontWeight: 500 });
export const actions = style({ display: 'flex', justifyContent: 'flex-end', gap: space.sm, marginTop: space.lg });
