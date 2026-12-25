/**
 * The cards of a task's thread: a worker that ended its turn saying it cannot go on, and what
 * reopening a task that ended would run again. The runtime records neither yet; what `thread.tsx`
 * says of `live` holds here.
 */
import { Fragment } from "react";
import { Button } from "./button.tsx";
import "./stage-list.css";
import "./thread-cards.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import type { StageLook } from "./stage-list.tsx";
import { StageName } from "./stage-name.tsx";
import { stageName } from "./stage-words.ts";
import { Act, type Said, SaidText } from "./thread.tsx";

/** Each piece with a key of its own: where its words begin among all of them, and the words. */
function placed(pieces: readonly Said[]) {
  let begins = 0;
  return pieces.map((one, at) => {
    const words = one.map(({ text }) => text).join("");
    const key = `${begins}/${words}`;
    begins += words.length + 1;
    return { key, one, at };
  });
}

/** A worker that cannot go on: what it asks, what it assumed up to here, and what it changed. */
export const BlockedCard = (props: {
  readonly worker: string;
  readonly stage: string;
  /** Which visit of the stage: "visit 1". */
  readonly visit: string;
  readonly reason: Said;
  readonly assumptions: readonly string[];
  /** What it changed so far, each a few words: "3 files changed so far", a file, "checks not run yet". */
  readonly changed: readonly Said[];
}) => (
  <div
    role="group"
    className="ofs-blocked"
    aria-label={`${props.worker} cannot go on, at ${stageName(props.stage)}`}
  >
    <div className="ofs-blocked-head">
      <span className="ofs-blocked-tile">
        <RecordIcon name="warning" />
      </span>
      <h3 className="ofs-blocked-title">{props.worker} can't go on</h3>
      <span>
        at <StageName id={props.stage} /> · {props.visit}
      </span>
      <span className="ofs-blocked-rule">
        Doesn't use an attempt · once per visit
      </span>
    </div>
    <div className="ofs-blocked-body">
      <div>
        <p className="ofs-thread-label">Reason</p>
        <p className="ofs-blocked-reason">
          <SaidText said={props.reason} />
        </p>
      </div>
      {props.assumptions.length > 0 && (
        <div className="ofs-blocked-assumed">
          <p className="ofs-thread-label">Assumptions so far</p>
          <ul>
            {props.assumptions.map((one) => (
              <li key={one}>{one}</li>
            ))}
          </ul>
        </div>
      )}
      {props.changed.length > 0 && (
        <p className="ofs-blocked-files">
          {placed(props.changed).map(({ key, one, at }) => (
            <Fragment key={key}>
              {at > 0 && <span aria-hidden="true">·</span>}
              <span>
                {at === 0 && <RecordIcon name="file" />}
                <SaidText said={one} />
              </span>
            </Fragment>
          ))}
        </p>
      )}
    </div>
  </div>
);

/** A stage or a gate that runs again. */
export interface ReopenStep {
  readonly name: string;
  /** A gate has the tile of something that waits on a person. */
  readonly gate?: boolean;
  readonly look?: StageLook | undefined;
  readonly words: string;
}

/** What reopening a task that ended does, before a person says yes. */
export const ReopenCard = (props: {
  /** The stage whose worker gets the message. */
  readonly stage: string;
  readonly look?: StageLook | undefined;
  readonly words: Said;
  readonly runs: readonly ReopenStep[];
  readonly kept: readonly {
    readonly icon: RecordIconName;
    readonly label: string;
    readonly value: string;
  }[];
  /** What it uses up, at the foot: "Uses a new visit: implement 2 of 4." */
  readonly uses: Said;
  readonly live?: boolean | undefined;
}) => (
  <div
    role="group"
    className="ofs-reopen"
    aria-label={`Reopen the task at ${stageName(props.stage)}`}
  >
    <div className="ofs-reopen-head">
      <span className="ofs-stage-tile" data-hue={props.look?.hue ?? "neutral"}>
        <RecordIcon name={props.look?.icon ?? "stage"} />
      </span>
      <div>
        <h3 className="ofs-reopen-title">
          This reopens the task at <StageName id={props.stage} />
        </h3>
        <p className="ofs-reopen-words">
          <SaidText said={props.words} />
        </p>
      </div>
    </div>
    <div className="ofs-reopen-columns">
      <div>
        <p className="ofs-thread-label">Runs again</p>
        <ol className="ofs-reopen-list">
          {props.runs.map((step) => (
            <li key={step.name}>
              <span
                className="ofs-stage-tile"
                data-hue={step.look?.hue ?? "neutral"}
                data-gate={step.gate === true ? "" : undefined}
              >
                <RecordIcon
                  name={
                    step.gate === true ? "hand" : (step.look?.icon ?? "stage")
                  }
                />
              </span>
              <span className="ofs-reopen-name" title={step.name}>
                {step.gate === true ? step.name : stageName(step.name)}
              </span>
              <span title={step.words}>{step.words}</span>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <p className="ofs-thread-label">Kept</p>
        <ul className="ofs-reopen-list ofs-reopen-kept">
          {props.kept.map(({ icon, label, value }) => (
            <li key={label}>
              <RecordIcon name={icon} />
              <span>{label}</span>
              <span title={value}>{value}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
    <div className="ofs-reopen-foot">
      <p>
        <SaidText said={props.uses} />
      </p>
      <Act live={props.live === true}>
        <Button>Cancel</Button>
      </Act>
      <Act live={props.live === true}>
        <Button look="primary">Reopen and send</Button>
      </Act>
    </div>
  </div>
);

/** The task after a person said yes: that it runs again, and where. */
export const ReopenedLine = (props: {
  readonly stage: string;
  readonly words: string;
}) => (
  <p className="ofs-reopened">
    <span className="ofs-reopened-dot" />
    <strong>
      Reopened at <StageName id={props.stage} />
    </strong>
    <span>{props.words}</span>
  </p>
);
