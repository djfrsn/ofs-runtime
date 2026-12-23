import type { ReactNode } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import { Icon } from "./icon.tsx";
import { Link } from "./link.tsx";
import type { Place } from "./place.ts";
import { Tooltip } from "./tooltip.tsx";
import "./stat.css";

/** How far the value is from the one it is compared with. */
export interface Change {
  readonly by: number;
  readonly unit?: string;
  /** What it is compared with: `the previous 7 days`. */
  readonly against: string;
}

/** The value over the period before, and which way the value went from it. */
export interface Before {
  /** As it is written: `8`, `$1.20`, `4 min`; `null` when none was recorded then. */
  readonly text: string | null;
  /** Not given where one of the two is not recorded, so that nothing can be said. */
  readonly went?: "up" | "down" | "level" | undefined;
  /** The period: `the previous 7 days`. */
  readonly in: string;
}

/** The tasks behind the value: how many, and where they are listed. */
export interface Tasks {
  readonly count: number;
  /** Without it the count is said and leads nowhere: there is no task to list. */
  readonly to?: Place;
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

const WENT = { up: "up from", down: "down from", level: "as before:" };

function beforeLine({ text, went, in: period }: Before): ReactNode {
  if (text === null) return <span>not recorded in {period}</span>;
  return (
    <>
      {went !== undefined && <Icon name={went} />}
      <span>
        {went !== undefined && `${WENT[went]} `}
        {text} in {period}
      </span>
    </>
  );
}

/** What the number means, behind a small icon that takes the focus. */
const About = (props: { readonly label: string; readonly detail: string }) => (
  <Tooltip text={props.detail}>
    <button type="button" className="kit-ringed ofs-stat-about">
      <Icon name="info" />
      <span className="kit-spoken">What {props.label} means</span>
    </button>
  </Tooltip>
);

function tasksLine({ count, to }: Tasks): ReactNode {
  const words = numberText(count, count === 1 ? "task" : "tasks");
  return to === undefined ? (
    <span>{words}</span>
  ) : (
    <Link text={words} to={to} />
  );
}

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
  /** The value as it is written, where it is no plain number: money, a time, a share. */
  readonly text?: string;
  /** What the number means: an icon after the label says it on hover and on focus. */
  readonly detail?: string;
  readonly change?: Change;
  /** In place of `change`: the value of the period before, as it was. */
  readonly before?: Before;
  readonly tasks?: Tasks;
  readonly state?: DataState;
  readonly holds?: readonly ("change" | "tasks")[];
}) {
  const { label, value, unit, change, tasks, state = READY } = props;
  const { holds = [], text, detail, before } = props;
  const compared = before ? beforeLine(before) : change && changeLine(change);
  const ready = state.kind === "ready";
  const loading = state.kind === "loading";
  return (
    <div
      className="ofs-stat"
      role="group"
      aria-label={label}
      aria-busy={loading}
    >
      <span className="ofs-stat-label">
        {label}
        {detail !== undefined && detail.trim() !== "" && (
          <About label={label} detail={detail} />
        )}
      </span>
      <span className="ofs-stat-value">
        {ready && value !== null ? (
          <>
            <span>{text ?? numberText(value)}</span>
            {unit !== undefined && text === undefined && (
              <span className="ofs-stat-unit"> {unit}</span>
            )}
          </>
        ) : (
          <InPlace state={state} empty="Not recorded" />
        )}
      </span>
      <Below line="change" awaited={loading && holds.includes("change")}>
        {ready && compared ? compared : undefined}
      </Below>
      <Below line="tasks" awaited={loading && holds.includes("tasks")}>
        {ready && tasks ? tasksLine(tasks) : undefined}
      </Below>
    </div>
  );
}
