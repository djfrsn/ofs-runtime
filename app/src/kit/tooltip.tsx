/** A few words about a control, shown while the pointer or the focus is on it. */
import { Tooltip as Base } from "@base-ui/react/tooltip";
import { type ReactElement, useId, useRef, useState } from "react";
import "./tooltip.css";

export function Tooltip(props: {
  /** Never the only place something is said: a finger cannot hover. */
  readonly text: string;
  /** The control it is about, one that can take the focus. */
  readonly children: ReactElement;
  /** Keeps it shown, for the workbench. */
  readonly open?: boolean;
}) {
  const { text, children, open = false } = props;
  const [shown, setShown] = useState(false);
  const id = useId();
  const place = useRef<HTMLSpanElement>(null);
  if (text.trim() === "") return children;
  const visible = open || shown;
  return (
    <Base.Root open={visible} onOpenChange={setShown}>
      <Base.Trigger
        render={children}
        aria-describedby={visible ? id : undefined}
      />
      <span ref={place} className="kit-tooltip-place" />
      <Base.Portal container={place}>
        <Base.Positioner className="kit-place" positionMethod="fixed">
          <Base.Popup id={id} role="tooltip" className="kit-popup kit-tooltip">
            {text}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
