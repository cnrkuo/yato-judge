import { style } from '@vanilla-extract/css';
import { color, radius } from '../../styles/tokens';

/**
 * What lies above the page: menus, select lists, dialogs. Most are Base UI's,
 * which handles focus, keyboard and screen readers; the wrappers here give
 * them the kit's look and trim the API down to what the app uses. Each has a
 * file of its own, so a page loads only those it shows.
 *
 * Rule of thumb: controls inside a <form> that must work without JavaScript
 * stay native; Base UI is for toolbars and one-click actions. The header's
 * menus must work without it too, so they are native popovers.
 */
export const raised = style({
  borderWidth: 1,
  borderColor: color.line,
  borderRadius: radius.panel,
  backgroundColor: color.raised,
  boxShadow: `0 0.5rem 1rem ${color.shadow}`,
});
