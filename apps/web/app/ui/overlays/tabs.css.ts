import { style } from '@vanilla-extract/css';
import { color, radius, space } from '../../styles/tokens';

/** The strip at a card's top that holds the tabs. */
export const wrap = style({
  paddingInline: space.sm,
  paddingTop: space.sm,
  borderBottomWidth: 1,
  borderColor: color.line,
  backgroundColor: color.head,
});
export const list = style({ display: 'flex', flexWrap: 'wrap', marginBottom: -1 });
export const linkTabs = style({ display: 'flex', whiteSpace: 'nowrap' });
/** Folder tabs: the active one is boxed and opens onto the surface below. */
export const tab = style({
  paddingInline: space.md,
  paddingBlock: space.sm,
  borderWidth: 1,
  borderColor: 'transparent',
  borderTopLeftRadius: radius.control,
  borderTopRightRadius: radius.control,
  color: color.muted,
  ':hover': { color: color.strong, textDecoration: 'none' },
  selectors: {
    '&[data-active]': {
      borderColor: color.rule,
      borderBottomColor: color.page,
      backgroundColor: color.page,
      color: color.strong,
    },
  },
});
