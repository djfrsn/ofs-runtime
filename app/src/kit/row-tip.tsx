/**
 * What a row of a long list says of itself while the pointer or the keyboard's focus is on it: its
 * state in the state's colour and since when, why, and a few facts. There is one of it for the whole
 * list, and it is made only while it is shown. It stands over the row, never on it, and lets the
 * pointer through. A finger does not open it: all it says is on the page the row leads to.
 */
import { Tooltip as Base } from "@base-ui/react/tooltip";
import {
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type RowMark, RowStateMark } from "./row-mark.tsx";
import "./row-tip.css";
import "./tooltip.css";

/** The words of it, as the page that lists the things knows them. */
export interface RowTipWords {
  /** The state in words. */
  readonly state: string;
  /** Since when, or when it ended: `for 18m`. */
  readonly when?: string | undefined;
  /** What it waits for, why it failed or how it ended. */
  readonly why?: string | undefined;
  readonly facts: readonly {
    readonly name: string;
    readonly text: string;
    /** More of it, said quietly after it. */
    readonly detail?: string | undefined;
  }[];
}

/** What a row hands over when it is pointed at. */
interface Pointed {
  readonly mark: RowMark;
  /** The whole name, shown where the row has no room for it. */
  readonly text: string;
  readonly key: string | undefined;
  readonly words: () => RowTipWords;
  readonly name: RefObject<HTMLElement | null>;
}

/** Of one list: what ties its rows to the tooltip, and the id of what is shown. */
export function useRowTip() {
  const [handle] = useState(() => Base.createHandle<Pointed>());
  return { handle, id: useId() };
}

export type RowTipOf = ReturnType<typeof useRowTip>;

/** How long the pointer rests on a row before it says more, in thousandths of a second. */
const REST = 350;

function Words({ of }: { readonly of: Pointed }) {
  const { mark, text, key, words, name } = of;
  const { state, when, why, facts } = words();
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const drawn = name.current;
    // Cut at its side in a row of one line, or at its foot after the last line it may have.
    setCut(
      drawn !== null &&
        (drawn.scrollWidth > drawn.clientWidth ||
          drawn.scrollHeight > drawn.clientHeight),
    );
  }, [name, text]);
  return (
    <>
      {cut && <span className="ofs-row-tip-name">{text}</span>}
      <span className="ofs-row-tip-state" data-mark={mark}>
        <RowStateMark mark={mark} />
        <b>{state}</b> {when !== undefined && <span>{when}</span>}
      </span>{" "}
      {why !== undefined && (
        <span
          className="ofs-row-tip-why"
          data-line={mark === "failed" || undefined}
        >
          {why}
        </span>
      )}{" "}
      <span className="ofs-row-tip-facts">
        {facts.map((fact) => (
          <span key={fact.name} className="ofs-row-tip-fact">
            <span className="ofs-row-tip-of">{fact.name}</span>{" "}
            <span>
              {fact.text}
              {fact.detail !== undefined && (
                <span className="ofs-row-tip-of"> {fact.detail}</span>
              )}
            </span>{" "}
          </span>
        ))}
      </span>
      {key !== undefined && <span className="ofs-row-tip-key">{key}</span>}
    </>
  );
}

/** The one tooltip of the list, beside it in the document. */
export function RowTip(props: {
  readonly of: RowTipOf;
  /** The row whose words stay shown, for the workbench. */
  readonly open: string | undefined;
}) {
  const { of, open } = props;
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
                {payload !== undefined && <Words of={payload} />}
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
  readonly pointed: Pointed;
  readonly href: string | undefined;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const { of, id, pointed, href, className, children } = props;
  return (
    <Base.Trigger
      handle={of.handle}
      id={`${of.id}-${id}`}
      payload={pointed}
      delay={REST}
      render={(given, { open }) => (
        <a
          {...given}
          href={href}
          className={className}
          data-mark={pointed.mark}
          aria-describedby={open ? of.id : undefined}
        >
          {children}
        </a>
      )}
    />
  );
}
