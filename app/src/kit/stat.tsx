import type { ReactNode } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import { Icon } from "./icon.tsx";
import { Link } from "./link.tsx";
import type { Place } from "./place.ts";
import "./stat.css";

/** How far the value is from the one it is compared with. */
export interface Change {
  readonly by: number;
  readonly unit?: string;
  /** What it is compared with: `the previous 7 days`. */
  readonly against: string;
}

/** The tasks behind the value: how many, and where they are listed. */
export interface Tasks {
  readonly count: number;
  readonly to: Place;
}

function changeLine({ by, unit, against }: Change): ReactNode {
  if (by === 0)
    return (
      <>
        <Icon name="level" />
        <span>unchanged from {against}</span>
      </>
    );
  const word = by > 0 ? "up" : "down";
  return (
    <>
      <Icon name={word} />
      <span>
        {word} {numberText(Math.abs(by), unit)} from {against}
      </span>
    </>
  );
}

const tasksLine = ({ count, to }: Tasks): ReactNode => (
  <Link text={numberText(count, count === 1 ? "task" : "tasks")} to={to} />
);

/** A line below the value, or its height while it is awaited. */
function Below(props: {
  readonly line: "change" | "tasks";
  readonly awaited: boolean;
  readonly children: ReactNode;
}) {
  const { line, awaited, children } = props;
  if (children === undefined && !awaited) return null;
  return <span className={`ofs-stat-${line}`}>{children}</span>;
}

/** A number of the design that nothing counts yet: a dash, off, at its place. */
const NotBuilt = (props: {
  readonly label: string;
  readonly note: string | undefined;
}) => (
  <div
    className="ofs-stat"
    role="group"
    aria-label={props.label}
    aria-disabled
    data-off
    title="Not built yet"
  >
    <span className="ofs-stat-label">{props.label}</span>
    <span className="ofs-stat-value">
      <span aria-hidden="true">–</span>
      <span className="kit-spoken">not built yet</span>
    </span>
    {props.note !== undefined && (
      <span className="ofs-stat-note">{props.note}</span>
    )}
  </div>
);

/** The value itself: a name, a number with its unit, or what stands in place of one. */
function Value(props: {
  readonly name: string | undefined;
  readonly value: number | null;
  readonly unit: string | undefined;
  readonly state: DataState;
}) {
  const { name, value, unit, state } = props;
  if (state.kind !== "ready" || (name === undefined && value === null))
    return <InPlace state={state} empty="Not recorded" />;
  if (name !== undefined)
    return (
      <span className="ofs-stat-name" title={name}>
        {name}
      </span>
    );
  return (
    <>
      <span>{numberText(value ?? 0)}</span>
      {unit !== undefined && <span className="ofs-stat-unit"> {unit}</span>}
    </>
  );
}

/**
 * One number a reader looks for first. While it loads it holds the size it will have: `holds`
 * names the lines below the value that will come with it.
 */
export function Stat(props: {
  readonly label: string;
  readonly value: number | null;
  readonly unit?: string;
  /** In place of a number: the identifier of one thing among several, as of the lowest of them. */
  readonly name?: string;
  /** One line of words under the value: what it is counted over. */
  readonly note?: string;
  /** A number of the design that nothing counts yet: a dash, off, at its place. */
  readonly notBuilt?: boolean;
  readonly change?: Change;
  readonly tasks?: Tasks;
  readonly state?: DataState;
  readonly holds?: readonly ("change" | "tasks")[];
}) {
  const { label, value, unit, change, tasks, state = READY } = props;
  const { holds = [], name, note, notBuilt = false } = props;
  if (notBuilt) return <NotBuilt label={label} note={note} />;
  const ready = state.kind === "ready";
  const loading = state.kind === "loading";
  return (
    <div
      className="ofs-stat"
      role="group"
      aria-label={label}
      aria-busy={loading}
    >
      <span className="ofs-stat-label">{label}</span>
      <span className="ofs-stat-value">
        <Value name={name} value={value} unit={unit} state={state} />
      </span>
      {note !== undefined && <span className="ofs-stat-note">{note}</span>}
      <Below line="change" awaited={loading && holds.includes("change")}>
        {ready && change ? changeLine(change) : undefined}
      </Below>
      <Below line="tasks" awaited={loading && holds.includes("tasks")}>
        {ready && tasks ? tasksLine(tasks) : undefined}
      </Below>
    </div>
  );
}
