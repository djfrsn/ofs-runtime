/**
 * What a row of a long list says of itself while the pointer or the keyboard's focus is on it: a
 * card that the page draws (`now.tsx`). There is one of it for the whole
 * list, and it is made only while it is shown. It stands over the row, never on it, and lets the
 * pointer through. A finger does not open it: all it says is on the page the row leads to.
 */
import { Tooltip as Base } from "@base-ui/react/tooltip";
import { type ReactNode, useId, useRef, useState } from "react";
import type { RowMark } from "./row-mark.tsx";
import "./row-tip.css";
import "./tooltip.css";

/** What a row says of itself, by the row's id; nothing where there is no more to say. */
export type SaysOfRow = (id: string) => ReactNode;

/** Of one list: what ties its rows to the tooltip, and the id of what is shown. */
export function useRowTip() {
  const [handle] = useState(() => Base.createHandle<string>());
  return { handle, id: useId() };
}

export type RowTipOf = ReturnType<typeof useRowTip>;

/** How long the pointer rests on a row before it says more, in thousandths of a second. */
const REST = 350;

/** The one tooltip of the list, beside it in the document. */
export function RowTip(props: {
  readonly of: RowTipOf;
  readonly says: SaysOfRow;
  /** The row whose words stay shown, for the workbench. */
  readonly open: string | undefined;
}) {
  const { of, says, open } = props;
  const place = useRef<HTMLSpanElement>(null);
  return (
    <Base.Root
      handle={of.handle}
      disableHoverablePopup
      {...(open !== undefined && { open: true, triggerId: `${of.id}-${open}` })}
    >
      {({ payload }) => (
        <>
          <span ref={place} className="kit-tooltip-place" />
          <Base.Portal container={place}>
            <Base.Positioner
              className="kit-place ofs-row-tip-place"
              positionMethod="fixed"
              side="top"
              align="start"
            >
              <Base.Popup
                id={of.id}
                role="tooltip"
                className="kit-popup ofs-row-tip"
              >
                {payload !== undefined && says(payload)}
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        </>
      )}
    </Base.Root>
  );
}

/** A link that says more of itself through the list's one tooltip. */
export function RowTipLink(props: {
  readonly of: RowTipOf;
  readonly id: string;
  /** It has more to say when it is pointed at. */
  readonly says: boolean;
  readonly mark: RowMark;
  readonly href: string | undefined;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const { of, id, says, mark, href, className, children } = props;
  return (
    <Base.Trigger
      handle={of.handle}
      id={`${of.id}-${id}`}
      payload={id}
      disabled={!says}
      delay={REST}
      render={(given, { open }) => (
        <a
          {...given}
          href={href}
          className={className}
          data-mark={mark}
          aria-describedby={open ? of.id : undefined}
        >
          {children}
        </a>
      )}
    />
  );
}
