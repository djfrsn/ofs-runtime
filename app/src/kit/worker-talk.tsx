/**
 * The worker of a stage under its row, inside a `StageWorkers`, as one line that opens the
 * conversation with it right under itself and closes it again. The conversation can fill the page:
 * it is the same element then, so what is read and what was opened in it stay as they were.
 */
import {
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { workerName } from "./stage-words.ts";
import "./talk.css";
import { Tooltip } from "./tooltip.tsx";
import { WorkerIcon, type WorkerLook } from "./worker-icon.tsx";
import "./worker-talk.css";

const FILL = "Fill the page";
const BACK = "Back to the task";

interface WorkerProps {
  readonly name: string;
  /** Which of the workers of that name in the visit it is, from 2. */
  readonly again?: number | undefined;
  readonly look: WorkerLook;
}

const Named = ({ name, again, look }: WorkerProps) => (
  <>
    <WorkerIcon look={look} size={16} />
    <span className="ofs-stage-worker-name">{workerName(name, again)}</span>
  </>
);

/** A worker that had no turn: there is no conversation, and its line opens nothing. */
export const WorkerQuiet = (props: WorkerProps) => (
  <li className="ofs-stage-worker">
    <div className="ofs-worker-talk-line">
      <span className="ofs-worker-talk-row" title={props.name}>
        <Named {...props} />
      </span>
    </div>
  </li>
);

/**
 * Puts the area over everything and makes the rest of the page one that nothing reaches; gives what
 * takes both back. It is no `<dialog>`, which a screen reader calls one in its place too.
 */
function putOver(area: HTMLElement): () => void {
  area.showPopover();
  const quiet: Element[] = [];
  for (
    let at: Element | null = area;
    at !== null && at !== document.body;
    at = at.parentElement
  )
    for (const beside of at.parentElement?.children ?? [])
      if (beside !== at && !beside.hasAttribute("inert")) quiet.push(beside);
  for (const one of quiet) one.setAttribute("inert", "");
  return () => {
    for (const one of quiet.splice(0)) one.removeAttribute("inert");
  };
}

/** The area under the line, and over the page once it fills it. */
function Area(props: {
  readonly label: string;
  readonly full: boolean;
  /** It was closed, by its button or by Escape. */
  readonly onBack: () => void;
  readonly head: ReactNode;
  readonly children: ReactNode;
}) {
  const { label, full, onBack } = props;
  const area = useRef<HTMLDivElement>(null);
  const giveBack = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    if (!full || area.current === null) return;
    const back = putOver(area.current);
    giveBack.current = back;
    // The keys scroll it at once, and no button says what it does before it is asked.
    area.current
      .querySelector<HTMLElement>(".ofs-window")
      ?.focus({ preventScroll: true });
    return back;
  }, [full]);
  const close = () => {
    // First: what gets the focus next is a part of the page.
    giveBack.current?.();
    onBack();
  };
  return (
    <div
      ref={area}
      className="ofs-worker-talk-area"
      aria-label={label}
      data-full={full}
      // Said only while it is over the page: the shortcuts of the page wait for one that says it.
      role={full ? "dialog" : "group"}
      aria-modal={full || undefined}
      popover={full ? "manual" : undefined}
      // A press on its words keeps the keys in it.
      tabIndex={full ? -1 : undefined}
      onKeyDown={(event) => {
        if (full && event.key === "Escape" && !event.defaultPrevented) close();
      }}
    >
      {full && (
        <div className="ofs-worker-talk-head">
          <div className="ofs-worker-talk-where">{props.head}</div>
          <Tooltip text={BACK}>
            <IconButton
              label={BACK}
              icon={<Icon name="close" />}
              onClick={close}
            />
          </Tooltip>
        </div>
      )}
      <div className="ofs-talk-area">{props.children}</div>
    </div>
  );
}

export function WorkerTalk(
  props: WorkerProps & {
    /** The stage it worked in, and which visit of it, for who does not see the row over the line. */
    readonly of: string;
    /** How many turns it had: "3 turns". */
    readonly turns: string;
    readonly open: boolean;
    readonly onTurn: () => void;
    /** Over the conversation while it fills the page, before the worker: the stage and its state. */
    readonly head: ReactNode;
    readonly row?: RefObject<HTMLLIElement | null>;
    /** The conversation, drawn while it is open. */
    readonly children: ReactNode;
  },
) {
  const { name, again, look, of, turns, open } = props;
  const id = useId();
  const place = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  /** While it fills the page: how high it was, which its place keeps, so that nothing moves. */
  const [high, setHigh] = useState<number>();
  const full = open && high !== undefined;
  const label = `Conversation of ${workerName(name, again)}, ${of}`;
  return (
    <li ref={props.row} className="ofs-stage-worker">
      <div className="ofs-worker-talk-line">
        <button
          type="button"
          className="ofs-worker-talk-row"
          title={name}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={props.onTurn}
        >
          <Named name={name} again={again} look={look} />
          <span className="kit-spoken">: conversation of {of}, </span>
          <span className="ofs-worker-talk-says">
            <RecordIcon name="conversation" />
            {turns}
            <RecordIcon name={open ? "gather" : "spread"} />
          </span>
        </button>
        {open && (
          <span ref={fill} className="ofs-worker-talk-fill">
            <Tooltip text={FILL}>
              <IconButton
                label={FILL}
                icon={<Icon name="fill" />}
                onClick={() => setHigh(place.current?.offsetHeight ?? 0)}
              />
            </Tooltip>
          </span>
        )}
      </div>
      {open && (
        <div
          ref={place}
          id={id}
          className="ofs-worker-talk-place"
          style={full ? { height: high } : undefined}
        >
          <Area
            label={label}
            full={full}
            onBack={() => {
              setHigh(undefined);
              fill.current
                ?.querySelector("button")
                ?.focus({ preventScroll: true });
            }}
            head={
              <>
                {props.head}
                <Named name={name} again={again} look={look} />
              </>
            }
          >
            {props.children}
          </Area>
        </div>
      )}
    </li>
  );
}
