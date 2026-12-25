/**
 * A run of many trials, as the design's boards have one that goes on: four figures over a bar of
 * what is done, and a table with one cell for each trial, which is a link to it. A cell says how the
 * trial stands with a mark and how long it took; a trial that waits says so.
 */
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import { StateMark } from "./state-mark.tsx";
import "./trial-table.css";

export interface RunFigure {
  readonly label: string;
  readonly value: string;
  /** A quieter line under it: what it is made of. */
  readonly under?: string | undefined;
}

/** How much of all there is: what is done, and after it what is under way. */
export interface RunBar {
  /** What it is of, read out: `Trials`. */
  readonly label: string;
  readonly done: number;
  readonly running: number;
  readonly total: number;
  /** Nothing goes on any more: the bar is grey. */
  readonly over?: boolean;
}

const shareOf = (part: number, { total }: RunBar) => ({
  width: `${total <= 0 ? 0 : (Math.min(part, total) / total) * 100}%`,
});

export const RunFigures = (props: {
  readonly figures: readonly RunFigure[];
  readonly bar: RunBar;
}) => {
  const { figures, bar } = props;
  return (
    <div className="kit-box ofs-trials-card">
      <dl className="ofs-trials-figures">
        {figures.map(({ label, value, under }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            {under !== undefined && <dd data-at="under">{under}</dd>}
          </div>
        ))}
      </dl>
      <div
        className="ofs-trials-bar"
        data-over={bar.over || undefined}
        role="progressbar"
        aria-label={bar.label}
        aria-valuemin={0}
        aria-valuemax={bar.total}
        aria-valuenow={bar.done}
        aria-valuetext={`${bar.done} of ${bar.total} ended, ${bar.running} running`}
      >
        <span style={shareOf(bar.done, bar)} />
        <span data-part="running" style={shareOf(bar.running, bar)} />
      </div>
    </div>
  );
};

/** How a trial stands. `broke`: it ended and nothing was measured. */
export type TrialLook =
  | "passed"
  | "failed"
  | "out-of-time"
  | "broke"
  | "running"
  | "waiting";

export interface TrialCell {
  readonly id: string;
  readonly look: TrialLook;
  /** What the cell says beside its mark: how long it took, or `Waiting`. */
  readonly text: string;
  /** All of it, for who does not see where the cell is: `Passed, 12m: <task>, <configuration>, trial 2`. */
  readonly says: string;
  readonly to: string;
}

export interface TrialRow {
  readonly id: string;
  readonly title: string;
  /** For each configuration, in the order of their names, its trials. */
  readonly cells: readonly (readonly TrialCell[])[];
}

const ICONS = {
  passed: "check",
  failed: "close",
  "out-of-time": "clock",
  broke: "warning",
  running: undefined,
  waiting: undefined,
} satisfies Record<TrialLook, IconName | undefined>;

function Mark({ look }: { readonly look: TrialLook }) {
  if (look === "running") return <StateMark state="run" live />;
  const icon = ICONS[look];
  return icon === undefined ? null : <Icon name={icon} size="small" />;
}

const CellLink = ({ look, text, says, to }: TrialCell) => (
  <a
    className="ofs-trials-cell"
    data-look={look}
    href={to}
    aria-label={says}
    title={says}
  >
    <Mark look={look} />
    {text}
  </a>
);

/** With more columns than this a cell has no room for its time: each task is then a block. */
const MOST_COLUMNS = 9;

interface TableProps {
  /** What the table is: its accessible name. */
  readonly label: string;
  readonly configurations: readonly string[];
  /** Trials of each task under each configuration. */
  readonly trials: number;
  readonly rows: readonly TrialRow[];
}

const numbersOf = (trials: number) =>
  Array.from({ length: trials }, (_, at) => at + 1);

const Wide = ({ label, configurations, trials, rows }: TableProps) => (
  <table className="ofs-trials-table" aria-label={label}>
    <thead>
      <tr>
        <th scope="col" rowSpan={2} className="ofs-trials-task">
          Task
        </th>
        {configurations.map((name) => (
          <th key={name} scope="colgroup" colSpan={trials} title={name}>
            <span className="ofs-trials-name">{name}</span>
          </th>
        ))}
      </tr>
      <tr>
        {configurations.flatMap((name) =>
          numbersOf(trials).map((trial) => (
            <th key={`${name} ${trial}`} scope="col">
              Trial {trial}
            </th>
          )),
        )}
      </tr>
    </thead>
    <tbody>
      {rows.map(({ id, title, cells }) => (
        <tr key={id}>
          <th scope="row">{title}</th>
          {cells.flat().map((cell) => (
            <td key={cell.id}>
              <CellLink {...cell} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

const Blocks = ({ label, configurations, rows }: TableProps) => (
  <ul className="ofs-trials-blocks" aria-label={label}>
    {rows.map(({ id, title, cells }) => (
      <li key={id}>
        <span className="ofs-trials-title">{title}</span>
        {configurations.map((name, at) => (
          <div key={name} className="ofs-trials-block">
            <span className="ofs-trials-name">{name}</span>
            <span className="ofs-trials-cells">
              {cells[at]?.map((cell) => (
                <CellLink key={cell.id} {...cell} />
              ))}
            </span>
          </div>
        ))}
      </li>
    ))}
  </ul>
);

/** Every trial of a run by task and configuration. */
export function TrialTable(
  props: TableProps & {
    readonly title: string;
    /** On a narrow page each task is a block, so that nothing is wider than the page. */
    readonly narrow?: boolean;
    /** At the end: what the rows leave out, and the way to it. */
    readonly foot?: ReactNode;
  },
) {
  const { title, narrow = false, foot, ...table } = props;
  const blocks =
    narrow || table.configurations.length * table.trials > MOST_COLUMNS;
  return (
    <div role="group" className="kit-box ofs-trials" aria-label={title}>
      <h2 className="ofs-trials-head">{title}</h2>
      {table.rows.length > 0 &&
        (blocks ? <Blocks {...table} /> : <Wide {...table} />)}
      {foot !== undefined && <div className="ofs-trials-foot">{foot}</div>}
    </div>
  );
}
