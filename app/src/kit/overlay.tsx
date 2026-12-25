/** What opens over a page: a popover beside its button, and a dialog that holds the focus. */
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Popover as BasePopover } from "@base-ui/react/popover";
import type { ReactElement, ReactNode, RefObject } from "react";
import { IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import "./overlay.css";

export function Popover(props: {
  /** The button that opens it; the focus returns there. */
  readonly trigger: ReactElement;
  readonly title: string;
  readonly children: ReactNode;
  /** Keeps it shown and leaves the focus where it is, for the workbench. */
  readonly open?: true;
}) {
  const { trigger, title, children, open } = props;
  return (
    <BasePopover.Root {...(open && { open })}>
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner className="kit-place" align="start">
          <BasePopover.Popup
            className="kit-popup kit-popover"
            initialFocus={open !== true}
          >
            <BasePopover.Title className="kit-overlay-title">
              {title}
            </BasePopover.Title>
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}

export function Dialog(props: {
  /** The button that opens it; the focus returns there. Without one `shown` says when it is open. */
  readonly trigger?: ReactElement;
  /** For a dialog no button opens; the focus returns to where it was. */
  readonly shown?: {
    readonly open: boolean;
    readonly onChange: (open: boolean) => void;
  };
  readonly title: string;
  /** What is decided here and what happens next. */
  readonly description?: string;
  readonly children?: ReactNode;
  /** Its buttons, the main one last. One that also closes it is in a `DialogClose`. */
  readonly actions?: ReactNode;
  /** Shows it from the start in this element, and not over the page, for the workbench. */
  readonly stage?: RefObject<HTMLElement | null>;
}) {
  const { trigger, shown, title, description, children, actions, stage } =
    props;
  const staged = stage !== undefined;
  return (
    <BaseDialog.Root
      modal={!staged}
      {...(shown && { open: shown.open, onOpenChange: shown.onChange })}
      {...(staged && { open: true })}
      disablePointerDismissal={staged}
    >
      {trigger !== undefined && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal container={stage}>
        <BaseDialog.Backdrop className="kit-backdrop" />
        <BaseDialog.Popup className="kit-dialog" initialFocus={!staged}>
          <div className="kit-dialog-head">
            <BaseDialog.Title className="kit-overlay-title">
              {title}
            </BaseDialog.Title>
            <BaseDialog.Close
              render={<IconButton label="Close" icon={<Icon name="close" />} />}
            />
          </div>
          {description !== undefined && (
            <BaseDialog.Description className="kit-dialog-description">
              {description}
            </BaseDialog.Description>
          )}
          {children}
          {actions !== undefined && (
            <div className="kit-dialog-actions">{actions}</div>
          )}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

/** A button of a dialog that closes it, after what the button itself does. */
export const DialogClose = (props: { readonly children: ReactElement }) => (
  <BaseDialog.Close render={props.children} />
);
