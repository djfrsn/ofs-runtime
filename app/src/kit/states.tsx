/**
 * How far a record is in the states its own factory names: as a pill that opens the list of them, as
 * the lines of that list, and as one small mark for each in a row of a long list.
 */
import { type ReactNode, useState } from "react";
import { ListPopover } from "./list-popover.tsx";
import "./pill.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { RowStateMark } from "./row-mark.tsx";
import { type State, StateMark } from "./state-mark.tsx";
import "./states.css";

/** Where a record stands to a state: reached, failed in it, waiting on a person in it, in it, or before it. */
export type StateStand = "done" | "fail" | "wait" | "run" | "open";

const STANDS = {
  done: { mark: "ok", words: "reached" },
  fail: { mark: "fail", words: "failed" },
  wait: { mark: "warn", words: "waiting on you" },
  run: { mark: "run", words: "in progress" },
  open: { mark: "none", words: "not reached" },
} satisfies Record<StateStand, { mark: State | "none"; words: string }>;

export interface ShownState {
  readonly name: string;
  readonly stand: StateStand;
  /** How much of what it needs is there: "0 of 2". */
  readonly count: string;
}

/** The mark of a state at the start of a line, and where the record stands to it for who does not see it. */
export const StateSign = ({ stand }: { readonly stand: StateStand }) =>
  stand === "done" ? (
    <RowStateMark mark="done" />
  ) : (
    <StateMark state={STANDS[stand].mark} row />
  );

export const standWords = (stand: StateStand) => STANDS[stand].words;

/** One line: a mark, a name, and at its end how much of it is there or what is said of it. */
export const StateLine = (props: {
  readonly stand: StateStand;
  readonly name: string;
  readonly end?: string | undefined;
  /** It belongs to the state before it. */
  readonly part?: true;
}) => (
  <li className="ofs-state-line" data-part={props.part}>
    <StateSign stand={props.stand} />
    <span className="ofs-state-line-name">
      {props.name}
      <span className="kit-spoken">: {standWords(props.stand)}</span>
    </span>
    {props.end !== undefined && (
      <span className="ofs-state-line-end">
        <span className="kit-spoken">, </span>
        {props.end}
      </span>
    )}
  </li>
);

/** Every state on a line of its own, under a name for all of them where one is given; `children` are further lines. */
export const StateLines = (props: {
  readonly states: readonly ShownState[];
  readonly title?: string;
  /** At the end of the line of the title. */
  readonly end?: string;
  readonly children?: ReactNode;
}) => (
  <ul className="ofs-state-lines" aria-label={props.title}>
    {props.title !== undefined && (
      <li className="ofs-state-line" data-title="true">
        <span className="ofs-state-line-name">{props.title}</span>
        <span className="ofs-state-line-end">{props.end}</span>
      </li>
    )}
    {props.states.map(({ name, stand, count }) => (
      <StateLine key={name} name={name} stand={stand} end={count} />
    ))}
    {props.children}
  </ul>
);

/** The state of a record in words; a press lists its states, and Escape closes the list. */
export function StatesPill(props: {
  readonly state: State | "none";
  /** The last state it reached, where what happens now is not all there is to say. */
  readonly reached?: string | undefined;
  /** What happens now. */
  readonly word: string;
  /** More of it than the pill has room for: its title. */
  readonly detail?: string | undefined;
  readonly icon?: RecordIconName | undefined;
  readonly states: readonly ShownState[];
  /** Open from the start, with the focus where it is: for the workbench. */
  readonly shown?: true;
}) {
  const { state, reached, word, detail, icon, states, shown } = props;
  const words = reached === undefined ? word : `${reached} · ${word}`;
  const [open, setOpen] = useState(shown === true);
  return (
    <ListPopover
      label="States"
      open={open}
      onOpen={setOpen}
      {...(shown && { still: true })}
      trigger={
        <button
          type="button"
          className="ofs-states-pill"
          title={detail === undefined ? words : `${words}: ${detail}`}
        >
          <span
            className="kit-pill"
            data-state={state === "none" ? undefined : state}
          >
            {icon !== undefined ? (
              <RecordIcon name={icon} />
            ) : state === "held" ? (
              <StateMark state="held" />
            ) : (
              state !== "none" && (
                <span className="kit-pill-dot" aria-hidden="true" />
              )
            )}
            <span className="ofs-states-pill-words">
              <span className="kit-pill-word">{reached ?? word}</span>
              {reached !== undefined && (
                <span className="ofs-states-pill-now"> · {word}</span>
              )}
            </span>
            <RecordIcon name="unfold" />
          </span>
        </button>
      }
    >
      <StateLines states={states} />
    </ListPopover>
  );
}

/** One small mark for each state, then the name of the last one reached. */
export const StateMarks = (props: {
  readonly states: readonly ShownState[];
  readonly reached: string | undefined;
}) => (
  <span className="ofs-state-marks">
    <span
      className="ofs-state-marks-each"
      role="group"
      aria-label={props.states
        .map(({ name, stand }) => `${name}: ${standWords(stand)}`)
        .join(", ")}
    >
      {props.states.map(({ name, stand }) => (
        <StateMark key={name} state={STANDS[stand].mark} />
      ))}
    </span>{" "}
    {/* Its place is kept before the first, so that what comes after it stays in line. */}
    <span className="ofs-state-marks-name">{props.reached}</span>
  </span>
);

/** The rounds of a record under its head, each in a card. */
export const RoundCards = (props: { readonly children: ReactNode }) => (
  <div className="ofs-round-cards">{props.children}</div>
);

/** What happened to a record as a whole, in a card of one line: a name, why, and when. */
export const WhyRow = (props: {
  readonly icon: RecordIconName;
  readonly title: string;
  readonly children: ReactNode;
  readonly end: string;
}) => (
  <div className="ofs-why-row">
    <RecordIcon name={props.icon} />
    <span className="ofs-why-row-title">{props.title}</span>{" "}
    <span className="ofs-why-row-says">{props.children}</span>{" "}
    <span className="ofs-why-row-end">{props.end}</span>
  </div>
);
