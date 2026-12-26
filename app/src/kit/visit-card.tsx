/**
 * The cards of the page of a visit: rows that open in place to what the visit did (a check, the
 * requests it made, its commits), rows that say all they have, and rows that lead to another page.
 * A text that is asked for (the output of a check, a document) is shown as text.
 */
import { type ReactNode, useId } from "react";
import { AgentText } from "./agent-text.tsx";
import { FoldEnd, FoldFail, LineFold } from "./line-fold.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { ShellText } from "./syntax-text.tsx";
import "./visit-card.css";

/** A card: of rows by themselves, or under a heading that says what the rows are and come to. */
export function VisitCard(props: {
  /** Its name where it has no heading. */
  readonly label?: string | undefined;
  readonly title?: string | undefined;
  /** After the heading: how many there are, or how they went. */
  readonly says?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  const { title, label } = props;
  return (
    <section
      className="ofs-visit-card"
      aria-label={title === undefined ? label : undefined}
      aria-labelledby={title === undefined ? undefined : id}
    >
      {title !== undefined && (
        <div className="ofs-visit-title">
          <h2 id={id}>{title}</h2>
          {props.says !== undefined && <span>{props.says}</span>}
        </div>
      )}
      {props.children}
    </section>
  );
}

/** One row of a card that opens in place: its name, how many are in it, and what is said at its end. */
export const VisitFold = (props: {
  readonly title: string;
  /** The title is a command, or another identifier. */
  readonly mono?: boolean;
  /** Before the title: whether it went well, or what it is. */
  readonly lead?: ReactNode;
  readonly count?: number | undefined;
  readonly beside?: ReactNode;
  /** What is at its end is wrong. */
  readonly fail?: boolean;
  /** Open from the start. */
  readonly open?: boolean;
  /** The lines in it stand closer: for lines of one row each. */
  readonly close?: boolean;
  readonly children: ReactNode;
}) => (
  <div className="ofs-visit-fold">
    <LineFold
      title={props.title}
      mono={props.mono === true}
      lead={props.lead}
      open={props.open === true}
      says={
        <>
          {props.count !== undefined && (
            <span className="ofs-visit-count">
              {props.count.toLocaleString("en-US")}
            </span>
          )}
          {props.beside !== undefined && (
            <FoldEnd>
              {props.fail === true ? (
                <FoldFail>{props.beside}</FoldFail>
              ) : (
                props.beside
              )}
            </FoldEnd>
          )}
        </>
      }
    >
      <div className="ofs-visit-fold-body" data-close={props.close}>
        {props.children}
      </div>
    </LineFold>
  </div>
);

/** Whether something went well: a check, a criterion, a command. */
export const VisitMark = (props: {
  readonly good: boolean;
  /** For who does not see it, where no words beside it say it. */
  readonly says?: string;
}) => (
  <span className="ofs-visit-mark" data-good={props.good}>
    <RecordIcon name={props.good ? "done" : "wrong"} />
    {props.says !== undefined && (
      <span className="kit-spoken">{props.says}: </span>
    )}
  </span>
);

/** A row that says all it has: a name, and what is so of it. */
export const VisitFact = (props: {
  readonly label: ReactNode;
  readonly mark?: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="ofs-visit-fact">
    {props.mark}
    <span className="ofs-visit-fact-name">{props.label}</span>
    <span className="ofs-visit-fact-says">{props.children}</span>
  </div>
);

/** A row that is the way to another page: its words, and what is so of it at its end. */
export const VisitWay = (props: {
  readonly icon: RecordIconName;
  readonly to: string;
  readonly end?: string | undefined;
  readonly children: ReactNode;
}) => (
  <a className="ofs-visit-way" href={props.to}>
    <RecordIcon name={props.icon} />
    <span className="ofs-visit-way-words">{props.children}</span>
    {props.end !== undefined && (
      <span className="ofs-visit-way-end">{props.end}</span>
    )}
    <RecordIcon name="more" />
  </a>
);

/** A line of a section that says there is nothing in it, or that something is not served. */
export const VisitNote = (props: { readonly text: string }) => (
  <p className="ofs-visit-note">{props.text}</p>
);

/** One attempt at a check: which, how it ended, what else is known, and under the line its output. */
export const CheckRun = (props: {
  readonly label: string;
  readonly passed: boolean;
  readonly words: string;
  readonly detail?: string | undefined;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-visit-run" data-passed={props.passed}>
    <code>{props.label}</code>
    <b>{props.words}</b>
    {props.detail !== undefined && <span>{props.detail}</span>}
    {props.children}
  </div>
);

interface AskedProps {
  /** The tool and what it was asked: `bash: npm test`. */
  readonly what: string;
  /** The shell command `what` ends with: its words are coloured. */
  readonly command?: string | undefined;
}

function Asked({ what, command = "" }: AskedProps) {
  if (command === "" || !what.endsWith(command)) return <code>{what}</code>;
  return (
    <code>
      {what.slice(0, -command.length)}
      <ShellText text={command} />
    </code>
  );
}

/** A request that was denied: the tool and the command, when, and what is known of why. */
export const DeniedCard = (
  props: AskedProps & {
    readonly at: string;
    readonly note?: string | undefined;
  },
) => (
  <div className="ofs-visit-denied">
    <div className="ofs-visit-denied-head">
      <RecordIcon name="lock" />
      <b>Denied</b>
      <Asked what={props.what} command={props.command} />
      <span className="ofs-visit-denied-at">{props.at}</span>
    </div>
    {props.note !== undefined && <p>{props.note}</p>}
  </div>
);

/** A line that opens what is under it: the requests that were allowed, why a reviewer was chosen. */
export const MiniFold = (props: {
  readonly title: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-visit-mini">
    <LineFold look="line" title={props.title}>
      <div className="ofs-visit-mini-body">{props.children}</div>
    </LineFold>
  </div>
);

/** One kind of request among those allowed: how often, and what. */
export const AllowedLine = (
  props: AskedProps & {
    readonly count?: string | undefined;
    readonly at?: string | undefined;
  },
) => (
  <div className="ofs-visit-allowed">
    {props.count !== undefined && <span>{props.count}</span>}
    <Asked what={props.what} command={props.command} />
    {props.at}
  </div>
);

/** A link in the card to another page. One the control room cannot follow yet is drawn off. */
export const CardLink = (props: {
  readonly text: string;
  readonly to: string;
}) => (
  <a className="ofs-visit-link" href={props.to}>
    {props.text}
    <RecordIcon name="more" />
  </a>
);

/** One commit: its short name, where and what it changed, and how many files. */
export const CommitLine = (props: {
  readonly commit: string;
  readonly text: string;
  readonly beside: ReactNode;
}) => (
  <div className="ofs-visit-commit">
    <code>{props.commit}</code>
    <span title={props.text}>{props.text}</span>
    <span className="ofs-visit-commit-beside">{props.beside}</span>
  </div>
);

/**
 * A text that was asked for, as text: never as markup. While it is asked for, and where it cannot
 * be had, the block says so in its place.
 */
export const LoadedText = (props: {
  readonly label: string;
  readonly text: string | undefined;
  /** The same text as it is to be read, for one that an agent wrote or was sent. */
  readonly written?: ReactNode;
  /** What is said in place of the text, or under it. */
  readonly note?: string | undefined;
}) => (
  <div className="ofs-visit-text">
    {/* Focusable, so the keyboard can scroll it. */}
    {props.text !== undefined &&
      (props.written === undefined ? (
        <pre tabIndex={0} aria-label={props.label}>
          {props.text}
        </pre>
      ) : (
        <div
          className="ofs-visit-written"
          role="group"
          tabIndex={0}
          aria-label={props.label}
        >
          <AgentText>{props.written}</AgentText>
        </div>
      ))}
    {props.note !== undefined && <p role="status">{props.note}</p>}
  </div>
);
