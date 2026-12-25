/**
 * The gates that wait on a person, a card each: the gate and its task, what the gate asks and how
 * long it has waited. The whole card is a link to the task at its gate, and says so on a button.
 * Where a gate can be answered in its card, a second button beside that link opens a form under it.
 */
import type { ReactNode } from "react";
import { GateName } from "./answer-list.tsx";
import { Button } from "./button.tsx";
import { agoText, timeText } from "./format.ts";
import "./open-gates.css";
import { addressOf, type Place } from "./place.ts";
import { PullNamed, type ShownPull } from "./pull-mark.tsx";
import { type Titled, TitleLink } from "./title.tsx";

/** With what its task is called. */
export interface OpenGate extends Titled {
  readonly id: string;
  /** The task at its gate. */
  readonly to: Place;
  /** The gate's name, an identifier. */
  readonly gate: string;
  /** What the gate asks, as it was written: text, never markup. */
  readonly question: string;
  /** The pull request of its task, which leads to the forge. */
  readonly pull?: ShownPull | undefined;
  /** When the gate opened. */
  readonly at: string;
}

/** `waiting 12m`; a gate that has just opened and one of the day before say so in words. */
export function waitingText(at: string, now: string): string {
  const ago = agoText(at, now);
  if (ago === "now") return "waiting under a minute";
  return ago === "yesterday" ? "waiting since yesterday" : `waiting ${ago}`;
}

/** Answering a gate where it is listed: one form at a time, under the card of its gate. */
export interface Answering {
  /** The id of the gate whose form is shown; none without it. */
  readonly open: string | undefined;
  /** Shows the form of a gate, or with `undefined` none. */
  readonly onOpen: (id: string | undefined) => void;
  /** The form of the gate that is shown, drawn under its card. */
  readonly form: ReactNode;
}

function Card(props: {
  readonly gate: OpenGate;
  readonly now: string;
  readonly action: string;
  readonly answering: Answering | undefined;
}) {
  const { gate, answering } = props;
  const pull = gate.pull !== undefined && <PullNamed pull={gate.pull} />;
  const pulled = gate.pull !== undefined || undefined;
  if (answering === undefined)
    return (
      <li className="ofs-waits-place" data-pull={pulled}>
        <Leading {...props} />
        {pull}
      </li>
    );
  const open = answering.open === gate.id;
  const formId = `ofs-waits-form-${gate.id}`;
  return (
    <li>
      <div className="ofs-waits-card" data-open={open}>
        <div className="ofs-waits-row ofs-waits-place" data-pull={pulled}>
          <Leading {...props} />
          {pull}
          <Button
            size="row"
            aria-expanded={open}
            aria-controls={open ? formId : undefined}
            onClick={() => answering.onOpen(open ? undefined : gate.id)}
          >
            Answer
            <span className="kit-spoken">: {gate.text}</span>
          </Button>
        </div>
        {open && (
          <div
            id={formId}
            className="ofs-waits-form"
            role="group"
            aria-label={`Answer the gate ${gate.gate} of ${gate.text}`}
          >
            {answering.form}
          </div>
        )}
      </div>
    </li>
  );
}

/** The card as a link: what waits, and the button that says where it leads. */
function Leading(props: {
  readonly gate: OpenGate;
  readonly now: string;
  readonly action: string;
}) {
  const { gate, now, action } = props;
  const question = gate.question.trim();
  return (
    <TitleLink of={gate} className="ofs-waits-one" href={addressOf(gate.to)}>
      {(title) => (
        <>
          <span className="ofs-waits-mark" aria-hidden="true" />
          <span className="ofs-waits-main">
            <span className="ofs-waits-head">
              <GateName name={gate.gate} />
              <span className="ofs-waits-name">{title}</span>
            </span>
            <span className="ofs-waits-about" title={question}>
              {question !== "" && `${question} · `}
              <time dateTime={gate.at} title={timeText(gate.at)}>
                {waitingText(gate.at, now)}
              </time>
            </span>
          </span>
          <span className="ofs-waits-go">
            {action}
            <span className="kit-spoken">: {gate.text}</span>
          </span>
        </>
      )}
    </TitleLink>
  );
}

/** The cards in the order given; with none, what `empty` says. */
export function OpenGates(props: {
  readonly label: string;
  readonly gates: readonly OpenGate[];
  /** The moment the gates are of: how long each has waited is counted from it. */
  readonly now: string;
  /** What the button on a card says: where the card leads. */
  readonly action: string;
  readonly empty: string;
  /** Without it a card only leads to its task. */
  readonly answering?: Answering | undefined;
}) {
  const { label, gates, now, action, empty, answering } = props;
  if (gates.length === 0)
    return (
      <p className="ofs-waits-empty" role="status">
        {empty}
      </p>
    );
  return (
    <ul className="ofs-waits" aria-label={label}>
      {gates.map((gate) => (
        <Card
          key={gate.id}
          gate={gate}
          now={now}
          action={action}
          answering={answering}
        />
      ))}
    </ul>
  );
}
