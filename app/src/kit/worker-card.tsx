/**
 * One worker's page: its head with the pills under its name, and what its cards hold: how it is
 * set up, the rules, what a person wrote for it, its stages, its figures and its tasks.
 */
import type { ReactNode } from "react";
import type { Hue } from "./diagram.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { StageTile } from "./inspector.tsx";
import { type RowMark, RowStateMark } from "./row-mark.tsx";
import { type Titled, TitleLink } from "./title.tsx";
import { Tooltip } from "./tooltip.tsx";
import { WorkerIcon, type WorkerLook } from "./worker-icon.tsx";
import "./page-head.css";
import "./worker-card.css";
import { stageName } from "./stage-words.ts";

const NOT_BUILT = "Not built yet";

/** The head of one worker's page: its icon, its name, what it is for, and the pills under them. */
export const WorkerHead = (props: {
  /** The list it is one of: the way back to it, over the name. */
  readonly back?: { readonly text: string; readonly to: string };
  readonly look: WorkerLook;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string;
  readonly about?: string | undefined;
  readonly action?: ReactNode;
  /** The pills under the name: where it is from, its file, whether it is valid. */
  readonly children?: ReactNode;
}) => (
  <div className="kit-worker-head">
    {props.back !== undefined && (
      <a className="kit-page-back" href={props.back.to}>
        <Icon name="back" size="small" />
        {props.back.text}
      </a>
    )}
    <div className="kit-worker-head-top">
      <div className="kit-worker-head-lead">
        <WorkerIcon look={props.look} size={48} />
        <div className="kit-worker-words">
          <h1
            className="kit-worker-head-name"
            title={props.known ?? props.name}
          >
            {props.name}
          </h1>
          {props.about !== undefined && props.about !== "" && (
            <p className="kit-worker-head-about">{props.about}</p>
          )}
        </div>
      </div>
      {props.action !== undefined && (
        <div className="kit-worker-head-action">{props.action}</div>
      )}
    </div>
    {props.children !== undefined && (
      <div className="kit-worker-pills">{props.children}</div>
    )}
  </div>
);

/** A pill under a worker's name. */
export const WorkerPill = (props: {
  readonly text: string;
  /** An identifier. */
  readonly mono?: boolean;
  readonly tone?: "fill" | "ok" | "warn" | "fail" | undefined;
  /** What the identifier is, for who hears it alone. */
  readonly about?: string;
}) => (
  <span
    className="kit-worker-pill"
    data-mono={props.mono}
    data-tone={props.tone}
  >
    {props.about !== undefined && (
      <span className="kit-spoken">{props.about}: </span>
    )}
    {props.text}
  </span>
);

/** The cards of one worker in two columns, which go under one another where there is no room. */
export const WorkerColumns = (props: {
  readonly side: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="kit-worker-columns">
    <div className="kit-worker-column">{props.children}</div>
    <div className="kit-worker-column" data-side="true">
      {props.side}
    </div>
  </div>
);

export interface ConfigRow {
  readonly label: string;
  readonly value: ReactNode;
}

/** How a worker is set up: a label and its value in each row. */
export const ConfigRows = (props: { readonly rows: readonly ConfigRow[] }) => (
  <dl className="kit-worker-config">
    {props.rows.map((row) => (
      <div key={row.label} className="kit-worker-config-row">
        <dt>{row.label}</dt>
        <dd>{row.value}</dd>
      </div>
    ))}
  </dl>
);

/** What is said in passing after a value of the set-up. */
export const ConfigNote = (props: { readonly text: string }) => (
  <span className="kit-worker-config-note">{props.text}</span>
);

/** What is allowed and what is refused: a line of chips for each. */
export const RuleLines = (props: { readonly children: ReactNode }) => (
  <div className="kit-worker-rules">{props.children}</div>
);

export const RuleLine = (props: {
  readonly label: string;
  readonly tone: "allow" | "deny";
  readonly rules: readonly string[];
  /** What the line says when it has no rule. */
  readonly none: string;
}) => (
  <div className="kit-worker-rule" data-tone={props.tone}>
    <span className="kit-worker-rule-label">{props.label}</span>
    {props.rules.length === 0 ? (
      <span className="kit-worker-rule-none">{props.none}</span>
    ) : (
      <ul className="kit-worker-rule-chips" aria-label={props.label}>
        {props.rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
    )}
  </div>
);

/** Text a person wrote for a worker, drawn by what is given: Markdown without markup of its own. */
export const WorkerWritten = (props: { readonly children: ReactNode }) => (
  <div className="kit-worker-written">{props.children}</div>
);

export interface StaffedRow {
  readonly name: string;
  readonly icon: IconName;
  readonly hue: Hue;
  readonly about?: string | undefined;
  /** The stage in the blueprint. */
  readonly to: string;
}

/** The stages a worker is on, a row each, with the way to the stage in the blueprint. */
export const StaffedRows = (props: {
  readonly label: string;
  readonly rows: readonly StaffedRow[];
}) => (
  <ul className="kit-worker-staffed" aria-label={props.label}>
    {props.rows.map((row) => (
      <li key={row.name}>
        <StageTile icon={row.icon} hue={row.hue} small />
        <span className="kit-worker-staffed-name" title={row.name}>
          {stageName(row.name)}
        </span>
        <span className="kit-worker-staffed-about" title={row.about}>
          {row.about}
        </span>
        <a className="kit-worker-staffed-link" href={row.to}>
          Open in blueprint
          <span className="kit-spoken">: {stageName(row.name)}</span>
          <Icon name="outside" size="micro" />
        </a>
      </li>
    ))}
  </ul>
);

export interface Figure {
  readonly label: string;
  /** The number as it is read; absent for a figure nothing fills yet, which is off. */
  readonly value?: string | undefined;
  /** What the number is of, small after it. */
  readonly unit?: string | undefined;
  readonly note: string;
}

/** A few numbers about one worker, a tile each. A figure without a value is not built, and off. */
export const Figures = (props: { readonly figures: readonly Figure[] }) => (
  <div className="kit-worker-figures">
    {props.figures.map((figure) => {
      const off = figure.value === undefined;
      const tile = (
        <div
          key={figure.label}
          className="kit-worker-figure"
          data-off={off || undefined}
          aria-disabled={off || undefined}
          // A tile that is off is reached by the keyboard, for its tooltip.
          tabIndex={off ? 0 : undefined}
        >
          <span className="kit-worker-figure-label">{figure.label}</span>
          <span className="kit-worker-figure-value">
            {figure.value ?? "–"}
            {figure.unit !== undefined && !off && <small>{figure.unit}</small>}
          </span>
          <span className="kit-worker-figure-note">
            {off ? NOT_BUILT : figure.note}
          </span>
        </div>
      );
      return off ? (
        <Tooltip key={figure.label} text={NOT_BUILT}>
          {tile}
        </Tooltip>
      ) : (
        tile
      );
    })}
  </div>
);

export interface WorkerTask {
  readonly id: string;
  readonly to: string;
  readonly title: Titled;
  /** The mark the list of tasks has for it. */
  readonly mark: RowMark;
  /** The state in a word, for who does not see the mark. */
  readonly word: string;
  readonly stage?: string | undefined;
  readonly cost: string;
  readonly age: string;
}

/** Tasks in a card, a row each: the mark of its state, its name, where it stands, cost and age. */
export const WorkerTasks = (props: {
  readonly label: string;
  readonly tasks: readonly WorkerTask[];
}) => (
  <ul className="kit-worker-tasks" aria-label={props.label}>
    {props.tasks.map((task) => (
      <li key={task.id} className="kit-worker-task">
        <RowStateMark mark={task.mark} />
        <span className="kit-spoken">{task.word}: </span>
        <TitleLink
          of={task.title}
          className="kit-worker-task-name"
          href={task.to}
        />
        {task.stage !== undefined && (
          <span className="kit-worker-task-stage" title={task.stage}>
            {stageName(task.stage)}
          </span>
        )}
        <span className="kit-worker-task-cost">{task.cost}</span>
        <span className="kit-worker-task-age">{task.age}</span>
      </li>
    ))}
  </ul>
);

/** The way from a card to the page of all it shows a few of; without an address it is not built. */
export const WayOn = (props: {
  readonly text: string;
  readonly to?: string | undefined;
}) =>
  props.to === undefined ? (
    <Tooltip text={NOT_BUILT}>
      <span className="kit-worker-way" aria-disabled="true" tabIndex={0}>
        {props.text}
      </span>
    </Tooltip>
  ) : (
    <a className="kit-worker-way" href={props.to}>
      {props.text}
    </a>
  );
