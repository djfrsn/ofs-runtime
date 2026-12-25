/**
 * What a record was asked for, as one line: a press opens the whole of it over what stands under
 * the line, as wide as the column, and nothing on the page moves by that.
 */
import { type ReactNode, useId, useRef, useState } from "react";
import { firstWords } from "./first-words.ts";
import { RecordIcon } from "./record-icon.tsx";
import "./request-line.css";

export function RequestLine(props: {
  /** Whose words they are: "Request". */
  readonly label: string;
  /** The request as it was written; the line has its first words. */
  readonly text: string;
  /** What asked, where that was no person: its name, and what it asked about. */
  readonly from?:
    | { readonly name: string; readonly about?: string | undefined }
    | undefined;
  /** Open at first, for the workbench. */
  readonly open?: boolean;
  /** The request as it is to be read. */
  readonly children: ReactNode;
}) {
  const { label, text, from } = props;
  const [open, setOpen] = useState(props.open === true);
  const line = useRef<HTMLButtonElement>(null);
  const id = useId();
  return (
    <div
      className="ofs-request"
      data-open={open}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.stopPropagation();
        setOpen(false);
        line.current?.focus({ preventScroll: true });
      }}
      // It lies over what the reader goes on to.
      onBlur={({ currentTarget, relatedTarget }) => {
        if (relatedTarget !== null && !currentTarget.contains(relatedTarget))
          setOpen(false);
      }}
    >
      <button
        ref={line}
        type="button"
        className="ofs-request-line"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <RecordIcon name="more" />
        <span className="ofs-request-label">{label}</span>{" "}
        <span className="ofs-request-first">{firstWords(text)}</span>
      </button>
      {open && (
        <section
          id={id}
          className="ofs-request-whole"
          aria-label="The whole request"
          // It may be longer than its place: the keyboard scrolls it.
          tabIndex={0}
        >
          {from !== undefined && (
            <p className="ofs-request-from">
              <RecordIcon name="trigger" />
              <code>{from.name}</code>
              {from.about !== undefined && <span>{from.about}</span>}
            </p>
          )}
          {props.children}
        </section>
      )}
    </div>
  );
}
