/**
 * The cards and rows of the panel beside a canvas, as the design's boards draw them: a note in a
 * grey card, figures side by side, a way to another stage, a numbered way, and what a gate is. Each says one thing about what is chosen.
 */
import { ModelWords } from "./agent-mark.tsx";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./inspector-parts.css";

/** A sentence about the whole panel, in a quiet card with an icon before it. */
export const InfoNote = (props: {
  readonly icon?: IconName;
  readonly children: ReactNode;
}) => (
  <div className="kit-info-note">
    <Icon name={props.icon ?? "info"} />
    <p>{props.children}</p>
  </div>
);

/** A small label over what it names. */
export const Overline = (props: { readonly children: ReactNode }) => (
  <div className="kit-overline">{props.children}</div>
);

/** A part of the panel under its label: rows, one under the other. */
export const Part = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <section className="kit-part" aria-label={props.label}>
    <Overline>{props.label}</Overline>
    {props.children}
  </section>
);

export interface Stat {
  readonly label: string;
  /** Absent: the control room cannot say it yet, and the card is off. */
  readonly value?: string | undefined;
  readonly note?: string | undefined;
}

/** Figures side by side, each in a card: a label, the figure, and a quiet line. */
export const Stats = (props: { readonly items: readonly Stat[] }) => (
  <div className="kit-stats">
    {props.items.map((item) =>
      item.value === undefined ? (
        <Tooltip key={item.label} text="Not built yet">
          <div
            className="kit-stat"
            role="group"
            aria-disabled="true"
            aria-label={`${item.label}: not built yet`}
            tabIndex={0}
          >
            <span className="kit-stat-label">{item.label}</span>
            <span className="kit-stat-value" aria-hidden="true">
              –
            </span>
          </div>
        </Tooltip>
      ) : (
        <div key={item.label} className="kit-stat">
          <span className="kit-stat-label">{item.label}</span>
          <span className="kit-stat-value">{item.value}</span>
          {item.note !== undefined && (
            <span className="kit-stat-note">{item.note}</span>
          )}
        </div>
      ),
    )}
  </div>
);

/**
 * One way that leaves a stage or comes to it: where it leads, and under that its condition, whole.
 * Pointing at it, or the focus on it, is told, so that the drawing can show which line it is.
 */
export const WayRow = (props: {
  readonly icon: "on" | "ahead" | "return";
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly note: string;
  readonly onPoint: (on: boolean) => void;
  readonly onPick: () => void;
}) => (
  <button
    type="button"
    className="kit-step"
    onClick={props.onPick}
    onPointerEnter={() => props.onPoint(true)}
    onPointerLeave={() => props.onPoint(false)}
    onFocus={() => props.onPoint(true)}
    onBlur={() => props.onPoint(false)}
  >
    <Icon name={props.icon} />
    <span className="kit-step-words">
      <span className="kit-step-name" title={props.known}>
        {props.name}
      </span>
      <span className="kit-step-note">{props.note}</span>
    </span>
  </button>
);

/** What a person can answer: a small label over the answers, each as it is written. */
export const Answers = (props: {
  readonly title: string;
  readonly answers: readonly string[];
}) => (
  <div className="kit-answers">
    <div className="kit-answers-title">{props.title}</div>
    {props.answers.length > 0 && (
      <div className="kit-worker-chips">
        {props.answers.map((answer) => (
          <code key={answer} className="kit-answer">
            {answer}
          </code>
        ))}
      </div>
    )}
  </div>
);

/** One of the ways out of a stage, with its place in the order they are tried in. */
export const Step = (props: {
  readonly number: number;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly note?: string | undefined;
  readonly onPick: () => void;
}) => (
  <button type="button" className="kit-step" onClick={props.onPick}>
    <span className="kit-step-number">{props.number}</span>
    <span className="kit-step-words">
      <span className="kit-step-name" title={props.known}>
        {props.name}
      </span>
      {props.note !== undefined && props.note !== "" && (
        <span className="kit-step-note">{props.note}</span>
      )}
    </span>
    <Icon name="next" size="small" />
  </button>
);

/** What a gate is, or that a task waits at it: a card in the yellow of what waits on a person. */
export const Callout = (props: {
  /** `gate` says what the thing is; `waiting` that something waits here now, and has an edge. */
  readonly tone: "gate" | "waiting";
  readonly icon?: IconName;
  readonly title: string;
  readonly text: string;
  /** At its end: a word about it, or where it leads. */
  readonly end?: ReactNode;
}) => (
  <div className="kit-callout" data-tone={props.tone}>
    {props.icon === undefined ? (
      <span className="kit-callout-mark" aria-hidden="true" />
    ) : (
      <span className="kit-callout-tile" aria-hidden="true">
        <Icon name={props.icon} />
      </span>
    )}
    <div className="kit-callout-words">
      <div className="kit-callout-title">{props.title}</div>
      <div className="kit-callout-text">{props.text}</div>
    </div>
    {props.end}
  </div>
);

/** A word in a small pill: what kind a thing is. */
export const Chip = (props: {
  readonly children: ReactNode;
  readonly tone?: "plain" | "warn";
}) => (
  <span className="kit-panel-chip" data-tone={props.tone ?? "plain"}>
    {props.children}
  </span>
);

/** The worker of a stage: its name by a dark tile, what it is for, and how it runs. */
export const WorkerCard = (props: {
  readonly name: string;
  readonly note?: string | undefined;
  readonly chips: readonly string[];
}) => (
  <div className="kit-worker-card">
    <div className="kit-worker-line">
      <span className="kit-worker-tile" aria-hidden="true">
        <Icon name="worker" />
      </span>
      <span className="kit-worker-name" title={props.name}>
        {props.name}
      </span>
    </div>
    {props.note !== undefined && props.note !== "" && (
      <p className="kit-worker-note">{props.note}</p>
    )}
    {props.chips.length > 0 && (
      <div className="kit-worker-chips">
        {props.chips.map((chip) => (
          <Chip key={chip}>
            <ModelWords text={chip} />
          </Chip>
        ))}
      </div>
    )}
  </div>
);

/** At the end of a row: how many wait on a person there, and that the row leads on. */
export const RowEnd = (props: { readonly waiting?: number | undefined }) => (
  <>
    {props.waiting !== undefined && props.waiting > 0 && (
      <span className="kit-pick-waiting">{props.waiting} waiting</span>
    )}
    <Icon name="next" size="small" />
  </>
);

/** At the end of a callout: where to go about it. */
export const CalloutLink = (props: {
  readonly href: string;
  readonly children: ReactNode;
}) => (
  <a className="kit-callout-go" href={props.href}>
    {props.children}
    <Icon name="next" size="small" />
  </a>
);
