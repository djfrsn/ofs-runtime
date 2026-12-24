/**
 * What an application promises about itself, as one run of its checks found it: a line among the
 * rows of what happened (`StageList`) that opens to a table with a row for each promise, and under
 * a promise that was not kept what was found and what comes of it. On a narrow page the rows are
 * stacked. Every text of a check is drawn as plain text: a command of the application wrote it.
 */
import { Fragment, type ReactNode } from "react";
import { Button } from "./button.tsx";
import { GuaranteeScale, type ScaleMarks } from "./guarantee-scale.tsx";
import "./guarantees.css";
import { StatusPill } from "./pill.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/** What was found of one promise: `unknown` is one that has no number, or nothing to hold it to. */
export type GuaranteeEnd = "kept" | "broken" | "unknown";

/** A cell of the table: what it says, and a quieter line under it. */
interface GuaranteeCell {
  readonly text: string;
  readonly under?: string | undefined;
}

/** Under a promise that was not kept: what was found, drawn on a scale, and what comes of it. */
export interface GuaranteeFound {
  readonly title: string;
  readonly text: string;
  readonly marks?: ScaleMarks | undefined;
  readonly next?: ReactNode;
  /** Controls, under what comes of it. */
  readonly acts?: ReactNode;
}

export interface GuaranteeRow {
  readonly id: string;
  /** What is promised, in the application's own words; and why there is no number before. */
  readonly notes: readonly string[];
  readonly kind: string;
  readonly limit: GuaranteeCell;
  readonly before?: string | undefined;
  readonly now: GuaranteeCell;
  readonly end: GuaranteeEnd;
  /** What became of it, in the table and, shorter, in a stacked row. */
  readonly result: string;
  readonly word: string;
  /** The kind, the limit and the number before, as the start of a stacked row's one line. */
  readonly line: string;
  readonly found?: GuaranteeFound | undefined;
}

const END = {
  kept: { state: "ok", icon: "check" },
  broken: { state: "fail", icon: "cross" },
  unknown: { state: undefined, icon: undefined },
} as const satisfies Record<
  GuaranteeEnd,
  { state: "ok" | "fail" | undefined; icon: RecordIconName | undefined }
>;

/** What became of the promises, or of one, with its icon: green, red, or neither. */
export const GuaranteePill = (props: {
  readonly end: GuaranteeEnd;
  readonly text: string;
  readonly icon?: RecordIconName;
}) => {
  const { state, icon: own } = END[props.end];
  const icon = props.icon ?? own;
  return (
    <span
      className="kit-pill ofs-guarantees-pill"
      data-state={state}
      title={props.text}
    >
      {icon !== undefined && <RecordIcon name={icon} />}
      <span className="kit-pill-word">{props.text}</span>
    </span>
  );
};

/** A control the design has and the control room cannot work yet: drawn, off, and it says so. */
export const GuaranteeLater = (props: {
  readonly text: string;
  readonly icon?: RecordIconName;
  readonly about: string;
  readonly link?: boolean;
}) => (
  <Tooltip text="Not built yet">
    <Button look={props.link ? "link" : "secondary"} aria-disabled>
      {props.icon !== undefined && <RecordIcon name={props.icon} />}
      {props.text}
      <span className="kit-spoken">: {props.about}</span>
    </Button>
  </Tooltip>
);

/**
 * The run of the checks. Closed it is a line: what became of the promises, and where they were
 * checked. Open it has the same as its head, with what is under it.
 */
export function Guarantees(props: {
  readonly end: GuaranteeEnd;
  /** Closed, and in place of a count, what became of them: "6 guarantees kept". */
  readonly title: string;
  /** The count that matters, as a pill beside the title of an open one. */
  readonly pill: string;
  /** How many of each, then where and when they were checked. */
  readonly tally?: string | undefined;
  readonly where: ReactNode;
  /** What checked them, and the way to it. */
  readonly from: ReactNode;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly stacked?: boolean | undefined;
  readonly children: ReactNode;
}) {
  const { end, open, stacked = false } = props;
  /** All kept, and closed: one line that needs no count beside it. */
  const quiet = end === "kept" && !open;
  return (
    <li
      className="ofs-guarantees"
      data-open={open}
      data-stacked={stacked}
      data-end={end}
    >
      <div className="ofs-guarantees-head">
        <span className="ofs-guarantees-tile">
          <RecordIcon name="target" />
        </span>
        <b>{quiet ? props.title : "Guarantees"}</b>
        {stacked ? (
          <span className="ofs-guarantees-tally">
            {!quiet && (props.tally ?? props.pill)}
          </span>
        ) : (
          <Standing {...props} />
        )}
        <span className="ofs-guarantees-from">
          {open && !stacked && props.from}
          <button
            type="button"
            className="ofs-guarantees-opens"
            aria-expanded={open}
            onClick={() => props.onOpenChange(!open)}
          >
            <RecordIcon name="more" />
            <span className="kit-spoken">Each guarantee</span>
          </button>
        </span>
      </div>
      {open && props.children}
    </li>
  );
}

/** What became of the promises, and where they were checked, in the head of a wide one. */
const Standing = (
  props: Pick<
    Parameters<typeof Guarantees>[0],
    "end" | "open" | "pill" | "tally" | "where"
  >,
) => (
  <>
    {(props.open || props.end !== "kept") && (
      <StatusPillOf end={props.end} text={props.pill} />
    )}
    <span className="ofs-guarantees-where">
      {props.open && props.tally !== undefined && `${props.tally} · `}
      {props.where}
    </span>
    {!props.open && props.end === "kept" ? (
      <RecordIcon name="done" />
    ) : (
      <span className="ofs-guarantees-room" />
    )}
  </>
);

/** The count in the head: with the dot of its state, or none where nothing is said by one. */
const StatusPillOf = (props: {
  readonly end: GuaranteeEnd;
  readonly text: string;
}) => {
  const { state } = END[props.end];
  return state === undefined ? (
    <GuaranteePill end="unknown" text={props.text} />
  ) : (
    <StatusPill state={state} word={props.text} mark="dot" />
  );
};

/** What was found of one promise beside what comes of it. */
const Found = ({ found }: { readonly found: GuaranteeFound }) => (
  <div className="ofs-guarantees-found">
    <div className="ofs-guarantees-found-what">
      <b>{found.title}</b>
      <p>{found.text}</p>
      {found.marks !== undefined && <GuaranteeScale marks={found.marks} />}
    </div>
    {(found.next !== undefined || found.acts !== undefined) && (
      <div className="ofs-guarantees-found-next">
        {found.next !== undefined && (
          <>
            <span>What happens next</span>
            <p>{found.next}</p>
          </>
        )}
        {found.acts}
      </div>
    )}
  </div>
);

const Cell = ({ cell }: { readonly cell: GuaranteeCell }) => (
  <>
    {cell.text}
    {cell.under !== undefined && <small>{cell.under}</small>}
  </>
);

/** A row for each promise. `before` is a column only where the run measured an earlier commit. */
export const GuaranteeTable = (props: {
  readonly rows: readonly GuaranteeRow[];
  readonly before: boolean;
}) => (
  <table className="ofs-guarantees-table">
    <thead>
      <tr>
        <th scope="col" data-column="name">
          Guarantee
        </th>
        <th scope="col" data-column="kind">
          Kind
        </th>
        <th scope="col" data-column="limit">
          Limit
        </th>
        {props.before && (
          <th scope="col" data-column="before">
            Before
          </th>
        )}
        <th scope="col" data-column="now">
          Now
        </th>
        <th scope="col" data-column="result">
          Result
        </th>
      </tr>
    </thead>
    <tbody>
      {props.rows.map((row) => (
        <Fragment key={row.id}>
          <tr data-end={row.end}>
            <th scope="row">
              {row.id}
              {row.notes.map((note) => (
                <small key={note}>{note}</small>
              ))}
            </th>
            <td>{row.kind}</td>
            <td data-column="limit">
              <Cell cell={row.limit} />
            </td>
            {props.before && <td>{row.before ?? "—"}</td>}
            <td data-column="now">
              <Cell cell={row.now} />
            </td>
            <td>
              <GuaranteePill end={row.end} text={row.result} />
            </td>
          </tr>
          {row.found !== undefined && (
            <tr>
              <td
                className="ofs-guarantees-under"
                colSpan={props.before ? 6 : 5}
              >
                <Found found={row.found} />
              </td>
            </tr>
          )}
        </Fragment>
      ))}
    </tbody>
  </table>
);

/** The same rows, stacked: for a page too narrow for a table. */
export const GuaranteeStack = (props: {
  readonly rows: readonly GuaranteeRow[];
}) => (
  <ul className="ofs-guarantees-stack">
    {props.rows.map((row) => (
      <li key={row.id} data-end={row.end}>
        <div className="ofs-guarantees-stack-head">
          <b>{row.id}</b>
          <span>{row.word}</span>
        </div>
        <p className="ofs-guarantees-stack-line">
          {row.line}
          <strong>{row.now.text}</strong>
        </p>
        {row.found !== undefined && (
          <div className="ofs-guarantees-stack-found">
            {row.found.marks !== undefined && (
              <GuaranteeScale marks={row.found.marks} />
            )}
            <p>
              {row.found.text} {row.found.next}
            </p>
            {row.found.acts}
          </div>
        )}
      </li>
    ))}
  </ul>
);

/** Instead of rows, or over them: why nothing was checked, or why the answer cannot be read. */
export const GuaranteeProblem = (props: {
  readonly title: string;
  readonly lines: readonly string[];
  readonly next?: ReactNode;
}) => (
  <div className="ofs-guarantees-found" data-alone>
    <div className="ofs-guarantees-found-what">
      <b>{props.title}</b>
      {props.lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
    {props.next !== undefined && (
      <div className="ofs-guarantees-found-next">
        <span>What happens next</span>
        <p>{props.next}</p>
      </div>
    )}
  </div>
);

/** Under the rows: what the two numbers of each are of. */
export const GuaranteeFoot = (props: { readonly children: ReactNode }) => (
  <p className="ofs-guarantees-foot">{props.children}</p>
);

/** The counts among the facts of a record: the one that matters first, in its colour. */
export const GuaranteeFact = (props: {
  readonly end: GuaranteeEnd;
  readonly text: string;
  readonly more?: string | undefined;
}) => (
  <span className="ofs-guarantees-fact" data-end={props.end}>
    <b>{props.text}</b>
    {props.more !== undefined && ` · ${props.more}`}
  </span>
);
