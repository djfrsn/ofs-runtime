/**
 * The cards that stand among what happened to a record: a gate that waits for a person, with what
 * it asks and what the stage before it gave; and what holds the record. And the parts of the form
 * that answers a gate: the choices, what the server said of an answer it did not take, and for a
 * form the control room cannot send itself the command that does the same from a terminal.
 */
import { type ReactNode, useId } from "react";
import "./gate-card.css";
import { Button } from "./button.tsx";
import { Command } from "./command.tsx";
import { NotBuiltMark, Notice } from "./record.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/** A gate that waits: its name, the stage it follows and how long it has waited, over its body. */
export function GateCard(props: {
  readonly name: string;
  /** The stage whose work it stands after. */
  readonly after: string;
  /** How long it has waited (`12m`), with the time it opened as its title. */
  readonly waiting: string;
  readonly since: string;
  readonly children: ReactNode;
}) {
  const { name, after, waiting, since, children } = props;
  return (
    <section
      className="ofs-gate"
      aria-label={`Human gate: ${name}, after ${after}`}
    >
      <div className="ofs-gate-head">
        <span className="ofs-gate-tile">
          <RecordIcon name="hand" />
        </span>
        <h2 className="ofs-gate-title">
          <span className="ofs-gate-kind">Human gate</span>
          <code className="ofs-gate-name">{name}</code>
        </h2>
        <span className="ofs-gate-after">
          after <code>{after}</code>
        </span>
        <span className="ofs-gate-waiting" title={since}>
          <RecordIcon name="clock" />
          Waiting {waiting}
        </span>
      </div>
      <div className="ofs-gate-body">{children}</div>
    </section>
  );
}

/** The form of a gate where its card is not: the same parts, at the same distances. */
export const GateForm = (props: { readonly children: ReactNode }) => (
  <div className="ofs-gate-body">{props.children}</div>
);

/** What the gate asks, or another short text of it under a small label. */
export const GateText = (props: {
  readonly label: string;
  readonly text: string;
}) => (
  <div>
    <div className="ofs-gate-label">{props.label}</div>
    <p className="ofs-gate-text">{props.text}</p>
  </div>
);

/** What a stage gave the gate, as it wrote it. The way to all of it is not built yet. */
export const GateOutput = (props: {
  readonly from: string;
  /** The words of the way to the whole output. */
  readonly more: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-gate-output">
    <div className="ofs-gate-output-head">
      <span className="ofs-gate-label">Output from</span>
      <code>{props.from}</code>
      <Tooltip text="Not built yet">
        <button type="button" className="ofs-gate-more" aria-disabled="true">
          {props.more}
          <RecordIcon name="outside" />
        </button>
      </Tooltip>
    </div>
    <div className="ofs-gate-written">{props.children}</div>
  </div>
);

/** Under a command to copy: why the page shows it, and does not do it itself. */
export const LockedNote = (props: { readonly text: string }) => (
  <p className="ofs-locked-note">{props.text}</p>
);

interface AnswerChoice {
  readonly value: string;
  readonly label: string;
  /** What follows from it, in a line under its name. */
  readonly hint?: string | undefined;
  /** An answer the gate takes and whoever is at the page may not give: it cannot be chosen. */
  readonly off?: boolean | undefined;
}

/** The answers a gate takes, one card each: the one chosen is the one the command gives. */
export function AnswerCards(props: {
  readonly label: string;
  /** At the end of the label's line: that the page only reads. */
  readonly beside?: ReactNode;
  readonly choices: readonly AnswerChoice[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const { label, beside, choices, value, onChange } = props;
  const name = useId();
  return (
    <fieldset className="ofs-answer-cards">
      <legend>
        {label}
        {beside}
      </legend>
      {choices.map((choice) => (
        <label
          key={choice.value}
          className="ofs-answer kit-ringed"
          data-off={choice.off === true}
        >
          <input
            type="radio"
            name={name}
            value={choice.value}
            checked={choice.value === value}
            disabled={choice.off === true}
            onChange={() => onChange(choice.value)}
          />
          <span className="ofs-answer-radio" />
          <span className="ofs-answer-words">
            <b title={choice.label}>{choice.label}</b>
            {choice.hint !== undefined && <span>{choice.hint}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The row at the end of a gate's form, under a faint rule: what can be done with the answer. */
export const GateActions = (props: { readonly children: ReactNode }) => (
  <div className="ofs-gate-actions">{props.children}</div>
);

/**
 * An answer the server did not take: its reason, said at once to who does not see it, and the
 * command that gives the same answer from a terminal.
 */
export const AnswerRefused = (props: {
  /** The gate it is of: a page may show more than one. */
  readonly gate: string;
  readonly reason: string;
  readonly command?: string | undefined;
}) => (
  <ActRefused
    label={`The answer to ${props.gate} was not recorded`}
    title="The answer was not recorded"
    reason={props.reason}
    command={props.command}
  />
);

/** Any act the server did not take: what was not done, its reason, and the command for it. */
export const ActRefused = (props: {
  /** Its name among the notices of the page. */
  readonly label: string;
  readonly title: string;
  readonly reason: string;
  readonly command?: string | undefined;
}) => (
  <div className="ofs-answer-refused" role="alert">
    <Notice tone="fail" label={props.label} title={props.title}>
      {props.reason}
    </Notice>
    {props.command !== undefined && (
      <Command look="quiet" command={props.command} />
    )}
  </div>
);

/** What holds a record until a person acts: what happened, when, and what a person can do. */
export function HoldCard(props: {
  readonly title: string;
  /** At the end of the title's line: where from, and when. */
  readonly beside?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="ofs-hold" role="group" aria-labelledby={id}>
      <div className="ofs-hold-head">
        <span className="ofs-hold-tile">
          <RecordIcon name="info" />
        </span>
        <h2 id={id}>{props.title}</h2>
        {props.beside !== undefined && (
          <span className="ofs-hold-beside">{props.beside}</span>
        )}
      </div>
      {props.children}
    </div>
  );
}

/** A sentence of a hold's card, a line of it under a faint rule, and the row of what can be done. */
export const HoldText = (props: { readonly children: ReactNode }) => (
  <p className="ofs-hold-text">{props.children}</p>
);
export const HoldLine = (props: { readonly children: ReactNode }) => (
  <div className="ofs-hold-line">{props.children}</div>
);
export const HoldActions = (props: { readonly children: ReactNode }) => (
  <div className="ofs-hold-actions">{props.children}</div>
);

/** A button of the design, at its full size, for what cannot be done yet: off, and it says so. */
export const NotBuiltButton = (props: {
  readonly text: string;
  /** What it is about, read to who does not see where it stands. */
  readonly about: string;
  readonly icon?: ReactNode;
  readonly look?: "primary" | "secondary" | "ghost";
}) => (
  <Tooltip text="Not built yet">
    <Button aria-disabled look={props.look ?? "secondary"}>
      {props.icon}
      {props.text}
      <span className="kit-spoken">: {props.about}</span>
    </Button>
  </Tooltip>
);

/**
 * A button of a form for what whoever is at the page may not do: off, and it says why to the
 * pointer and the keyboard. Without a reason it is off for a moment, and says nothing.
 */
export const OffButton = (props: {
  readonly text: string;
  readonly why: string;
  readonly look?: "primary" | "secondary";
}) => (
  <Tooltip text={props.why}>
    <Button aria-disabled look={props.look ?? "secondary"}>
      {props.text}
      {props.why !== "" && <span className="kit-spoken">: {props.why}</span>}
    </Button>
  </Tooltip>
);

/** A link of the design to what is not built yet, at the end of a line: off, and it says so. */
export const NotBuiltLink = (props: { readonly text: string }) => (
  <Tooltip text="Not built yet">
    <button type="button" className="ofs-gate-more" aria-disabled="true">
      {props.text}
      <RecordIcon name="more" />
    </button>
  </Tooltip>
);

/**
 * The place of a reply to the worker of a record. Nothing can be written in it yet: it is drawn
 * where it will be, switched off.
 */
export const Composer = (props: {
  /** Whom a reply will go to. */
  readonly to: string;
  /** Where the record stands, beside that. */
  readonly context: string;
  readonly hint: string;
}) => (
  <section className="ofs-composer" aria-label={`Reply to ${props.to}`}>
    <div className="ofs-composer-head">
      <span className="ofs-composer-to">
        <span className="ofs-composer-tile">
          <RecordIcon name="worker" />
        </span>
        Replying to <code>{props.to}</code>
        <RecordIcon name="unfold" />
      </span>
      <span className="ofs-composer-context">{props.context}</span>
    </div>
    <Tooltip text="Not built yet">
      <button type="button" className="ofs-composer-text" aria-disabled="true">
        Reply to {props.to}…
      </button>
    </Tooltip>
    <div className="ofs-composer-foot">
      <NotBuiltMark label="Earlier replies" icon="clock" />
      <NotBuiltMark label="Add a file" icon="add" />
      <span className="ofs-composer-hint">{props.hint}</span>
      <NotBuiltMark label="Send the reply" icon="send" />
    </div>
  </section>
);
