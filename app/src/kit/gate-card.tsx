/**
 * The parts of a form that answers a gate, as a row of the Inbox has it (the page of a task has
 * `question.tsx`): the choices, what the server said of an answer it did not take, and for a form
 * the control room cannot send itself the command that does the same from a terminal. And the card
 * of what holds a record.
 */
import { type ReactNode, useId } from "react";
import "./gate-card.css";
import { Button } from "./button.tsx";
import { Command } from "./command.tsx";
import { Notice } from "./record.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/** The form of a gate: its parts, one under the other. */
export const GateForm = (props: { readonly children: ReactNode }) => (
  <div className="ofs-gate-body">{props.children}</div>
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

/** A sentence of a hold's card. */
export const HoldText = (props: { readonly children: ReactNode }) => (
  <p className="ofs-hold-text">{props.children}</p>
);

/** A button of the design, at its full size, for what cannot be done yet: off, and it says so. */
export const NotBuiltButton = (props: {
  readonly text: ReactNode;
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
  readonly text: ReactNode;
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
