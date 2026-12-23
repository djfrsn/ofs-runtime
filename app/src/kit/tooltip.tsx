/** A few words about a control, shown while the pointer or the focus is on it. */
import { Tooltip as Base } from "@base-ui/react/tooltip";
import {
  type ReactElement,
  type RefObject,
  useId,
  useRef,
  useState,
} from "react";
import "./tooltip.css";

export function Tooltip(props: {
  /** Never the only place something is said: a finger cannot hover. */
  readonly text: string;
  /** The control it is about, one that can take the focus. */
  readonly children: ReactElement;
  /** Beside its control, for one that stands over others in a column. */
  readonly side?: "top" | "right";
  /** Never shown, for a control that shows its words itself for now. */
  readonly disabled?: boolean;
  /** Keeps it shown, for the workbench. */
  readonly open?: boolean;
  /**
   * Where it is drawn, for a control in a list that may hold nothing else, as a tab in its row:
   * an element outside that list. Beside the control without it.
   */
  readonly within?: RefObject<HTMLElement | null>;
}) {
  const { text, children, open = false } = props;
  const { side = "top", disabled = false } = props;
  const [shown, setShown] = useState(false);
  const id = useId();
  const place = useRef<HTMLSpanElement>(null);
  if (text.trim() === "") return children;
  const visible = !disabled && (open || shown);
  return (
    <Base.Root open={visible} onOpenChange={setShown} disabled={disabled}>
      <Base.Trigger
        render={children}
        aria-describedby={visible ? id : undefined}
      />
      {props.within === undefined && (
        <span ref={place} className="kit-tooltip-place" />
      )}
      <Base.Portal container={props.within ?? place}>
        <Base.Positioner
          className="kit-place"
          positionMethod="fixed"
          side={side}
        >
          <Base.Popup id={id} role="tooltip" className="kit-popup kit-tooltip">
            {text}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
