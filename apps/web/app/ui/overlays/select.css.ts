import { style } from '@vanilla-extract/css';
import { height, space, text } from '../../styles/tokens';
import { selectLook } from '../form.css';

/** Looks like a native select, and is as wide as the option it shows. */
export const trigger = style([selectLook, { width: 'auto', textAlign: 'start' }]);
/** Refines `trigger` to the sm control size. */
export const small = style({ height: height.sm, paddingLeft: space.sm, fontSize: text.sm });
