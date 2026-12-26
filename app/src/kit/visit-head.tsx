/**
 * The page of one visit of a stage, in place of the page of its record: the way back to the record,
 * and the stage's tile and name with its state in words; and beside the page, the visits of the
 * record in their order, each a link to its own page.
 */
import type { ReactNode } from "react";
import { RecordIcon } from "./record-icon.tsx";
import type { StageLook } from "./stage-list.tsx";
import { stageName } from "./stage-words.ts";
import "./visit-head.css";

/** A stage's tile: its icon on its hue. `size` is where it stands: by the name, or in a list. */
const VisitTile = (props: {
  readonly look?: StageLook | undefined;
  readonly size: "name" | "list";
}) => (
  <span
    className="ofs-visit-tile"
    data-size={props.size}
    data-hue={props.look?.hue ?? "neutral"}
  >
    <RecordIcon name={props.look?.icon ?? "stage"} />
  </span>
);

/** What is under the name, one under the other: the cards of the visit. */
export const VisitMain = (props: { readonly children: ReactNode }) => (
  <div className="ofs-visit-main">{props.children}</div>
);

/** How a visit ended, for the mark at the end of its row. */
export type VisitEnd = "done" | "fail" | "run" | "none";

export interface VisitStep {
  readonly id: string;
  readonly name: string;
  /** Said after the name where the stage is close to its limit of visits: `visit 3`. */
  readonly again?: string | undefined;
  readonly look?: StageLook | undefined;
  readonly end: VisitEnd;
  readonly to: string;
  /** The visit that is open. */
  readonly here: boolean;
}

const END_WORD = {
  done: "completed",
  fail: "failed",
  run: "running",
  none: "",
} satisfies Record<VisitEnd, string>;

/** How a visit ended or that it runs, as a mark; in a list, where no word stands beside it, it `says` it. */
const EndMark = (props: {
  readonly end: VisitEnd;
  readonly says?: boolean;
}) => (
  <span className="ofs-visit-end" data-end={props.end}>
    {props.end === "done" && (
      <RecordIcon name={props.says === true ? "check" : "done"} />
    )}
    {props.end === "fail" && (
      <RecordIcon name={props.says === true ? "cross" : "wrong"} />
    )}
    {props.end === "run" && <span className="ofs-visit-live" />}
    {props.says === true && props.end !== "none" && (
      <span className="kit-spoken">: {END_WORD[props.end]}</span>
    )}
  </span>
);

export function VisitHead(props: {
  readonly back: { readonly text: string; readonly to: string };
  readonly name: string;
  readonly look?: StageLook | undefined;
  /** How the visit stands, in words that say it by themselves: `Completed in 21m 5s`. */
  readonly state: string;
  /** What that state means, as its title, where its word does not say it. */
  readonly detail?: string | undefined;
  readonly end: VisitEnd;
}) {
  const { back, name } = props;
  return (
    <header className="ofs-visit-head">
      <a className="ofs-visit-back" href={back.to} title={back.text}>
        <RecordIcon name="back" />
        <span>{back.text}</span>
      </a>
      <div className="ofs-visit-name">
        <VisitTile look={props.look} size="name" />
        <h1 title={name}>{stageName(name)}</h1>
        <span className="ofs-visit-state" title={props.detail}>
          {props.state}
          <EndMark end={props.end} />
        </span>
      </div>
    </header>
  );
}

/** The visits of the record in their order, the open one marked. */
export const VisitStages = (props: {
  readonly title: string;
  readonly steps: readonly VisitStep[];
}) => (
  <nav className="ofs-visit-stages" aria-label={props.title}>
    <h2 className="ofs-visit-stages-title">{props.title}</h2>
    <ol>
      {props.steps.map((step) => (
        <li key={step.id}>
          <a
            href={step.to}
            aria-current={step.here ? "page" : undefined}
            title={step.name}
          >
            <VisitTile look={step.look} size="list" />
            <code>{stageName(step.name)}</code>
            {step.again !== undefined && (
              <span className="ofs-visit-again">{step.again}</span>
            )}
            <EndMark end={step.end} says />
          </a>
        </li>
      ))}
    </ol>
  </nav>
);
