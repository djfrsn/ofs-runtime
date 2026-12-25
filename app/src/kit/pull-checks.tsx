/**
 * What a pull request says of itself and how its checks stand, in the card of the pull request:
 * each is one line that opens (`line-fold.tsx`), the checks to a row for each. A row's time stands
 * in a room of its own, so one that counts on moves nothing beside it.
 */
import type { ReactNode } from "react";
import { FoldEnd, LineFold } from "./line-fold.tsx";
import { addressOf } from "./place.ts";
import "./pull-checks.css";
import { RecordIcon } from "./record-icon.tsx";

/** The description, folded until it is asked for. Without `children` it was not read yet. */
export const PullWords = (props: { readonly children?: ReactNode }) => (
  <LineFold
    look="line"
    title="PR description"
    waits={props.children === undefined}
  >
    <div className="ofs-pull-words">{props.children}</div>
  </LineFold>
);

/** The checks: how many passed, which failed, how old that is, and, opened, the rows. */
export const PullChecks = (props: {
  /** How they stand: the ring with its count, or a word. A screen reader is told when it changes. */
  readonly tally: ReactNode;
  /** The names of those that failed. */
  readonly failed?: readonly string[];
  /** The commit they are of and when they were read, at the end of the line. */
  readonly age?: ReactNode;
  /** Open at first, for the workbench. */
  readonly open?: boolean;
  readonly children?: ReactNode;
}) => {
  const [first, ...more] = props.failed ?? [];
  return (
    <div className="ofs-pull-checks">
      <LineFold
        title="CI checks"
        open={props.open === true}
        says={
          <>
            <span role="status">{props.tally}</span>
            {first !== undefined && (
              <span className="ofs-pull-checks-failed">
                <code title={first}>{first}</code>
                {more.length > 0 && <span> and {more.length} more</span>}
                <span className="kit-spoken"> failed</span>
              </span>
            )}
            {props.age !== undefined && (
              <FoldEnd>
                <span className="ofs-pull-checks-age">{props.age}</span>
              </FoldEnd>
            )}
          </>
        }
      >
        {props.children}
      </LineFold>
    </div>
  );
};

/** Above the rows: what the count does not say of them. */
export const PullOthers = (props: { readonly text: string }) => (
  <p className="ofs-pull-others">{props.text}</p>
);

/** What a reader must know of the checks before the rows: that they are old, or of another commit. */
export const PullNote = (props: {
  readonly tone: "warn" | "plain";
  readonly children: ReactNode;
}) => (
  <p className="ofs-pull-note" data-tone={props.tone}>
    <RecordIcon name={props.tone === "warn" ? "warning" : "info"} />
    <span>{props.children}</span>
  </p>
);

export type PullCheckLook = "ok" | "fail" | "stopped" | "live" | "wait";

/** The mark of each; what is under way has a light in place of one. */
const MARK = {
  ok: <RecordIcon name="check" />,
  fail: <RecordIcon name="cross" />,
  stopped: <RecordIcon name="cross" />,
  live: <span className="ofs-pull-check-live kit-live" data-state="run" />,
  wait: <RecordIcon name="clock" />,
} satisfies Record<PullCheckLook, ReactNode>;

interface CheckRow {
  /** What tells it from the others of the list, which may have its name. */
  readonly id: string;
  readonly name: string;
  readonly look: PullCheckLook;
  /** Its state, in a word: `Passed`. */
  readonly state: string;
  readonly detail: string;
  /** How long it took, or has taken; empty where nothing says. */
  readonly time: string;
  readonly url?: string | undefined;
}

function CheckName(props: { readonly check: CheckRow }) {
  const { name, url } = props.check;
  const address =
    url === undefined ? undefined : addressOf({ kind: "outside", url });
  if (address === undefined)
    return (
      <code className="ofs-pull-check-name" title={name}>
        {name}
      </code>
    );
  return (
    <a
      className="ofs-pull-check-name"
      href={address}
      title={name}
      target="_blank"
      rel="noopener noreferrer"
    >
      {name}
      <span className="kit-spoken"> (opens in a new tab)</span>
    </a>
  );
}

/** The rows of the checks, in the order they are given. */
export const PullCheckRows = (props: {
  readonly label: string;
  readonly checks: readonly CheckRow[];
}) => (
  <ul className="ofs-pull-check-rows" aria-label={props.label}>
    {props.checks.map((check) => (
      <li key={check.id} className="ofs-pull-check" data-look={check.look}>
        <span className="ofs-pull-check-mark">{MARK[check.look]}</span>
        <span className="ofs-pull-check-words">
          <CheckName check={check} />
          <span className="ofs-pull-check-detail" title={check.detail}>
            {check.detail}
          </span>
        </span>
        <span className="ofs-pull-check-state">{check.state}</span>
        <span className="ofs-pull-check-time">{check.time}</span>
      </li>
    ))}
  </ul>
);
