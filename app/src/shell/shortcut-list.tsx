/** The list of the keyboard shortcuts, which `?` opens. */
import { Fragment } from "react";
import { Dialog } from "../kit/overlay.tsx";
import "./shortcut-list.css";
import { keysOf, SHORTCUTS } from "./shortcuts.ts";

export const ShortcutList = (props: {
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
}) => (
  <Dialog
    shown={{ open: props.open, onChange: props.onOpen }}
    title="Keyboard shortcuts"
  >
    <dl className="shell-shortcuts">
      {SHORTCUTS.map((shortcut) => (
        <Fragment key={shortcut.id}>
          <dt>{keysOf(shortcut)}</dt>
          <dd>{shortcut.goes}</dd>
        </Fragment>
      ))}
    </dl>
  </Dialog>
);
