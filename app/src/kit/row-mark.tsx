/** The mark at the start of a row of a long list, and in what the row says when it is pointed at. */
import { Icon } from "./icon.tsx";
import { RecordIcon } from "./record-icon.tsx";
import "./row-mark.css";
import { StateMark } from "./state-mark.tsx";

/** What the mark at the start of a row says of it. */
export type RowMark =
  | "waiting"
  /** Its worker needs a decision before it can go on. */
  | "blocked"
  | "held"
  | "running"
  /** It was running, and nothing works on it now. */
  | "paused"
  | "queued"
  | "done"
  /** It ended well because a person finished it. */
  | "hand"
  | "failed"
  | "ended";

const Play = () => (
  <svg className="ofs-long-play" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M4.67 3.67 12.33 8l-7.66 4.33z" />
  </svg>
);

const Bars = () => (
  <svg className="ofs-long-bars" viewBox="0 0 16 16" aria-hidden="true">
    <rect x="4.33" y="3.67" width="2.4" height="8.67" rx="0.8" />
    <rect x="9.27" y="3.67" width="2.4" height="8.67" rx="0.8" />
  </svg>
);

/** The mark has one place, whatever its form. Two of the forms are the kit's own for a row. */
export function RowStateMark({ mark }: { readonly mark: RowMark }) {
  if (mark === "waiting") return <StateMark state="warn" row />;
  if (mark === "failed") return <StateMark state="fail" row />;
  return (
    <span className="kit-mark-place ofs-long-mark" data-mark={mark}>
      {mark === "blocked" && <RecordIcon name="warning" />}
      {mark === "held" && <Bars />}
      {mark === "running" && <Play />}
      {mark === "paused" && <RecordIcon name="power" />}
      {mark === "queued" && <Icon name="clock" />}
      {mark === "done" && <RecordIcon name="done" />}
      {mark === "hand" && <RecordIcon name="hand" />}
      {mark === "ended" && <Icon name="level" />}
    </span>
  );
}
