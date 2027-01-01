import { AlertDialog } from '@base-ui/react/alert-dialog';
import type { ReactElement, ReactNode } from 'react';
import { m } from '~/paraglide/messages';
import { button } from '../button';
import { overlay as css } from '../classes';

/**
 * Asks before something irreversible happens. `trigger` is the button the
 * user sees; `onConfirm` runs only after they agree.
 */
export function Confirm({
  trigger,
  title,
  children,
  confirmLabel,
  onConfirm,
}: {
  trigger: ReactElement;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger render={trigger} />
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={css.dialogOverlay} />
        <AlertDialog.Popup className={css.dialog}>
          <div className={css.dialogBody}>
            <AlertDialog.Title className={css.dialogTitle}>{title}</AlertDialog.Title>
            <AlertDialog.Description render={<div />}>{children}</AlertDialog.Description>
            <div className={css.dialogActions}>
              <AlertDialog.Close className={button({ variant: 'danger' })} onClick={onConfirm}>
                {confirmLabel}
              </AlertDialog.Close>
              <AlertDialog.Close className={button({ variant: 'secondary' })}>{m.ui_cancel()}</AlertDialog.Close>
            </div>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
