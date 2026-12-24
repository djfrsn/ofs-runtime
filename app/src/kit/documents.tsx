/**
 * A document of a task, shown apart from the page. A document is a
 * page a person or an agent wrote. It is never part of this page: an HTML document stands in a
 * frame with an empty `sandbox` (no script, no origin of the page, no form, no way out of the
 * frame), from an address that serves it under its own policy; any other document is text.
 */
import { type ReactNode, useEffect, useRef } from "react";
import "./documents.css";
import { RecordIcon } from "./record-icon.tsx";

/** A document that is open in the place of the timeline, and over it the way back to the task. */
export function OpenDocument(props: {
  /** The accessible name of the region it is in. */
  readonly label: string;
  readonly onBack: () => void;
  readonly children: ReactNode;
}) {
  const back = useRef<HTMLButtonElement>(null);
  // Chosen from a list that stands below the page on a phone: what was opened comes into view.
  // The braces matter: a browser may answer the call with a promise, which is no clean-up.
  useEffect(() => {
    void back.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <section className="ofs-documents" aria-label={props.label}>
      <button
        ref={back}
        type="button"
        className="ofs-documents-back"
        onClick={props.onBack}
      >
        <RecordIcon name="back" />
        Back to task
      </button>
      {props.children}
    </section>
  );
}

/** The bar over a document that is shown, and under it the document (`children`). */
export const DocumentShown = (props: {
  readonly name: string;
  /** Said beside the name when the document stands in a frame of its own. */
  readonly safe?: string | undefined;
  /** What is known of it: its kind, its version, when it was attached. */
  readonly facts: string;
  /** The address that serves it as its own page, opened in a tab of its own. */
  readonly open?: string | undefined;
  readonly children: ReactNode;
}) => (
  <div className="ofs-documents-shown" role="group" aria-label={props.name}>
    <div className="ofs-documents-bar">
      <span className="ofs-documents-name" title={props.name}>
        {props.name}
      </span>
      {props.safe !== undefined && (
        <span className="ofs-documents-safe">
          <RecordIcon name="lock" />
          {props.safe}
        </span>
      )}
      <span className="ofs-documents-facts">
        {props.facts}
        {props.open !== undefined && (
          <a
            className="ofs-documents-open"
            href={props.open}
            target="_blank"
            rel="noopener noreferrer"
          >
            <RecordIcon name="outside" />
            <span className="kit-spoken">
              Open {props.name} by itself (opens in a new tab)
            </span>
          </a>
        )}
      </span>
    </div>
    {props.children}
  </div>
);

/**
 * An HTML document, in a frame that gives it nothing: the `sandbox` is empty, so no script of it
 * runs and it has no origin, and its address serves it under a policy of its own.
 */
export const DocumentFrame = (props: {
  readonly title: string;
  readonly src: string;
}) => (
  <iframe
    className="ofs-documents-frame"
    title={props.title}
    src={props.src}
    sandbox=""
    referrerPolicy="no-referrer"
    loading="lazy"
  />
);

/** A document that is text, as text: never as markup. */
export const DocumentText = (props: {
  readonly text: string;
  readonly label: string;
}) => (
  // It scrolls by itself, so the keyboard reaches it.
  <pre className="ofs-documents-text" aria-label={props.label} tabIndex={0}>
    {props.text}
  </pre>
);

/** What is said in place of a document: that it loads, or that it cannot be read. */
export const DocumentSaid = (props: { readonly text: string }) => (
  <p className="ofs-documents-said" role="status">
    {props.text}
  </p>
);
