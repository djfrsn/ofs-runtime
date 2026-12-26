/**
 * One thing an agent did, or several of one kind, as one line of its conversation: a mark, what it
 * did and to what, and at the end what came of it and the time. A press opens what came back under
 * the line. While the pointer or the focus is on the line two icons stand at its end: one opens it,
 * and one shows the call and its result as they were recorded.
 */
import { type ReactNode, type Ref, useId } from "react";
import "./entry-row.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/** `now` is under way, `denied` was not allowed. */
export type EntryTone = "plain" | "now" | "denied" | "failed";

export interface EntryShown {
  readonly open: boolean;
  readonly onTurn: () => void;
}

/** Shows an entry as it was recorded. */
export const EntryJson = (props: {
  /** Of what: for who does not see where it stands. */
  readonly title: string;
  readonly json: EntryShown;
}) => (
  <Tooltip text="View JSON">
    <button
      type="button"
      className="ofs-entry-act"
      aria-label={`View JSON: ${props.title}`}
      aria-pressed={props.json.open}
      onClick={props.json.onTurn}
    >
      <RecordIcon name="braces" />
    </button>
  </Tooltip>
);

export function EntryRow(props: {
  readonly icon: RecordIconName;
  readonly tone?: EntryTone;
  /** The whole of the line, for one that is cut. */
  readonly title: string;
  /** At the end: a short result, how long it took. */
  readonly end?: ReactNode;
  /** Absent for a row with nothing to open. */
  readonly result?: EntryShown | undefined;
  readonly json?: EntryShown | undefined;
  /** Under the line while one of the two is open. */
  readonly body?: ReactNode;
  readonly ref?: Ref<HTMLLIElement>;
  /** What it did and to what. */
  readonly children: ReactNode;
}) {
  const { icon, tone = "plain", title, end, result, json, body } = props;
  const id = useId();
  const open = result?.open === true;
  const shows = open || json?.open === true;
  const line = (
    <>
      <span className="ofs-entry-tile">
        <RecordIcon name={icon} />
      </span>
      <span className="ofs-entry-words" title={title}>
        {props.children}
      </span>
      {end !== undefined && <span className="ofs-entry-end">{end}</span>}
    </>
  );
  return (
    <li ref={props.ref} className="ofs-entry" data-tone={tone}>
      <div className="ofs-entry-top" data-open={shows}>
        {result === undefined ? (
          <div className="ofs-entry-line">{line}</div>
        ) : (
          <button
            type="button"
            className="ofs-entry-line"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={result.onTurn}
          >
            {line}
          </button>
        )}
        {json !== undefined && (
          <span className="ofs-entry-acts" data-alone={result === undefined}>
            {result !== undefined && (
              // The line itself does the same, for the keyboard and for who does not see it.
              <button
                type="button"
                className="ofs-entry-act"
                aria-hidden="true"
                tabIndex={-1}
                data-act="open"
                onClick={result.onTurn}
              >
                <RecordIcon name={open ? "gather" : "spread"} />
              </button>
            )}
            <EntryJson title={title} json={json} />
          </span>
        )}
      </div>
      {shows && (
        <div id={id} className="ofs-entry-body">
          {body}
        </div>
      )}
    </li>
  );
}

/** What a line says went wrong, after what it did. */
export const EntryWhy = ({ text }: { readonly text: string }) => (
  <span className="ofs-entry-why"> · {text}</span>
);

/** The rows inside a row: those of a helper agent, or each of several calls. */
export const EntryList = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <ol className="ofs-entry-list" aria-label={props.label}>
    {props.children}
  </ol>
);
