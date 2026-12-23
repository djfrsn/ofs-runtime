/**
 * What the list of a factory's workers and the page of one worker are made of: a plain table, a
 * worker in a row, the stages it is on as chips, two kinds of thing told apart, the head of a
 * worker's page, and the cards under it.
 */
import type { ReactNode } from "react";
import type { Hue } from "./diagram.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { StageTile } from "./inspector.tsx";
import { type State, StateMark } from "./state-mark.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./page-head.css";
import "./worker-parts.css";

const NOT_BUILT = "Not built yet";

export interface PlainColumn {
  readonly label: string;
  /** A number: at the end of its column. */
  readonly end?: boolean;
}

export interface PlainRow {
  readonly id: string;
  readonly cells: readonly ReactNode[];
}

/**
 * A table of a few rows that is read from top to bottom: it is neither sorted nor paged. `widths`
 * names how wide its columns are.
 */
export const PlainTable = (props: {
  /** What the rows are: the table's accessible name. */
  readonly label: string;
  readonly widths: "workers" | "tasks";
  readonly columns: readonly PlainColumn[];
  readonly rows: readonly PlainRow[];
}) => (
  // A wide table scrolls sideways in its box, which the keyboard reaches to scroll it.
  <section className="kit-plain-box" aria-label={props.label} tabIndex={0}>
    <table className="kit-plain-table" data-widths={props.widths}>
      <thead>
        <tr>
          {props.columns.map((column) => (
            <th key={column.label} scope="col" data-end={column.end}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row) => (
          <tr key={row.id}>
            {row.cells.map((cell, at) => (
              <td
                key={props.columns[at]?.label ?? at}
                data-end={props.columns[at]?.end}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </section>
);

/** Over a table: what it holds, counted, and at the end a note on what can be done here. */
export const PlainFacts = (props: {
  readonly facts: ReactNode;
  readonly note: string;
}) => (
  <div className="kit-worker-facts">
    <span>{props.facts}</span>
    <span className="kit-worker-facts-note">
      <Icon name="document" size="small" />
      {props.note}
    </span>
  </div>
);

/** An identifier in a cell. */
export const PlainMono = (props: { readonly text: string }) => (
  <span className="kit-plain-mono" title={props.text}>
    {props.text}
  </span>
);

/** What a cell says where there is nothing to say: "No data". */
export const PlainQuiet = (props: {
  readonly text: string;
  /** In the smaller face of a note: words in place of chips. */
  readonly small?: boolean;
}) => (
  <span className="kit-plain-quiet" data-small={props.small}>
    {props.text}
  </span>
);

/** A cell of the design that nothing fills yet: off, and it says so. */
export const PlainOff = (props: {
  readonly about: string;
  /** It says so in words, where there is room for them; a dash without. */
  readonly worded?: boolean;
}) => (
  <Tooltip text={NOT_BUILT}>
    <span className="kit-plain-off" aria-disabled="true" tabIndex={0}>
      <span aria-hidden="true">{props.worded ? NOT_BUILT : "–"}</span>
      <span className="kit-spoken">
        {props.about}: {NOT_BUILT.toLowerCase()}
      </span>
    </span>
  </Tooltip>
);

/** The way from a cell to the thing it names. */
export const PlainLink = (props: {
  readonly to: string;
  readonly text: string;
}) => (
  <a className="kit-plain-link" href={props.to} title={props.text}>
    {props.text}
  </a>
);

/** The tile every worker has: the same for all, as a worker is told by its name. */
const WorkerTile = (props: { readonly large?: boolean }) => (
  <span className="kit-worker-tile" data-large={props.large} aria-hidden="true">
    <Icon name="worker" />
  </span>
);

/** A worker in a row, as the way to its page: its name, a mark after it, and what it is for. */
export const WorkerName = (props: {
  readonly to: string;
  readonly name: string;
  /** A word after the name: what sets this worker apart. */
  readonly mark?: string | undefined;
  readonly about?: string | undefined;
}) => (
  <a className="kit-worker-link" href={props.to}>
    <WorkerTile />
    <span className="kit-worker-words">
      <span className="kit-worker-name-line">
        <span className="kit-worker-name" title={props.name}>
          {props.name}
        </span>
        {props.mark !== undefined && (
          <span className="kit-worker-mark">{props.mark}</span>
        )}
      </span>
      {props.about !== undefined && props.about !== "" && (
        <span className="kit-worker-about" title={props.about}>
          {props.about}
        </span>
      )}
    </span>
  </a>
);

export interface StageChip {
  readonly name: string;
  readonly icon: IconName;
  readonly hue: Hue;
}

/**
 * The stages a worker is on, in one line: the first of them, and how many more. With none, a
 * dashed chip that says so.
 */
export function StageChips(props: {
  readonly stages: readonly StageChip[];
  /** How many are shown before the rest is a number. */
  readonly most?: number;
  /** What the dashed chip says when there is none. */
  readonly none: string;
}) {
  const { stages, most = 2, none } = props;
  if (stages.length === 0)
    return (
      <span className="kit-worker-chip" data-look="none">
        {none}
      </span>
    );
  const shown = stages.slice(0, most);
  const rest = stages.slice(most);
  return (
    <span className="kit-worker-chips">
      {shown.map((stage) => (
        <span key={stage.name} className="kit-worker-chip" title={stage.name}>
          <StageTile icon={stage.icon} hue={stage.hue} small />
          <span>{stage.name}</span>
        </span>
      ))}
      {rest.length > 0 && (
        <span
          className="kit-worker-more"
          title={rest.map((stage) => stage.name).join(", ")}
        >
          +{rest.length}
          <span className="kit-spoken">
            {" "}
            more: {rest.map((stage) => stage.name).join(", ")}
          </span>
        </span>
      )}
    </span>
  );
}

/** Two kinds of thing told apart: a card for each, side by side. */
export const Explain = (props: { readonly children: ReactNode }) => (
  <div className="kit-explain">{props.children}</div>
);

export const ExplainCard = (props: {
  readonly icon: IconName;
  readonly title: string;
  readonly about: ReactNode;
  /** What belongs to it, a line each. */
  readonly points: readonly string[];
}) => (
  <div className="kit-explain-card">
    <h3 className="kit-explain-title">
      <Icon name={props.icon} />
      {props.title}
    </h3>
    <p className="kit-explain-about">{props.about}</p>
    <ul className="kit-explain-points">
      {props.points.map((point) => (
        <li key={point}>
          <Icon name="check" size="small" />
          {point}
        </li>
      ))}
    </ul>
  </div>
);

/** The head of one worker's page: its tile, its name, what it is for, and the pills under them. */
export const WorkerHead = (props: {
  /** The list it is one of: the way back to it, over the name. */
  readonly back?: { readonly text: string; readonly to: string };
  readonly name: string;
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
        <WorkerTile large />
        <div className="kit-worker-words">
          <h1 className="kit-worker-head-name" title={props.name}>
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
        <span className="kit-worker-staffed-name">{row.name}</span>
        <span className="kit-worker-staffed-about" title={row.about}>
          {row.about}
        </span>
        <a className="kit-worker-staffed-link" href={row.to}>
          Open in blueprint
          <span className="kit-spoken">: {row.name}</span>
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
  readonly title: string;
  readonly state: State | "none";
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
        <StateMark state={task.state} row />
        <span className="kit-spoken">{task.word}: </span>
        <a className="kit-worker-task-name" href={task.to} title={task.title}>
          {task.title}
        </a>
        {task.stage !== undefined && (
          <span className="kit-worker-task-stage">{task.stage}</span>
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
