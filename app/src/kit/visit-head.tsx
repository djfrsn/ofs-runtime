/**
 * The page of one visit of a stage, in place of the page of its record: the way back to the record,
 * the stage's tile and name with its state, one line of what it did and one of what it took; and
 * beside the page, the visits of the record in their order, each a link to its own page.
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

export function VisitHead(props: {
  readonly back: { readonly text: string; readonly to: string };
  readonly name: string;
  readonly look?: StageLook | undefined;
  /** The state of the visit, as a pill. */
  readonly state: ReactNode;
  /** Which visit of the stage it is, where that is worth saying: `visit 3 of 4`. */
  readonly of?: string | undefined;
  /** What the visit did, in a line; none where its log does not say. */
  readonly summary?: string | undefined;
  /** The worker's name, before what it ran on and what it took. */
  readonly worker?: string | undefined;
  readonly facts: readonly string[];
}) {
  const { back, name, worker, facts } = props;
  return (
    <header className="ofs-visit-head">
      <a className="ofs-visit-back" href={back.to} title={back.text}>
        <RecordIcon name="back" />
        <span>{back.text}</span>
      </a>
      <div className="ofs-visit-name">
        <VisitTile look={props.look} size="name" />
        <h1 title={name}>{stageName(name)}</h1>
        {props.state}
        {props.of !== undefined && (
          <span className="ofs-visit-of">{props.of}</span>
        )}
      </div>
      {props.summary !== undefined && (
        <p className="ofs-visit-summary">{props.summary}</p>
      )}
      <p className="ofs-visit-facts">
        {facts.map((fact, at) => (
          <span key={fact}>
            {at === 0 && worker !== undefined && <code>{worker}</code>}
            {at === 0 && worker !== undefined ? ` ${fact}` : fact}
          </span>
        ))}
      </p>
    </header>
  );
}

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
            <span className="ofs-visit-end" data-end={step.end}>
              {step.end === "done" && <RecordIcon name="check" />}
              {step.end === "fail" && <RecordIcon name="cross" />}
              {step.end === "run" && <span className="ofs-visit-live" />}
              {step.end !== "none" && (
                <span className="kit-spoken">: {END_WORD[step.end]}</span>
              )}
            </span>
          </a>
        </li>
      ))}
    </ol>
  </nav>
);
