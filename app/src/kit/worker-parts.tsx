/**
 * What the list of a factory's workers and the page of one worker are made of: a plain table, a
 * worker in a row, the stages it is on as chips, two kinds of thing told apart, the head of a
 * worker's page, and the cards under it.
 */
import type { ReactNode } from "react";
import type { Hue } from "./diagram.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { StageTile } from "./inspector.tsx";
import { type Titled, TitleLink } from "./title.tsx";
import { Tooltip } from "./tooltip.tsx";
import { WorkerIcon, type WorkerLook } from "./worker-icon.tsx";
import "./page-head.css";
import "./worker-parts.css";
import { stageName } from "./stage-words.ts";

const NOT_BUILT = "Not built yet";

export interface PlainColumn {
  readonly label: string;
  /** A number: at the end of its column. */
  readonly end?: boolean;
  /** A mark alone: in the middle of its column. */
  readonly middle?: boolean;
}

/** On which side of its column a cell stands. */
const sideOf = (column: PlainColumn | undefined) =>
  column?.end === true ? "end" : column?.middle === true ? "middle" : undefined;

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
            <th key={column.label} scope="col" data-side={sideOf(column)}>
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
                data-label={props.columns[at]?.label}
                data-side={sideOf(props.columns[at])}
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

/** An identifier in a cell, or the name of one. */
export const PlainMono = (props: {
  readonly text: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  /** Before it, in its line: the mark of an agent. */
  readonly before?: ReactNode;
}) => (
  <span className="kit-plain-mono" title={props.known ?? props.text}>
    {props.before}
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
  readonly of: Titled;
}) => <TitleLink of={props.of} className="kit-plain-link" href={props.to} />;

/** A worker in a row, as the way to its page: its icon, its name, a mark, and what it is for. */
export const WorkerName = (props: {
  readonly to: string;
  readonly look: WorkerLook;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string;
  /** A word after the name: what sets this worker apart. */
  readonly mark?: string | undefined;
  readonly about?: string | undefined;
}) => (
  <a className="kit-worker-link" href={props.to}>
    <WorkerIcon look={props.look} size={32} />
    <span className="kit-worker-words">
      <span className="kit-worker-name-line">
        <span className="kit-worker-name" title={props.known ?? props.name}>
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
          <span>{stageName(stage.name)}</span>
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
            more: {rest.map((stage) => stageName(stage.name)).join(", ")}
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
