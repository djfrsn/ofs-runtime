/**
 * What the runtime did in a stage, under what happened: the stage's row with the chip that says
 * the runtime did it, the steps it took with what became of each, a note after them, the card of
 * work that was sent back, and the line of what it left in the log.
 */
import { After } from "./after.tsx";
import type { ReactNode } from "react";
import type { LineFact } from "./line-facts.tsx";
import { LineFold } from "./line-fold.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./stage-body.css";
import { SaysMore } from "./says-more.tsx";
import {
  StageAgain,
  type StageFold,
  StageOpener,
  StageTalk,
} from "./stage-list.tsx";
import { Tooltip } from "./tooltip.tsx";
import { StageName } from "./stage-name.tsx";

/** What became of the stage: as the rows of a stage list say it. */
export type BodyEnd = "done" | "fail" | "run" | "paused" | "wait" | "stopped";

const END_WORD = {
  done: "completed",
  fail: "failed",
  run: "running",
  paused: "paused",
  wait: "waits",
  stopped: "stopped",
} satisfies Record<BodyEnd, string>;

const TILE = {
  deliver: "send",
  update: "trigger",
  command: "terminal",
  wait: "clock",
} satisfies Record<string, RecordIconName>;

/** The chip of what the runtime does itself, with no agent. */
const RuntimeChip = (props: { readonly text?: string }) => (
  <span className="ofs-body-chip">
    <RecordIcon name="runtime" />
    {props.text ?? "runtime"}
  </span>
);

/** A stage the runtime worked itself: its tile, its name, the chip, and what became of it. */
export const RuntimeRow = (props: {
  readonly name: string;
  readonly words: ReactNode;
  readonly end: BodyEnd;
  readonly tile: keyof typeof TILE;
  /** What else is known of it, for the card of the row. */
  readonly facts?: readonly LineFact[] | undefined;
  /** Which visit of the stage it is, from 1. */
  readonly visit?: number | undefined;
  /** With it a press on the row opens and closes the stage. */
  readonly fold?: StageFold | undefined;
  /** The address of the conversation of a worker that had a part in it. */
  readonly talk?: string | undefined;
}) => {
  const { name, end, fold, talk, facts } = props;
  const named = (
    <>
      <span className="ofs-body-tile" data-tile={props.tile}>
        <RecordIcon name={TILE[props.tile]} />
      </span>
      <StageName id={name} className="ofs-body-name" />
    </>
  );
  return (
    <li
      className={
        fold === undefined ? "ofs-body-row" : "ofs-body-row ofs-stage-row"
      }
      data-end={end}
      data-folds={fold?.open}
    >
      {fold === undefined ? (
        named
      ) : (
        <StageOpener name={name} says={END_WORD[end]} fold={fold} facts={facts}>
          {named}
        </StageOpener>
      )}
      <StageAgain visit={props.visit} />
      <RuntimeChip />
      <SaysMore facts={fold === undefined ? facts : undefined}>
        <span className="ofs-body-words">{props.words}</span>
      </SaysMore>
      {end === "done" && <RecordIcon name="done" />}
      {end === "fail" && <RecordIcon name="cross" />}
      <span className="kit-spoken">: {END_WORD[end]}</span>
      {talk !== undefined && <StageTalk name={name} to={talk} />}
    </li>
  );
};

/** The steps of a stage, oldest first, on the rule under its tile. */
export const StageSteps = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <li className="ofs-body-steps">
    <ol aria-label={props.label}>{props.children}</ol>
  </li>
);

/** How a step ended: `live` is one under way, `skip` one that was not taken. */
export type StepEnd = "done" | "fail" | "live" | "skip";

const STEP_WORD = {
  done: "done",
  fail: "failed",
  live: "under way",
  skip: "not done",
} satisfies Record<StepEnd, string>;

/** One step: its mark, what it was, how long it took, and a line or more about it. */
export const StageStep = (props: {
  readonly end: StepEnd;
  readonly title: ReactNode;
  /** How long it took, or `live`; without it the step says no time. */
  readonly took?: string | undefined;
  readonly children?: ReactNode;
}) => (
  <li className="ofs-body-step" data-end={props.end}>
    <span className="ofs-body-mark">
      {props.end === "done" && <RecordIcon name="check" />}
      {props.end === "fail" && <RecordIcon name="cross" />}
      {props.end === "live" && <RecordIcon name="clock" />}
    </span>
    <div className="ofs-body-step-text">
      <div className="ofs-body-step-head">
        <span>
          {props.title}
          <span className="kit-spoken">: {STEP_WORD[props.end]}</span>
        </span>
        {props.took !== undefined && (
          <span className="ofs-body-took">{props.took}</span>
        )}
      </div>
      {props.children}
    </div>
  </li>
);

/** A line about a step, under its title. */
export const StepLine = (props: { readonly children: ReactNode }) => (
  <p className="ofs-body-line">{props.children}</p>
);

/** More about a step, which opens in place: its runs, one a line. */
export const StepMore = (props: {
  readonly text: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-body-more">
    <LineFold look="line" title={props.text}>
      <ul>{props.children}</ul>
    </LineFold>
  </div>
);

/** One run among the runs of a step. */
export const StepRun = (props: {
  readonly name: string;
  readonly text: string;
  readonly fail?: boolean;
}) => (
  <li data-fail={props.fail || undefined}>
    <b>{props.name}</b>
    <span>{props.text}</span>
  </li>
);

/** What a stage's body does not draw yet, in its place: switched off, and it says so. */
export const StepOff = (props: {
  readonly text: string;
  /** What it is about, read to who does not see where it stands. */
  readonly about: string;
  readonly look?: "link" | "pill";
}) => (
  <Tooltip text="Not built yet">
    <button
      type="button"
      className="ofs-body-off"
      data-look={props.look ?? "link"}
      aria-disabled="true"
    >
      {props.look === "pill" && <RecordIcon name="trigger" />}
      {props.text}
      {props.look !== "pill" && <RecordIcon name="more" />}
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);

/** A line beside the steps, with something that is not built in it: what a merge conflicted with. */
export const StageAside = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <li className="ofs-body-aside">
    <span>{props.label}</span>
    {props.children}
  </li>
);

/** A note after a stage's body: a rule of the runtime a reader should know here. */
export const StageNote = (props: {
  readonly icon: "lock" | "info" | "security" | "cross";
  readonly fail?: boolean;
  readonly children: ReactNode;
}) => (
  <li className="ofs-body-note" data-fail={props.fail || undefined}>
    <RecordIcon name={props.icon} />
    <span>{props.children}</span>
  </li>
);

/** Work that was sent back to a worker: to whom, why, and the files it is about. */
export const SentBack = (props: {
  readonly title: ReactNode;
  readonly text: ReactNode;
  readonly files: readonly string[];
  /** How many more files there are than are named. */
  readonly more?: number;
}) => (
  <li className="ofs-body-back">
    <RecordIcon name="back" />
    <div>
      <p className="ofs-body-back-title">{props.title}</p>
      <p className="ofs-body-back-text">{props.text}</p>
      {props.files.length > 0 && (
        <ul aria-label="The files in conflict">
          {props.files.map((file) => (
            <li key={file} title={file}>
              {file}
            </li>
          ))}
          {(props.more ?? 0) > 0 && <li>and {props.more} more</li>}
        </ul>
      )}
    </div>
  </li>
);

/** What a command left in the log: the way to it, and a line about it. */
export const StageLog = (props: {
  /** The way to the log: a link, or what stands in its place. */
  readonly way: ReactNode;
  readonly text: string;
}) => (
  <li className="ofs-body-log">
    <p>
      <RecordIcon name="more" />
      {props.way}
      <span>
        <After text={props.text} />
      </span>
    </p>
  </li>
);
