/**
 * What happened to a record, stage by stage, oldest first: how long the work took, each stage with
 * what became of it, its workers, the gates that were answered, and rows from outside the control
 * room, each of which names the plugin it is from. A row that arrives is added at its time.
 */
import type { ReactNode } from "react";
import { tintOf } from "./icon.tsx";
import { StateMark } from "./state-mark.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./stage-list.css";
import { Tooltip } from "./tooltip.tsx";

export const StageList = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <ol className="ofs-stages" aria-label={props.label}>
    {props.children}
  </ol>
);

/** How long the work under it took. It will open that work; nothing does yet. */
export const WorkedFor = (props: { readonly text: string }) => (
  <li className="ofs-stage-worked">
    <Tooltip text="Not built yet">
      <button type="button" aria-disabled="true">
        {props.text}
        <RecordIcon name="more" />
        <span className="kit-spoken">: open the work</span>
      </button>
    </Tooltip>
  </li>
);

/** What became of a stage: `idle` is one the record has not started. */
export type StageEnd =
  | "done"
  | "fail"
  | "run"
  | "wait"
  | "held"
  | "stopped"
  | "idle";

/** The mark at the end of a row; the other ends have none. */
const endIcon = (end: StageEnd): RecordIconName | undefined =>
  end === "done" ? "done" : end === "fail" ? "cross" : undefined;

const END_WORD = {
  done: "completed",
  fail: "failed",
  run: "running",
  wait: "waits on a person",
  held: "held",
  stopped: "stopped",
  idle: "not started",
} satisfies Record<StageEnd, string>;

/** A stage: its tile, tinted by its name, its name, and in words what became of it. */
export const StageRow = (props: {
  readonly name: string;
  readonly words: string;
  readonly end: StageEnd;
}) => {
  const { name, words, end } = props;
  const icon = endIcon(end);
  return (
    <li className="ofs-stage-row" data-end={end}>
      <span className="kit-tile ofs-stage-tile" data-tint={tintOf(name)}>
        <RecordIcon name="stage" />
      </span>
      <code className="ofs-stage-name" title={name}>
        {name}
      </code>
      <span className="ofs-stage-words">{words}</span>
      {end === "run" && <StateMark state="run" live />}
      {icon !== undefined && <RecordIcon name={icon} />}
      <span className="kit-spoken">: {END_WORD[end]}</span>
    </li>
  );
};

/** The workers a stage ran, under its row. The line will open the stage; nothing does yet. */
export const StageWorkers = (props: {
  readonly text: string;
  readonly children: ReactNode;
}) => (
  <li className="ofs-stage-workers">
    <Tooltip text="Not built yet">
      <button type="button" aria-disabled="true">
        <RecordIcon name="worker" />
        {props.text}
        <RecordIcon name="unfold" />
        <span className="kit-spoken">: open the stage</span>
      </button>
    </Tooltip>
    <ul>{props.children}</ul>
  </li>
);

/** One worker of a stage: whether its work stood, its name, and one line about it. */
export const WorkerLine = (props: {
  readonly name: string;
  readonly text: string;
  readonly end: "done" | "fail" | "run";
}) => (
  <li className="ofs-stage-worker" data-end={props.end}>
    {props.end === "run" ? (
      <span className="ofs-stage-live" />
    ) : (
      <RecordIcon name={props.end === "done" ? "check" : "cross"} />
    )}
    <code>{props.name}</code>
    <span className="ofs-stage-worker-text" title={props.text}>
      {props.text}
    </span>
  </li>
);

/** A gate that was answered: its name, the answer, who gave it and when. */
export const GateLine = (props: {
  readonly name: string;
  readonly answer: string;
  readonly by: string;
  /** All of the answer, as the title of the row. */
  readonly detail?: string;
}) => (
  <li
    className="ofs-stage-gate"
    title={[props.name, props.detail].filter(Boolean).join(" · ")}
  >
    <span className="ofs-stage-tile">
      <RecordIcon name="person" />
    </span>
    <code className="ofs-stage-name">{props.name}</code>
    <span className="ofs-stage-answer">{props.answer}</span>
    <span className="ofs-stage-by">{props.by}</span>
    <span className="ofs-stage-end">
      <RecordIcon name="done" />
      <span className="kit-spoken">answered</span>
    </span>
  </li>
);

/** One thing that happened and belongs to no stage's row: who cancelled, what a person recorded. */
export const EventLine = (props: {
  readonly icon: RecordIconName;
  readonly text: string;
  /** Something that went wrong: with a tile, in the colour of a failure. */
  readonly fail?: boolean | undefined;
  /** The plugin a row is from, when it is not the control room's own. */
  readonly from?: string | undefined;
}) => (
  <li className="ofs-stage-event" data-fail={props.fail}>
    {props.fail ? (
      <span className="ofs-stage-tile">
        <RecordIcon name={props.icon} />
      </span>
    ) : (
      <RecordIcon name={props.icon} />
    )}
    <span className="ofs-stage-event-text">{props.text}</span>
    {props.from !== undefined && (
      <span className="ofs-stage-from">from outside: {props.from}</span>
    )}
  </li>
);

/** A card among the rows: a gate that waits, what holds the record. */
export const StageCard = (props: { readonly children: ReactNode }) => (
  <li className="ofs-stage-card">{props.children}</li>
);

/** One line over what happened: how the record ended, and what it took. */
export const StageStrip = (props: {
  readonly text: string;
  readonly more: string;
}) => (
  <p className="ofs-stage-strip">
    <RecordIcon name="done" />
    <b>{props.text}</b>
    <span>{props.more}</span>
  </p>
);
