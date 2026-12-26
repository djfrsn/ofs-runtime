/**
 * The workers of a stage under its row, inside a `StageWorkers`: a line for each, which is the way
 * to the stage's own page, and several of them folded into one line.
 */
import { type ReactNode, useId } from "react";
import { LineFold } from "./line-fold.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { END_WORD, type StageEnd } from "./stage-list.tsx";
import { workerName } from "./stage-words.ts";
import { type State, StateMark } from "./state-mark.tsx";

const WORK_STATE = {
  done: "ok",
  fail: "fail",
  run: "run",
  paused: "none",
  wait: "warn",
  held: "held",
  stopped: "none",
  idle: "none",
} satisfies Record<StageEnd, State | "none">;

/** One worker of a stage, on one line: its state and its name. All of it opens the stage at it. */
export function WorkerRow(props: {
  readonly name: string;
  readonly end: StageEnd;
  /** The stage's page at this worker. */
  readonly to: string;
}) {
  const { name, end, to } = props;
  const id = useId();
  const worker = workerName(name);
  return (
    <li className="ofs-stage-worker">
      <a
        href={to}
        title={name}
        aria-label={`Open stage, ${worker}`}
        aria-describedby={id}
      >
        <StateMark state={WORK_STATE[end]} live={end === "run"} />
        <span className="ofs-stage-worker-name">{worker}</span>
        <RecordIcon name="more" />
      </a>
      <span id={id} hidden>
        {END_WORD[end]}
      </span>
    </li>
  );
}

/** Several workers of a stage as one line, "3 workers", that opens to a row for each. */
export const WorkersFold = (props: {
  readonly count: number;
  readonly children: ReactNode;
}) => (
  <li className="ofs-stage-workers-fold">
    <LineFold look="line" title={`${props.count} workers`}>
      <ul aria-label={`${props.count} workers`}>{props.children}</ul>
    </LineFold>
  </li>
);
