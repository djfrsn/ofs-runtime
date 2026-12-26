/**
 * A large window over the page, for one thing that is read in full. It can fill the page, and on a
 * phone it is the whole screen. What it holds scrolls under its head. It holds the focus; closed, it
 * gives the focus to what the caller names.
 */
import { Dialog as Base } from "@base-ui/react/dialog";
import { type ReactNode, type RefObject, useId, useState } from "react";
import "./big-window.css";
import { IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/** The heading in the window, which names it. */
export const BigWindowTitle = (props: { readonly children: ReactNode }) => (
  <Base.Title className="kit-big-title">{props.children}</Base.Title>
);

export function BigWindow(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  /** At the start of its head: where the thing is, or the way back. */
  readonly head: ReactNode;
  /** Before the two buttons of the window itself. */
  readonly controls?: ReactNode;
  /** What scrolls. It has the focus first, so that the arrow keys scroll it. */
  readonly body: RefObject<HTMLDivElement | null>;
  /** What gets the focus once it is closed. */
  readonly backTo: () => HTMLElement | null;
  readonly children: ReactNode;
  /** Shows it in this element and not over the page, for the workbench. */
  readonly stage?: RefObject<HTMLElement | null>;
}) {
  const { open, onClose, head, controls, body, backTo, children, stage } =
    props;
  const [full, fill] = useState(false);
  const held = useId();
  const staged = stage !== undefined;
  const wide = full ? "Smaller window" : "Fill the page";
  return (
    <Base.Root
      open={open}
      modal={!staged}
      disablePointerDismissal={staged}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) fill(false);
      }}
    >
      <Base.Portal container={stage}>
        <Base.Backdrop className="kit-backdrop" />
        <Base.Popup
          className="kit-big-window"
          data-full={full}
          initialFocus={staged ? false : body}
          finalFocus={() => backTo() ?? true}
        >
          <div className="kit-big-head">
            <div className="kit-big-where">{head}</div>
            <div className="kit-big-controls">
              {controls}
              <span className="kit-big-fill">
                <Tooltip text={wide}>
                  <IconButton
                    label={wide}
                    aria-controls={held}
                    icon={<Icon name="fill" />}
                    onClick={() => fill(!full)}
                  />
                </Tooltip>
              </span>
              <Tooltip text="Close">
                <IconButton
                  label="Close"
                  icon={<Icon name="close" />}
                  onClick={onClose}
                />
              </Tooltip>
            </div>
          </div>
          {/* It scrolls by itself, so the keyboard reaches it. */}
          <div
            ref={body}
            id={held}
            className="kit-big-body"
            role="group"
            aria-label="Contents"
            tabIndex={0}
          >
            {children}
          </div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
