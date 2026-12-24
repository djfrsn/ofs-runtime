/**
 * The documents of a task: the list of them, and one shown apart from the page. A document is a
 * page a person or an agent wrote. It is never part of this page: an HTML document stands in a
 * frame with an empty `sandbox` (no script, no origin of the page, no form, no way out of the
 * frame), from an address that serves it under its own policy; any other document is text.
 */
import type { ReactNode } from "react";
import "./documents.css";
import { CountPill } from "./pill.tsx";
import { RecordIcon } from "./record-icon.tsx";

/** The view: its heading with how many, what the documents are for, the list and the one shown. */
export const Documents = (props: {
  readonly count: number;
  /** What becomes of them, at the end of the heading's line. */
  readonly about?: string;
  readonly list: ReactNode;
  /** A quiet line under the list. */
  readonly note?: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-documents">
    <div className="ofs-documents-head">
      <h2 className="ofs-documents-title">Documents</h2>
      <CountPill count={props.count} label="documents" />
      {props.about !== undefined && (
        <span className="ofs-documents-about">{props.about}</span>
      )}
    </div>
    <div className="ofs-documents-columns">
      <div>
        <ul className="ofs-documents-list">{props.list}</ul>
        {props.note !== undefined && (
          <p className="ofs-documents-note">{props.note}</p>
        )}
      </div>
      {props.children}
    </div>
  </div>
);

/** One document of the list: its name, and who attached it and how large it is. */
export const DocumentItem = (props: {
  readonly name: string;
  readonly by: ReactNode;
  readonly chosen: boolean;
  readonly onChoose: () => void;
}) => (
  <li>
    <button
      type="button"
      className="ofs-documents-item"
      aria-current={props.chosen ? "true" : undefined}
      onClick={props.onChoose}
    >
      <span className="ofs-documents-tile">
        <RecordIcon name="file" />
      </span>
      <span className="ofs-documents-words">
        <span className="ofs-documents-name" title={props.name}>
          {props.name}
        </span>
        <span className="ofs-documents-by">{props.by}</span>
      </span>
    </button>
  </li>
);

/** A file a command stage listed that could not be attached: nothing to open, only why. */
export const DocumentLeftOut = (props: {
  readonly path: string;
  readonly stage: string;
  readonly reason: string;
}) => (
  <li className="ofs-documents-left-out">
    <span className="ofs-documents-name" title={props.path}>
      {props.path}
    </span>
    <span className="ofs-documents-by">
      not attached by <code>{props.stage}</code>: {props.reason}
    </span>
  </li>
);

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
