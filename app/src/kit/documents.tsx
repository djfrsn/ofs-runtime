/**
 * A document of a task, shown apart from the page. A document is a page a person or an agent
 * wrote. It is never part of this page: an HTML document stands in a frame whose `sandbox` lets
 * its own scripts run and gives it nothing else (no origin of the page, no form, no way out of the
 * frame), from an address that serves it under a policy of its own
 * (docs/decisions/document-scripts.md); any other document is text.
 */
import { Fragment, type ReactNode, useEffect, useRef } from "react";
import "./documents.css";
import { RecordIcon } from "./record-icon.tsx";
import { type Language, useHighlight } from "./syntax.ts";
import { Pieces } from "./syntax-text.tsx";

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

/**
 * A document that is shown: its name, what is known of it and what can be done with it; under that
 * how it is shown; then the document (`children`), and under it what is said of this version.
 */
export const DocumentShown = (props: {
  readonly name: string;
  /** What is known of it: its kind, its version, when it was attached. */
  readonly facts: string;
  /** At the end of the name's line: its versions, and the ways to have it outside the page. */
  readonly actions?: ReactNode;
  /** How it is shown: at which width, and as what. */
  readonly tools?: ReactNode;
  /** Said at the end of the tools when the document stands in a frame of its own. */
  readonly safe?: string | undefined;
  /** Under the document: who made this version, and what can be done between versions. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="ofs-documents-shown" role="group" aria-label={props.name}>
    <div className="ofs-documents-bar">
      <span className="ofs-documents-name" title={props.name}>
        {props.name}
      </span>
      <span className="ofs-documents-facts">{props.facts}</span>
      {props.actions !== undefined && (
        <span className="ofs-documents-actions">{props.actions}</span>
      )}
    </div>
    {(props.tools !== undefined || props.safe !== undefined) && (
      <div className="ofs-documents-tools">
        {props.tools}
        {props.safe !== undefined && (
          <span className="ofs-documents-safe">
            <RecordIcon name="lock" />
            {props.safe}
          </span>
        )}
      </div>
    )}
    {props.children}
    {props.foot !== undefined && (
      <div className="ofs-documents-foot">{props.foot}</div>
    )}
  </div>
);

/**
 * A way to have the document outside the page: by itself in a tab of its own, or as a file. It
 * looks like the buttons beside it and is a link, so the browser does what it says.
 */
export const DocumentWay = (props: {
  readonly href: string;
  readonly text: string;
  /** The document's name, read to who does not see where the link stands. */
  readonly about: string;
  /** The name of the file it is saved as; without it, it opens in a tab of its own. */
  readonly saveAs?: string;
}) => (
  <a
    className="kit-button"
    data-look="secondary"
    data-size="small"
    href={props.href}
    {...(props.saveAs === undefined
      ? { target: "_blank", rel: "noopener noreferrer" }
      : { download: props.saveAs })}
  >
    <RecordIcon name={props.saveAs === undefined ? "outside" : "download"} />
    {props.text}
    <span className="kit-spoken">
      : {props.about}
      {props.saveAs === undefined && " (opens in a new tab)"}
    </span>
  </a>
);

/** How wide the document is shown: as on a phone, on a tablet, or as wide as there is room. */
export type DocumentWidth = "phone" | "tablet" | "desktop";

/** What an HTML document stands on, at the width that is chosen; a phone has its edge drawn. */
export const DocumentCanvas = (props: {
  readonly width: DocumentWidth;
  readonly children: ReactNode;
}) => (
  <div className="ofs-documents-canvas" data-width={props.width}>
    <div className="ofs-documents-device">{props.children}</div>
  </div>
);

/**
 * An HTML page in a frame. A task's document lets its own scripts run and gets nothing else
 * (`runs="scripts"`): `allow-scripts` alone, so it has no origin (no cookie, no storage, nothing
 * of this page), no form, no new window and no way to the window above it, and its address serves
 * it under a policy that lets it fetch nothing. A page the runtime writes itself (the reviews, the
 * evidence sheet) holds no script and keeps the empty sandbox.
 */
export const DocumentFrame = (props: {
  readonly title: string;
  readonly src: string;
  readonly runs?: "scripts";
}) => (
  <iframe
    className="ofs-documents-frame"
    title={props.title}
    src={props.src}
    sandbox={props.runs === "scripts" ? "allow-scripts" : ""}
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

/** What a document is written in, as text in the colours of its language once the highlighter is here. */
export function DocumentSource(props: {
  readonly text: string;
  readonly label: string;
  readonly language: Language;
}) {
  const { text, language } = props;
  const highlight = useHighlight([language]);
  const lines = text.split("\n");
  const read = highlight?.(lines, language);
  return (
    <pre
      className="ofs-documents-text kit-syntax"
      aria-label={props.label}
      data-source
      tabIndex={0}
    >
      {lines.map((line, at) => (
        <Fragment key={`line ${at + 1}`}>
          {at > 0 && "\n"}
          <Pieces text={line} pieces={read?.[at]} />
        </Fragment>
      ))}
    </pre>
  );
}

/** What is said in place of a document: that it loads, or that it cannot be read. */
export const DocumentSaid = (props: { readonly text: string }) => (
  <p className="ofs-documents-said" role="status">
    {props.text}
  </p>
);
