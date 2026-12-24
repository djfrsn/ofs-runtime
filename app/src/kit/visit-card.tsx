/**
 * The card of what one visit of a stage did: its checks run by run, the requests it was allowed
 * and denied, its commits, its turns, and who reviewed the work. Each is a section that opens in
 * place. A text that is asked for (the output of a check, a prompt, a reply) is shown as text.
 */
import { type ReactNode, useId, useState } from "react";
import { AgentText } from "./agent-text.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { ShellText } from "./syntax-text.tsx";
import "./visit-card.css";

export const VisitCard = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <section className="ofs-visit-card" aria-label={props.label}>
    {props.children}
  </section>
);

/** One section of the card: its name, how many are in it, and what is said of them at its end. */
export function VisitFold(props: {
  readonly title: string;
  readonly count?: number | undefined;
  readonly beside?: string | undefined;
  /** Open from the start. */
  readonly open?: boolean;
  /** The lines in it stand closer: for lines of one row each. */
  readonly close?: boolean;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(props.open === true);
  // Only what a hand opened rises into place; what is open from the start is there.
  const [byHand, setByHand] = useState(false);
  const id = useId();
  return (
    <div className="ofs-visit-fold">
      <button
        type="button"
        className="ofs-visit-fold-row"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setByHand(true);
          setOpen(!open);
        }}
      >
        <RecordIcon name="more" />
        <b>{props.title}</b>
        {props.count !== undefined && (
          <span className="ofs-visit-count">
            {props.count.toLocaleString("en-US")}
          </span>
        )}
        {props.beside !== undefined && (
          <span className="ofs-visit-beside">{props.beside}</span>
        )}
      </button>
      <div id={id}>
        {open && (
          <div
            className="ofs-visit-fold-body"
            data-close={props.close}
            data-opened={byHand || undefined}
          >
            {props.children}
          </div>
        )}
      </div>
    </div>
  );
}

/** A line of a section that says there is nothing in it, or that something is not served. */
export const VisitNote = (props: { readonly text: string }) => (
  <p className="ofs-visit-note">{props.text}</p>
);

/** One check: whether its last run passed, its command, in words how it went, and its runs. */
export const CheckLine = (props: {
  readonly passed: boolean;
  readonly command: string;
  readonly words: string;
  readonly beside: string;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-visit-check" data-passed={props.passed}>
    <div className="ofs-visit-check-head">
      <RecordIcon name={props.passed ? "check" : "cross"} />
      <code>{props.command}</code>
      <span>{props.words}</span>
      <span className="ofs-visit-beside">{props.beside}</span>
    </div>
    {props.children ? (
      <div className="ofs-visit-runs">{props.children}</div>
    ) : null}
  </div>
);

/** One run of a check: which, how it ended, what else is known, and the way to its output. */
export const CheckRun = (props: {
  readonly label: string;
  readonly passed: boolean;
  readonly words: string;
  readonly detail?: string | undefined;
  /** The button that shows the output, and the output under the line once it is shown. */
  readonly action?: ReactNode;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-visit-run" data-passed={props.passed}>
    <code>{props.label}</code>
    <b>{props.words}</b>
    {props.detail !== undefined && <span>{props.detail}</span>}
    {props.action}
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
export function MiniFold(props: {
  readonly title: string;
  /** The arrow stands after the words, as in a line of text. */
  readonly after?: boolean;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="ofs-visit-mini"
        data-after={props.after}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {!props.after && <RecordIcon name="more" />}
        {props.title}
        {props.after && <RecordIcon name="more" />}
      </button>
      <div id={id} className="ofs-visit-mini-place">
        {open && <div className="ofs-visit-mini-body">{props.children}</div>}
      </div>
    </>
  );
}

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
  /** At the end of its line. */
  readonly end?: boolean;
}) => (
  <a className="ofs-visit-link" href={props.to} data-end={props.end}>
    {props.text}
    <RecordIcon name="more" />
  </a>
);

/** One commit: its short name, where and what it changed, and how many files. */
export const CommitLine = (props: {
  readonly commit: string;
  readonly text: string;
  readonly beside: string;
}) => (
  <div className="ofs-visit-commit">
    <code>{props.commit}</code>
    <span title={props.text}>{props.text}</span>
    <span className="ofs-visit-commit-beside">{props.beside}</span>
  </div>
);

/** One turn: which, of what kind, what it took, and the ways to its texts. */
export const TurnLine = (props: {
  readonly label: string;
  readonly text: string;
  readonly beside: string;
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-visit-turn">
    <code>{props.label}</code>
    <span>{props.text}</span>
    <span className="ofs-visit-beside">{props.beside}</span>
    {props.actions !== undefined && (
      <span className="ofs-visit-turn-actions">{props.actions}</span>
    )}
    {props.children}
  </div>
);

/** A button in a line that shows a text under the line. */
export const ShowText = (props: {
  readonly text: string;
  readonly shown: boolean;
  readonly onClick: () => void;
  /** Of what, for who does not see the line it stands in. */
  readonly of: string;
}) => (
  <button
    type="button"
    className="ofs-visit-show"
    aria-expanded={props.shown}
    onClick={props.onClick}
  >
    {props.text}
    <span className="kit-spoken"> of {props.of}</span>
  </button>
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

/** Who reviewed the work of the visit, and the way to that review. */
export const ReviewedLine = (props: {
  readonly children: ReactNode;
  /** What opens under the line. */
  readonly why?: ReactNode;
  readonly link?: ReactNode;
}) => (
  <div className="ofs-visit-reviewed">
    <div className="ofs-visit-reviewed-line">
      <RecordIcon name="eye" />
      <span>{props.children}</span>
      {props.why}
      {props.link}
    </div>
  </div>
);
