/**
 * The gates that were answered, a row each: the gate and its task, which the row leads to, the
 * answer and who gave it, the words of the answer, and how long ago.
 */
import { type ReactNode, useState } from "react";
import "./answer-list.css";
import { agoText, timeText } from "./format.ts";
import { Icon } from "./icon.tsx";
import { Chip } from "./pill.tsx";
import { addressOf, type Place } from "./place.ts";
import { PullNamed, type ShownPull } from "./pull-mark.tsx";

/** The name of a gate, an identifier, beside the task it is of. */
export const GateName = ({ name }: { readonly name: string }) => (
  <span className="ofs-gate-name" title={name}>
    <span className="kit-spoken">Gate </span>
    {name}
  </span>
);

/** Who gave an answer, as the row draws it. */
export interface Answerer {
  /** A person, something that is not one (a delegate, a script), or nobody the record names. */
  readonly kind: "person" | "other" | "none";
  /** Absent where the record has no name. */
  readonly name?: string | undefined;
  /** The rest of it in words: how the answer came, or that it is not recorded. */
  readonly how: string;
}

export interface AnswerRow {
  readonly id: string;
  /** The task the gate was of. */
  readonly to: Place;
  /** The task's name, alone. */
  readonly text: string;
  /** All it is known by, as the title of its name; without it, the name. */
  readonly title?: string | undefined;
  /** The gate's name, an identifier. */
  readonly gate: string;
  /** The answer in the gate's own word; what the gate asked is its title. */
  readonly answer: string;
  /** Where the answer sent the task, where that is known: on, or back to work. */
  readonly sent?: "on" | "back" | undefined;
  readonly question: string;
  readonly who: Answerer;
  /** The words of the answer, as they were written. */
  readonly note?: string | undefined;
  /** How the task came to be, in a word, and more of that as the word's title. */
  readonly start?:
    | { readonly text: string; readonly detail: string }
    | undefined;
  /** The pull request of the task, which leads to the forge. */
  readonly pull?: ShownPull | undefined;
  /** When it was answered; null where nobody recorded it. */
  readonly at: string | null;
  /** How long the gate had waited, in words; in the title of the time. */
  readonly waited?: string | undefined;
}

/** Words longer than this, or of more lines, are cut until the reader asks for all of them. */
const NOTE_LENGTH = 280;
const NOTE_LINES = 4;

/** The start of a long text: whole lines where it has many, and else up to the last whole word. */
export function cutNote(text: string): string | undefined {
  const lines = text.split("\n");
  const some = lines.slice(0, NOTE_LINES).join("\n");
  if (some.length <= NOTE_LENGTH)
    return lines.length > NOTE_LINES ? some : undefined;
  const cut = some.slice(0, NOTE_LENGTH);
  const word = cut.lastIndexOf(" ");
  return word > NOTE_LENGTH / 2 ? cut.slice(0, word) : cut;
}

/** The words of an answer, in quotes. They are text, whatever they hold. */
function Note(props: { readonly text: string; readonly about: string }) {
  const [all, setAll] = useState(false);
  const cut = cutNote(props.text);
  // The dots of a sentence's end are not doubled by the mark of the cut.
  const shown =
    all || cut === undefined ? props.text : `${cut.replace(/[\s.…]+$/, "")}…`;
  return (
    <>
      <blockquote className="ofs-answers-note">“{shown}”</blockquote>
      {cut !== undefined && (
        <button
          type="button"
          className="ofs-answers-all"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show less" : "Show all of it"}
          <span className="kit-spoken">: the answer for {props.about}</span>
        </button>
      )}
    </>
  );
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_OF_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const DAY_OF_ANY_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** `1h ago`, `Yesterday`, `4d ago`, and from a week on the day: `Nov 24`, with its year when it is another. */
export function sinceText(at: string, now: string): string {
  const [then, today] = [new Date(at), new Date(now)];
  if (today.getTime() - then.getTime() >= WEEK_MS)
    return then.getFullYear() === today.getFullYear()
      ? DAY_OF_YEAR.format(then)
      : DAY_OF_ANY_YEAR.format(then);
  const ago = agoText(at, now);
  if (ago === "now") return "just now";
  return ago === "yesterday" ? "Yesterday" : `${ago} ago`;
}

/** How long ago; a time nobody recorded says so. */
function Since(props: {
  readonly at: string | null;
  readonly now: string;
  readonly waited: string | undefined;
}) {
  const { at, now, waited } = props;
  if (at === null)
    return <span className="ofs-answers-time">not recorded</span>;
  const words = sinceText(at, now);
  const more = waited === undefined ? "" : ` · waited ${waited}`;
  return (
    <time
      className="ofs-answers-time"
      dateTime={at}
      title={timeText(at) + more}
    >
      {words}
      {waited !== undefined && (
        <span className="kit-spoken">, after it waited {waited}</span>
      )}
    </time>
  );
}

function Who({ who }: { readonly who: Answerer }) {
  const { kind, name, how } = who;
  return (
    <span className="ofs-answers-who">
      <span className="ofs-answers-mark" data-kind={kind} aria-hidden="true">
        {kind === "person" && (name ?? "").trim().charAt(0).toUpperCase()}
        {kind === "other" && <Icon name="workers" size="micro" />}
      </span>
      <span className="ofs-answers-by" data-kind={kind}>
        {name !== undefined && (
          <>
            <span className="ofs-answers-by-name" data-mono={kind === "other"}>
              {name}
            </span>{" "}
            ·{" "}
          </>
        )}
        {how}
      </span>
    </span>
  );
}

function Row(props: { readonly row: AnswerRow; readonly now: string }) {
  const { row, now } = props;
  const { text, title, gate, answer, sent, question, who, note, start } = row;
  return (
    <li className="ofs-answers-row">
      <div className="ofs-answers-main">
        <div className="ofs-answers-head">
          <Icon name="gate" size="small" />
          <span className="ofs-answers-of">
            <GateName name={gate} />
            <a
              className="ofs-answers-name"
              href={addressOf(row.to)}
              title={title ?? text}
            >
              {text}
            </a>
            {start !== undefined && (
              <Chip text={start.text} detail={start.detail} />
            )}
            {row.pull !== undefined && <PullNamed pull={row.pull} />}
          </span>
        </div>
        <p className="ofs-answers-facts">
          <span className="ofs-answers-given" data-sent={sent} title={question}>
            {sent === "on" && <Icon name="check" size="micro" />}
            {sent === "back" && <Icon name="back" size="micro" />}
            <span>
              <span className="kit-spoken">Answer: </span>
              {answer.charAt(0).toUpperCase() + answer.slice(1)}
            </span>
            {sent !== undefined && (
              <span className="kit-spoken">
                {sent === "on"
                  ? ", which sent the task on"
                  : ", which sent the task back"}
              </span>
            )}
          </span>
          <Who who={who} />
        </p>
        {note !== undefined && note !== "" && (
          <div className="ofs-answers-words">
            <Note text={note} about={text} />
          </div>
        )}
      </div>
      <Since at={row.at} now={now} waited={row.waited} />
    </li>
  );
}

/**
 * The rows in the order given, in one card, over a foot that says how many of them these are, with
 * the button that brings more at its end.
 */
export function AnswerList(props: {
  /** What the rows are; the card's accessible name. */
  readonly label: string;
  readonly rows: readonly AnswerRow[];
  /** The moment the rows are of: how long ago is counted from it. */
  readonly now: string;
  /** How many of how many these are, in words. */
  readonly foot: string;
  /** What brings more of them. */
  readonly more?: ReactNode;
}) {
  const { label, rows, now, foot, more } = props;
  return (
    <section className="ofs-answers" aria-label={label}>
      <ul className="ofs-answers-rows">
        {rows.map((row) => (
          <Row key={row.id} row={row} now={now} />
        ))}
      </ul>
      <div className="ofs-answers-foot">
        <span className="ofs-answers-foot-words" role="status">
          {foot}
        </span>
        {more}
      </div>
    </section>
  );
}
