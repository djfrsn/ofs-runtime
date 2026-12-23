/**
 * The gates that wait on a person, a card each: the gate and its task, what the gate asks and how
 * long it has waited. The whole card is a link to the task at its gate, and says so on a button.
 */
import { GateName } from "./answer-list.tsx";
import { agoText, timeText } from "./format.ts";
import "./open-gates.css";
import { addressOf, type Place } from "./place.ts";

export interface OpenGate {
  readonly id: string;
  /** The task at its gate. */
  readonly to: Place;
  /** The task's name, alone. */
  readonly text: string;
  /** All it is known by, as the title of its name; without it, the name. */
  readonly title?: string | undefined;
  /** The gate's name, an identifier. */
  readonly gate: string;
  /** What the gate asks, as it was written: text, never markup. */
  readonly question: string;
  /** When the gate opened. */
  readonly at: string;
}

/** `waiting 12m`; a gate that has just opened and one of the day before say so in words. */
export function waitingText(at: string, now: string): string {
  const ago = agoText(at, now);
  if (ago === "now") return "waiting under a minute";
  return ago === "yesterday" ? "waiting since yesterday" : `waiting ${ago}`;
}

function Card(props: {
  readonly gate: OpenGate;
  readonly now: string;
  readonly action: string;
}) {
  const { gate, now, action } = props;
  const question = gate.question.trim();
  return (
    <li>
      <a
        className="ofs-waits-one"
        href={addressOf(gate.to)}
        title={gate.title ?? gate.text}
      >
        <span className="ofs-waits-mark" aria-hidden="true" />
        <span className="ofs-waits-main">
          <span className="ofs-waits-head">
            <GateName name={gate.gate} />
            <span className="ofs-waits-name">{gate.text}</span>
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
      </a>
    </li>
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
}) {
  const { label, gates, now, action, empty } = props;
  if (gates.length === 0)
    return (
      <p className="ofs-waits-empty" role="status">
        {empty}
      </p>
    );
  return (
    <ul className="ofs-waits" aria-label={label}>
      {gates.map((gate) => (
        <Card key={gate.id} gate={gate} now={now} action={action} />
      ))}
    </ul>
  );
}
