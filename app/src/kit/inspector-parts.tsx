/**
 * The cards and rows of the panel beside a canvas, as the design's boards draw them: a note in a
 * grey card, figures side by side, the two ends of a transition, a rule, a numbered way, and what
 * a gate is. Each says one thing about what is chosen.
 */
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

/** A small label in capitals over what it names. */
export const Overline = (props: { readonly children: ReactNode }) => (
  <div className="kit-overline">{props.children}</div>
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

/** One end of a transition: where it starts or where it leads, with how many tasks were there. */
export const WayCard = (props: {
  readonly label: string;
  readonly tile: ReactNode;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  /** Where it stands: "in Work". */
  readonly where?: ReactNode;
  readonly count?: string | undefined;
  readonly onPick?: (() => void) | undefined;
}) => (
  <div className="kit-way-card">
    <Overline>{props.label}</Overline>
    <div className="kit-way-line">
      {props.tile}
      {props.onPick === undefined ? (
        <span className="kit-way-name" title={props.known}>
          {props.name}
        </span>
      ) : (
        <button
          type="button"
          className="kit-way-name"
          title={props.known}
          onClick={props.onPick}
        >
          {props.name}
        </button>
      )}
      {props.where !== undefined && (
        <span className="kit-way-where">{props.where}</span>
      )}
      {props.count !== undefined && (
        <span className="kit-way-count">{props.count}</span>
      )}
    </div>
  </div>
);

/** The arrow between the two ends of a transition. */
export const WayArrow = () => (
  <div className="kit-way-arrow" aria-hidden="true">
    <Icon name="down" size="small" />
  </div>
);

/** The rule of a transition as it is written, on a quiet ground, and a line about it. */
export const RuleCard = (props: {
  readonly label: string;
  readonly rule: string;
  readonly note?: string | undefined;
}) => (
  <div className="kit-way-card">
    <Overline>{props.label}</Overline>
    <div className="kit-rule">
      <Icon name="transition" />
      <span>{props.rule}</span>
    </div>
    {props.note !== undefined && <p className="kit-rule-note">{props.note}</p>}
  </div>
);

/** One of the ways out of a stage, with its place in the order they are tried in. */
export const Step = (props: {
  readonly number: number;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly note?: string | undefined;
  /** It is the one the panel shows. */
  readonly current?: boolean;
  readonly onPick: () => void;
}) => (
  <button
    type="button"
    className="kit-step"
    aria-current={props.current === true ? "true" : undefined}
    onClick={props.onPick}
  >
    <span className="kit-step-number">{props.number}</span>
    <span className="kit-step-words">
      <span className="kit-step-name" title={props.known}>
        {props.name}
      </span>
      {props.note !== undefined && props.note !== "" && (
        <span className="kit-step-note">{props.note}</span>
      )}
    </span>
    {props.current === true ? (
      <span className="kit-step-tag">Viewing</span>
    ) : (
      <Icon name="next" size="small" />
    )}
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
          <Chip key={chip}>{chip}</Chip>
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
