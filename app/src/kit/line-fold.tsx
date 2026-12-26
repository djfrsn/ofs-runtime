/**
 * A list that folds into one line. The line says what is in it, and the whole of it opens the list
 * and closes it again; its arrow points right while it is closed and down while it is open. A long
 * list closes from its end too, and what stands under it then stays where it is on the screen.
 */
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { GatherStrip } from "./activity-live.tsx";
import type { LineFact } from "./line-facts.tsx";
import "./line-fold.css";
import { RecordIcon } from "./record-icon.tsx";
import { scrollerOf } from "./scroller.ts";
import { Tooltip } from "./tooltip.tsx";

/** How high an open list is before it closes from its end too: its line may be out of sight then. */
const LONG = 360;

/** Whether what is open is long, also after more of it arrived. */
function useLong(open: boolean, body: RefObject<HTMLDivElement | null>) {
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const drawn = body.current;
    if (!open || drawn === null) return;
    const measure = () => setLong(drawn.offsetHeight > LONG);
    measure();
    if (!("ResizeObserver" in window)) return;
    const seen = new ResizeObserver(measure);
    seen.observe(drawn);
    return () => seen.disconnect();
  }, [open, body]);
  return open && long;
}

/** Whether it is wanted open: as it began, as a hand left it, or since `opens` turned true. */
function useOpened(from: {
  readonly open?: boolean;
  readonly opens?: boolean | undefined;
}) {
  const { open = false, opens = false } = from;
  const [wanted, setWanted] = useState(open || opens);
  const [was, setWas] = useState(opens);
  if (was !== opens) {
    setWas(opens);
    if (opens) setWanted(true);
  }
  return [wanted, setWanted] as const;
}

/** A press on a way elsewhere, or in the words over a part of the line, is not one on the line. */
const isElsewhere = ({ target }: MouseEvent) =>
  target instanceof Element && target.closest("a, [role=tooltip]") !== null;

/** Without words after it the card of its facts describes the line, which an empty attribute would undo. */
const describedBy = (says: ReactNode, id: string) =>
  says === undefined ? {} : { "aria-describedby": `${id}-says` };

export function LineFold(props: {
  /** The name of the list, or what there is one of. */
  readonly title: string;
  /** The title is an identifier. */
  readonly mono?: boolean;
  /** Before the title: a mark, or a word that says its kind. */
  readonly lead?: ReactNode;
  /** The rest of the line: what is in the list. It holds no button of its own. */
  readonly says?: ReactNode;
  /** What else is known of it, in a card while the line is pointed at or has the focus. */
  readonly facts?: readonly LineFact[] | undefined;
  /** Under the line, open or not. */
  readonly always?: ReactNode;
  /** Open at first. */
  readonly open?: boolean;
  /** It opens each time this turns true, and a person may close it again. */
  readonly opens?: boolean | undefined;
  /** A person closed it. */
  readonly onClose?: (() => void) | undefined;
  /** What it holds is not known yet: the line has its place and does not open. */
  readonly waits?: boolean;
  /** A card by itself, a row of one, a quiet line in a text, or a fact of a question (`question.tsx`). */
  readonly look?: "card" | "row" | "line" | "fact";
  /** The title is on one line while it is closed. */
  readonly cut?: boolean;
  /** Its place in the outline, where it is a heading. */
  readonly level?: 2 | 3;
  readonly children: ReactNode;
}) {
  const { title, look = "row", waits = false, level } = props;
  const [wanted, setOpen] = useOpened(props);
  // Only what a hand opened rises into place; what is open from the start is there.
  const [byHand, setByHand] = useState(false);
  const open = wanted && !waits;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const long = useLong(open, body);
  const closeFromEnd = () => {
    const fold = root.current;
    if (fold === null) return;
    const was = fold.getBoundingClientRect().bottom;
    flushSync(() => {
      setOpen(false);
      props.onClose?.();
    });
    const moved = fold.getBoundingClientRect().bottom - was;
    scrollerOf(fold)?.scrollBy({ top: moved, behavior: "instant" });
    button.current?.focus({ preventScroll: true });
  };
  const opener = (
    <button
      ref={button}
      type="button"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      {...describedBy(props.says, id)}
      aria-disabled={waits || undefined}
    >
      <RecordIcon name="more" />
      {props.lead}
      <span
        className="ofs-line-fold-title"
        data-mono={props.mono === true || undefined}
        title={props.cut === true ? title : undefined}
      >
        {title}
      </span>
    </button>
  );
  const told = (
    <Tooltip text="" facts={props.facts}>
      {opener}
    </Tooltip>
  );
  const Outline = level === undefined ? undefined : (`h${level}` as const);
  return (
    <div
      ref={root}
      className="ofs-line-fold"
      data-look={look}
      data-open={open}
      data-cut={props.cut}
      data-facts={props.facts !== undefined || undefined}
    >
      <div
        className="ofs-line-fold-line"
        // A key on the button is a press of it, which comes here as the pointer's does.
        onClick={(event) => {
          if (waits || isElsewhere(event)) return;
          setByHand(true);
          setOpen(!open);
          if (open) props.onClose?.();
        }}
      >
        {Outline === undefined ? told : <Outline>{told}</Outline>}
        {props.says !== undefined && (
          <span id={`${id}-says`} className="ofs-line-fold-says">
            {props.says}
          </span>
        )}
      </div>
      {props.always}
      {open && (
        <div
          ref={body}
          id={id}
          className="ofs-line-fold-body"
          data-opened={byHand || undefined}
        >
          {props.children}
        </div>
      )}
      {long && (
        <GatherStrip
          label={`Close ${title}, from its end`}
          title="Close"
          onClose={closeFromEnd}
        />
      )}
    </div>
  );
}

/** What stands at the end of a line, in a quieter voice. */
export const FoldEnd = (props: { readonly children: ReactNode }) => (
  <span className="ofs-line-fold-end">{props.children}</span>
);

/** On a line: what is wrong in the list. */
export const FoldFail = (props: { readonly children: ReactNode }) => (
  <span className="ofs-line-fold-fail">{props.children}</span>
);
