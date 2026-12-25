/**
 * What a row of the changed files opens to: the lines of the file, a part at a time, with the way
 * to close them from their end; or a sentence, where there are no lines to show.
 */
import { type ReactNode, useEffect, useRef } from "react";
import { Button } from "./button.tsx";
import { type ChangeHunk, ChangeLines } from "./change.tsx";
import { LoadingWord } from "./data-state.tsx";
import "./file-change.css";
import { RecordIcon } from "./record-icon.tsx";
import { Swap } from "./swap.tsx";

/** With more lines than this the row that closes them is out of sight at their end. */
const LONG = 30;

/** The lines that are not here yet. */
export interface RestOfLines {
  /** What the button says: `Load 192 more`. */
  readonly text: string;
  /** Said beside it: where they are, or that they could not be read. */
  readonly note?: string | undefined;
  readonly loading: boolean;
  readonly onLoad: () => void;
}

export function FileLines(props: {
  readonly path: string;
  readonly hunks: readonly ChangeHunk[];
  readonly rest?: RestOfLines | undefined;
  /** Closes the file, from the end of its lines. */
  readonly onClose: () => void;
}) {
  const { path, hunks, rest, onClose } = props;
  const end = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  const whole = rest === undefined;
  useEffect(() => {
    // The button that loaded the last of them is gone, and the focus with it: it goes to the next.
    if (!whole || !asked.current) return;
    asked.current = false;
    if (document.activeElement === document.body)
      end.current?.focus({ preventScroll: true });
  }, [whole]);
  const count = hunks.reduce((sum, { lines }) => sum + lines.length, 0);
  return (
    <div className="ofs-file-lines">
      <ChangeLines name={path} hunks={hunks} />
      {rest !== undefined && (
        <button
          type="button"
          className="ofs-file-load"
          aria-disabled={rest.loading || undefined}
          onClick={() => {
            if (rest.loading) return;
            asked.current = true;
            rest.onLoad();
          }}
        >
          <Swap
            shown={rest.loading ? "loading" : "rest"}
            choices={[
              { id: "rest", label: rest.text },
              { id: "loading", label: <LoadingWord label="Loading" /> },
            ]}
          />
          {rest.note !== undefined && (
            <span className="ofs-file-load-note">{rest.note}</span>
          )}
          <span className="kit-spoken"> of {path}</span>
        </button>
      )}
      {(!whole || count > LONG) && (
        <button
          type="button"
          ref={end}
          className="ofs-file-end"
          title="Close"
          onClick={onClose}
        >
          <RecordIcon name="gather" />
          <span className="kit-spoken">Close the lines of {path}</span>
        </button>
      )}
    </div>
  );
}

/** A sentence in the place of the lines, or over them, and what can be done about it. */
export const FileSaid = (props: {
  readonly children: ReactNode;
  readonly act?: { readonly text: string; readonly onAct: () => void };
}) => (
  <p className="ofs-file-said">
    <span>{props.children}</span>
    {props.act !== undefined && (
      <Button look="link" onClick={props.act.onAct}>
        {props.act.text}
      </Button>
    )}
  </p>
);
