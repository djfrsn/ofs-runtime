/**
 * A review among what happened to a task: the line over each round of it, the card of what the
 * reviewer found with a row for each finding and each criterion, the line of what decided where
 * the task went, and the place of what the reviewer was shown.
 */
import type { ReactNode } from "react";
import { AgentText } from "./agent-text.tsx";
import { RecordIcon } from "./record-icon.tsx";
import "./review-round.css";
import { Tooltip } from "./tooltip.tsx";

/** The line over a round: which it is, and when it began. */
export const RoundLine = (props: {
  readonly text: string;
  readonly when: string;
}) => (
  <li className="ofs-round-line">
    <b>{props.text}</b>
    <span>{props.when}</span>
    <span aria-hidden="true" />
  </li>
);

/** What a review came to, as a card: who reviewed, the verdict, and what it found. */
export const ReviewCard = (props: {
  /** Who reviewed: the adapter and the model. */
  readonly source: string;
  readonly title: string;
  readonly verdict?:
    | { readonly text: string; readonly tone: "ok" | "fail" }
    | undefined;
  /** At the end of the head: how much it found, and where it was posted. */
  readonly beside: ReactNode;
  readonly children?: ReactNode;
}) => (
  <li className="ofs-round-card">
    <div className="ofs-round-head">
      <span className="ofs-round-source">
        <RecordIcon name="eye" />
        {props.source}
      </span>
      <span>{props.title}</span>
      {props.verdict !== undefined && (
        <span className="ofs-round-verdict" data-tone={props.verdict.tone}>
          {props.verdict.text}
        </span>
      )}
      <span className="ofs-round-beside">{props.beside}</span>
    </div>
    {props.children}
  </li>
);

/** A line of the card under its head: the risk tier, why the review was skipped. */
export const ReviewLine = (props: { readonly children: ReactNode }) => (
  <p className="ofs-round-text">{props.children}</p>
);

/** One finding: the reviewer's mark, the place in the code, how grave it is, and its words. */
export const ReviewFinding = (props: {
  readonly by: string;
  readonly at: string;
  readonly severity: string;
  readonly blocks?: string | undefined;
  /** What the reviewer wrote, as Markdown. */
  readonly text: ReactNode;
}) => (
  <div className="ofs-round-finding">
    <span className="ofs-round-mark">
      <RecordIcon name="eye" />
    </span>
    <div>
      <p>
        <b>{props.by}</b>
        <span>on</span>
        <code>{props.at}</code>
        <span className="ofs-round-severity">{props.severity}</span>
        {props.blocks !== undefined && <span>{props.blocks}</span>}
      </p>
      <blockquote>
        <AgentText>{props.text}</AgentText>
      </blockquote>
    </div>
  </div>
);

/** The criteria the review was held against: each met or not, with the evidence it gave. */
export const ReviewCriteria = (props: {
  readonly text: string;
  readonly rows: readonly {
    readonly id: string;
    readonly met: boolean;
    readonly evidence: ReactNode;
  }[];
}) => (
  <details className="ofs-round-criteria">
    <summary>
      {props.text}
      <RecordIcon name="unfold" />
    </summary>
    <ul>
      {props.rows.map((row) => (
        <li key={row.id} data-met={row.met}>
          <RecordIcon name={row.met ? "check" : "cross"} />
          <code>{row.id}</code>
          <span className="kit-spoken">
            {row.met ? ": met." : ": not met."}
          </span>
          <AgentText>{row.evidence}</AgentText>
        </li>
      ))}
    </ul>
  </details>
);

/** What decided where the task went on: a value of the stage's output. */
export const DecidedLine = (props: {
  readonly text: string;
  readonly code: string;
  readonly more?: string | undefined;
}) => (
  <li className="ofs-round-decided">
    <span>
      <RecordIcon name="trigger" />
      {props.text} · <code>{props.code}</code>
      {props.more !== undefined && ` · ${props.more}`}
    </span>
  </li>
);

/** The place of what the reviewer was shown, which the control room does not read yet. */
export const ReviewSeen = (props: {
  readonly title: string;
  readonly tabs: readonly string[];
  readonly text: string;
}) => (
  <li className="ofs-round-seen">
    <div className="ofs-round-seen-head">
      <b>{props.title}</b>
      <span className="ofs-round-seen-tabs">
        {props.tabs.map((tab) => (
          <Tooltip key={tab} text="Not built yet">
            <button type="button" aria-disabled="true">
              {tab}
              <span className="kit-spoken">: {props.title}</span>
            </button>
          </Tooltip>
        ))}
      </span>
    </div>
    <p>{props.text}</p>
  </li>
);
