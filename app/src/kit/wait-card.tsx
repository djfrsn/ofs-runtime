/**
 * A stage that waits to run its command again, as a card among what happened: what it waits for,
 * when its next run is due and when the waiting ends, the runs so far, the last of them, and the
 * places of what the control room cannot say or do about a wait yet.
 */
import type { ReactNode } from "react";
import { RecordIcon } from "./record-icon.tsx";
import { StageAgain } from "./stage-list.tsx";
import { StageName } from "./stage-name.tsx";
import { stageName } from "./stage-words.ts";
import { Tooltip } from "./tooltip.tsx";
import "./wait-card.css";

export const WaitCard = (props: {
  readonly name: string;
  /** Which visit of the stage it is, from 1. */
  readonly visit?: number | undefined;
  /** What works it: `runtime`. */
  readonly chip: string;
  /** Its state and since when, at the end of its head. */
  readonly state: ReactNode;
  readonly children: ReactNode;
}) => (
  <li className="ofs-wait">
    <div
      role="group"
      aria-label={`A stage that waits: ${stageName(props.name)}`}
    >
      <div className="ofs-wait-head">
        <span className="ofs-wait-head-tile">
          <RecordIcon name="clock" />
        </span>
        <StageName id={props.name} />
        <StageAgain visit={props.visit} />
        <span className="ofs-wait-kind">{props.chip}</span>
        <span className="ofs-wait-state">
          <span className="ofs-wait-dot kit-live" data-state="run" />
          {props.state}
        </span>
      </div>
      <div className="ofs-wait-body">{props.children}</div>
    </div>
  </li>
);

/** What it waits for, in the command's own words, and what the runtime does about it. */
export const WaitLead = (props: {
  readonly note?: string | undefined;
  readonly children: ReactNode;
}) => (
  <div className="ofs-wait-lead">
    {props.note !== undefined && <p className="ofs-wait-note">{props.note}</p>}
    <p>{props.children}</p>
  </div>
);

export const WaitTiles = (props: { readonly children: ReactNode }) => (
  <div className="ofs-wait-tiles">{props.children}</div>
);

/** One of the tiles: its label, a value that may count down, and what stands under it. */
export const WaitTile = (props: {
  readonly label: string;
  readonly value: ReactNode;
  /** After the value, smaller: `of 9`. */
  readonly of?: string | undefined;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-wait-tile">
    <p>{props.label}</p>
    <p className="ofs-wait-value">
      {props.value}
      {props.of !== undefined && <span> {props.of}</span>}
    </p>
    {props.children}
  </div>
);

/** How much of the time before the waiting ends is used. */
export const WaitBar = (props: {
  readonly label: string;
  readonly done: number;
  readonly total: number;
}) => (
  <progress
    className="ofs-wait-bar"
    aria-label={props.label}
    max={props.total}
    value={Math.max(0, Math.min(props.done, props.total))}
  />
);

/** The runs so far as a strip, oldest first, and the place of the next one. */
export const WaitRuns = (props: {
  readonly title: string;
  readonly note: string;
  /** In words, for who does not see the strip. */
  readonly label: string;
  readonly runs: readonly { readonly title: string; readonly fail?: boolean }[];
  readonly first?: string | undefined;
  readonly last?: string | undefined;
  readonly next: string;
}) => (
  <div className="ofs-wait-runs">
    <p>
      <b>{props.title}</b>
      <span>{props.note}</span>
    </p>
    <div className="ofs-wait-strip">
      <div role="img" aria-label={props.label}>
        {props.runs.map((run) => (
          <span
            key={run.title}
            title={run.title}
            data-fail={run.fail || undefined}
          />
        ))}
        <span title={props.next} data-next="true" />
      </div>
      <p>
        <span>{props.first}</span>
        <span>{props.last}</span>
        <span>next</span>
      </p>
    </div>
  </div>
);

/** The last run: when it was, and what it said as chips. */
export const WaitLast = (props: {
  readonly title: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-wait-last">
    <p>{props.title}</p>
    <div>{props.children}</div>
  </div>
);

/** One thing the last run said. `off` is the place of what is not read yet. */
export const WaitChip = (props: {
  readonly text: string;
  readonly end: "done" | "wait" | "fail" | "off";
}) =>
  props.end === "off" ? (
    <Tooltip text="Not built yet">
      <span
        className="ofs-wait-chip"
        data-end="off"
        tabIndex={0}
        aria-disabled="true"
      >
        <span />
        {props.text}
      </span>
    </Tooltip>
  ) : (
    <span className="ofs-wait-chip" data-end={props.end}>
      {props.end === "done" && <RecordIcon name="check" />}
      {props.end === "fail" && <RecordIcon name="cross" />}
      {props.end === "wait" && <span />}
      {props.text}
    </span>
  );

/** What follows from each end of the waiting: a row each, or the place of the rows. */
export const WaitOutcomes = (props: {
  readonly rows: readonly {
    readonly when: string;
    readonly goes: ReactNode;
    readonly off?: boolean;
  }[];
}) => (
  <dl className="ofs-wait-outcomes">
    {props.rows.map((row) => (
      <div key={row.when} data-off={row.off || undefined}>
        <dt>{row.when}</dt>
        {row.off ? (
          <dd>
            <Tooltip text="Not built yet">
              <span tabIndex={0} aria-disabled="true">
                {row.goes}
              </span>
            </Tooltip>
          </dd>
        ) : (
          <dd>{row.goes}</dd>
        )}
      </div>
    ))}
  </dl>
);

export const WaitNote = (props: { readonly children: ReactNode }) => (
  <p className="ofs-wait-info">
    <RecordIcon name="info" />
    <span>{props.children}</span>
  </p>
);

/** The foot: what the waiting costs, and what a person will be able to do about it. */
export const WaitFoot = (props: {
  readonly text: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-wait-foot">
    <span>{props.text}</span>
    {props.children}
  </div>
);

/** A button of the foot that cannot be worked yet. */
export const WaitOff = (props: {
  readonly text: string;
  readonly about: string;
  readonly look: "quiet" | "plain";
}) => (
  <Tooltip text="Not built yet">
    <button
      type="button"
      className="ofs-wait-off"
      data-look={props.look}
      aria-disabled="true"
    >
      {props.look === "plain" && <RecordIcon name="clock" />}
      {props.text}
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);
