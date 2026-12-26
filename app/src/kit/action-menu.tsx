/**
 * What can be done with one thing, in a menu at the control that was pressed. Unlike `menu.tsx` it
 * chooses nothing that lasts: each row does something and closes it.
 */
import { Menu as Base } from "@base-ui/react/menu";
import { useEffect, useRef } from "react";
import { Icon, type IconName } from "./icon.tsx";
import "./action-menu.css";

export interface MenuAction {
  readonly label: string;
  readonly icon: IconName;
  /** After its words: what comes along. */
  readonly end?: string | undefined;
  readonly onAct: () => void;
  /** It gives the focus a place of its own, so the focus does not go back to the control. */
  readonly takesFocus?: boolean;
  /** Under a line: it does another kind of thing than the rows over it. */
  readonly apart?: boolean;
  /** The pointer or the focus came to it, before it is pressed. */
  readonly onReach?: () => void;
}

/** It takes the keys from the moment it is there: by itself it has the focus only at the next frame. */
const takeKeys = (menu: HTMLDivElement | null) =>
  menu?.focus({ preventScroll: true });

export function ActionMenu(props: {
  readonly open: boolean;
  /** The control it is at; the focus returns there. */
  readonly at: HTMLElement | null;
  /** What the menu is about. */
  readonly label: string;
  readonly actions: readonly MenuAction[];
  readonly onClose: () => void;
}) {
  const { open, at, label, actions, onClose } = props;
  const place = useRef<HTMLDivElement>(null);
  const keeps = useRef(false);
  useEffect(() => {
    if (open) keeps.current = false;
  }, [open]);
  return (
    <Base.Root
      open={open}
      modal={false}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onItemHighlighted={(item, { reason }) => {
        if (reason !== "pointer") item?.focus({ preventScroll: true });
      }}
    >
      {/* Beside its control: it may not stand outside the page's landmarks. */}
      <div ref={place} className="kit-menu-place" />
      <Base.Portal container={place}>
        <Base.Positioner
          className="kit-place"
          positionMethod="fixed"
          align="start"
          anchor={at}
        >
          <Base.Popup
            ref={takeKeys}
            className="kit-popup kit-action-menu"
            aria-label={label}
            finalFocus={() => (keeps.current ? false : at)}
          >
            {actions.map((action) => (
              <Base.Item
                key={action.label}
                label={action.label}
                className="kit-action"
                data-apart={action.apart}
                onFocus={action.onReach}
                onClick={() => {
                  keeps.current = action.takesFocus === true;
                  action.onAct();
                }}
              >
                <Icon name={action.icon} />
                <span className="kit-action-words">{action.label}</span>
                {action.end !== undefined && (
                  <span className="kit-action-end">{action.end}</span>
                )}
              </Base.Item>
            ))}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
