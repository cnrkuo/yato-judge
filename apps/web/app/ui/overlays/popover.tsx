/**
 * Native popovers, for overlays that must open before (or without) script.
 * A button's `popovertarget` names the panel it opens; the browser opens it,
 * closes it on Escape or a click elsewhere, and gives focus back to the
 * button. Opening one closes any other.
 */
import { Children, isValidElement, type ReactNode, useEffect, useId, useRef } from 'react';
import { Form, Link } from 'react-router';
import { userPath } from '~/lib/params';
import { m } from '~/paraglide/messages';
import { button } from '../button';
import * as dialog from './dialog.css';
import { caret } from './menu.css';
import * as css from './popover.css';

/**
 * Once script runs, following a link keeps the page, and the popover would
 * stay open over the next one: the panel this ref is given closes itself.
 */
function useCloseOnFollow() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const close = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('a')) panel.hidePopover?.();
    };
    panel.addEventListener('click', close);
    return () => panel.removeEventListener('click', close);
  }, []);
  return ref;
}

/** The raised panel a popover trigger opens; `id` is what the trigger targets. */
export function PopoverPanel({
  id,
  align = 'end',
  children,
}: {
  id: string;
  align?: 'start' | 'end';
  children: ReactNode;
}) {
  const ref = useCloseOnFollow();
  return (
    <div ref={ref} id={id} popover="auto" className={align === 'end' ? css.end : css.start}>
      {children}
    </div>
  );
}

/** A secondary button with a caret that opens a panel of links and forms. */
export function Popover({
  id,
  trigger,
  children,
  align = 'end',
}: {
  id: string;
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
}) {
  return (
    <>
      <button type="button" popoverTarget={id} className={button({ variant: 'secondary' })}>
        {trigger}
        <span aria-hidden className={caret} />
      </button>
      <PopoverPanel id={id} align={align}>
        {children}
      </PopoverPanel>
    </>
  );
}

const FOCUS_MARK = 'data-dialog-autofocus';

/**
 * Spread onto the element of a `Dialog`'s content that opening should focus
 * (its first field). `autoFocus` puts the attribute in the server markup,
 * where a popover without script looks for it; the mark lets the dialog set
 * the attribute again after a client render, where React only calls focus().
 */
export const dialogFocus = { autoFocus: true, [FOCUS_MARK]: '' } as const;

/** Whether an element given as the dialog's content carries `dialogFocus`. */
function suppliesFocus(node: ReactNode): boolean {
  return Children.toArray(node).some(
    (child) =>
      isValidElement<Record<string, unknown>>(child) &&
      (FOCUS_MARK in child.props || suppliesFocus(child.props.children as ReactNode)),
  );
}

/**
 * A button that opens a centred dialog over a backdrop, for a short form.
 * Native, so it opens, closes and submits without script. `trigger` is the
 * button's label; the panel carries `title` as its name and a Close button.
 * Unlike a popover panel it is not tied to the header.
 */
export function Dialog({
  id,
  trigger,
  title,
  children,
}: {
  id: string;
  trigger: ReactNode;
  title: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const ref = useCloseOnFollow();
  // A popover focuses only an `autofocus` element, the content's own target
  // (`dialogFocus`) or else the panel. React emits the attribute in server
  // markup but calls focus() on a client render (a no-op while hidden), so
  // set it here too.
  const ownTarget = suppliesFocus(children);
  useEffect(() => {
    const target = ownTarget ? ref.current?.querySelector(`[${FOCUS_MARK}]`) : ref.current;
    target?.setAttribute('autofocus', '');
  }, [ref, ownTarget]);
  return (
    <>
      <button type="button" popoverTarget={id} className={button()}>
        {trigger}
      </button>
      <div
        ref={ref}
        id={id}
        popover="auto"
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        // biome-ignore lint/a11y/noAutofocus: the user opened the dialog; a popover focuses only its autofocus element
        autoFocus={!ownTarget}
        className={dialog.panel}>
        <div className={dialog.body}>
          <div className={dialog.head}>
            <h2 id={titleId} className={dialog.title}>
              {title}
            </h2>
            <button
              type="button"
              popoverTarget={id}
              popoverTargetAction="hide"
              className={button({ variant: 'secondary', size: 'sm' })}>
              {m.ui_close()}
            </button>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}

/** A signed-in user's own entries: Profile, Settings and Log out. */
function AccountEntries({ username }: { username: string }) {
  return (
    <>
      <Link to={userPath(username)} className={css.item}>
        {m.nav_profile()}
      </Link>
      <Link to="/settings" className={css.item}>
        {m.nav_settings()}
      </Link>
      <hr className={css.rule} />
      <Form method="post" action="/logout" reloadDocument>
        <button type="submit" className={css.item}>
          {m.nav_log_out()}
        </button>
      </Form>
    </>
  );
}

/** The signed-in user's menu at the end of the header, named by their username. */
export function UserMenu({ user }: { user: { username: string } }) {
  return (
    <Popover
      id="user-menu"
      trigger={
        <span className={css.triggerName} title={user.username}>
          {user.username}
        </span>
      }>
      <AccountEntries username={user.username} />
    </Popover>
  );
}

/**
 * The header's nav links (`children`). From 768px they sit in the bar; below
 * that a "Menu" button opens them, with the account entries the bar has no
 * room for. One copy of the links serves both: from 768px the panel is the
 * bar's inline nav (`navMenu` in popover.css.ts), and its trigger is hidden.
 *
 * `user` is null for a guest, who can log in, and undefined while it is not
 * known who the visitor is.
 */
export function NavMenu({ user, children }: { user: { username: string } | null | undefined; children: ReactNode }) {
  const ref = useCloseOnFollow();
  return (
    <>
      <button type="button" popoverTarget="nav-menu" className={css.navMenuTrigger}>
        {m.nav_menu()}
        <span aria-hidden className={caret} />
      </button>
      <div ref={ref} id="nav-menu" popover="auto" className={css.navMenu}>
        {children}
        {user !== undefined && (
          <div className={css.navMenuAccount}>
            <hr className={css.rule} />
            {user ? (
              <AccountEntries username={user.username} />
            ) : (
              <>
                <Link to="/login" className={css.item}>
                  {m.nav_login()}
                </Link>
                <Link to="/register" className={css.item}>
                  {m.nav_register()}
                </Link>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}
