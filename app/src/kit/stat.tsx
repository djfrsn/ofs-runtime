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

/**
 * One number a reader looks for first. While it loads it holds the size it will have: `holds`
 * names the lines below the value that will come with it.
 */
export function Stat(props: {
  readonly label: string;
  readonly value: number | null;
  readonly unit?: string;
  readonly change?: Change;
  readonly tasks?: Tasks;
  readonly state?: DataState;
  readonly holds?: readonly ("change" | "tasks")[];
  /** What stands in place of a value that is missing. */
  readonly empty?: string;
}) {
  const { label, value, unit, change, tasks, state = READY } = props;
  const { holds = [], empty = "Not recorded" } = props;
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
        {ready && value !== null ? (
          <>
            <span>{numberText(value)}</span>
            {unit !== undefined && (
              <span className="ofs-stat-unit"> {unit}</span>
            )}
          </>
        ) : (
          <InPlace state={state} empty={empty} />
        )}
      </span>
      <Below line="change" awaited={loading && holds.includes("change")}>
        {ready && change ? changeLine(change) : undefined}
      </Below>
      <Below line="tasks" awaited={loading && holds.includes("tasks")}>
        {ready && tasks ? tasksLine(tasks) : undefined}
      </Below>
    </div>
  );
}
