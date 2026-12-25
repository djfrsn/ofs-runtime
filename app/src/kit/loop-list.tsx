/**
 * The loops of a factory, a row each under the names of their columns: its name as the way to its
 * page, with what it watches under it; what it starts; when it last ran and runs next; and at the
 * end its button and its switch, which whoever draws the list gives. A row without a page of its
 * own has no link. On a phone a row's facts stand under its name, each with its column's name.
 */
import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";
import { Link } from "./link.tsx";
import "./loop-list.css";

/** What stands in a column; `quiet` for one that is off, a tone for one that needs a reader. */
interface LoopFact {
  readonly text: string;
  readonly tone?: "quiet" | "warn" | "fail";
  /** More of it, as its title. */
  readonly detail?: string | undefined;
}

export interface LoopRow {
  readonly id: string;
  readonly title: string;
  /** The address of its page. */
  readonly to?: string;
  /** What it watches, in plain words; `mono` for the command itself. */
  readonly watches: string;
  readonly mono?: boolean;
  /** Why it starts nothing now, in a few words. */
  readonly needs?: { readonly text: string; readonly detail: string };
  /** The task it last started, and the way to it. */
  readonly started?: {
    readonly text: string;
    readonly to: string;
    readonly ago: string;
  };
  readonly starts: string;
  readonly last: LoopFact;
  readonly next: LoopFact;
  readonly run?: ReactNode;
  readonly toggle: ReactNode;
}

const Fact = ({
  name,
  of,
}: {
  readonly name: string;
  readonly of: LoopFact;
}) => (
  <span className="ofs-loop-fact" data-tone={of.tone} title={of.detail}>
    <span className="ofs-loop-label">{name} </span>
    {of.text}
  </span>
);

function Loop({ row }: { readonly row: LoopRow }) {
  const { title, to, watches, mono, needs, started, run, toggle } = row;
  const names = (
    <>
      <span className="ofs-loop-title">{title}</span>
      <span className="ofs-loop-watches" data-mono={mono}>
        {watches}
      </span>
      {needs !== undefined && (
        <span className="ofs-loop-needs">
          <Icon name="warning" size="micro" />
          {needs.text}
        </span>
      )}
    </>
  );
  return (
    <li className="ofs-loop">
      <div className="ofs-loop-words">
        {to === undefined ? (
          <div>{names}</div>
        ) : (
          <a className="ofs-loop-link" href={to} title={needs?.detail}>
            {names}
          </a>
        )}
        {started !== undefined && (
          <span className="ofs-loop-started">
            Started{" "}
            <Link
              small
              text={started.text}
              to={{ kind: "inside", path: started.to }}
            />{" "}
            {started.ago}
          </span>
        )}
      </div>
      <Fact name="Starts" of={{ text: row.starts }} />
      <Fact name="Last run" of={row.last} />
      <Fact name="Next run" of={row.next} />
      <span className="ofs-loop-run">{run}</span>
      <span className="ofs-loop-switch">{toggle}</span>
    </li>
  );
}

export function LoopList(props: {
  /** What the rows are; the list's accessible name. */
  readonly label: string;
  readonly rows: readonly LoopRow[];
  /** What stands there without a row. */
  readonly empty: string;
}) {
  const { label, rows, empty } = props;
  if (rows.length === 0) return <p className="ofs-loops-none">{empty}</p>;
  return (
    <div className="ofs-loops">
      {/* Each row says the name of its columns itself, to who cannot see where a word stands. */}
      <div className="ofs-loop-heads" aria-hidden="true">
        <span>Loop</span>
        <span>Starts</span>
        <span>Last run</span>
        <span>Next run</span>
      </div>
      <ul aria-label={label}>
        {rows.map((row) => (
          <Loop key={row.id} row={row} />
        ))}
      </ul>
    </div>
  );
}
