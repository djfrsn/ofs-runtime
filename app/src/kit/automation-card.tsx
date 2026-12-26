/**
 * What starts work by itself, as the Automations board draws it: one automation as a card of the
 * list, the line over the list that says whether the runner runs, a switch of the design that
 * cannot be worked yet, and a text that came from outside, whole.
 */
import type { ReactNode } from "react";
import { Switch } from "./choice.tsx";
import { Icon } from "./icon.tsx";
import { PlainPill } from "./record.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./card.css";
import "./automation-card.css";

export interface AutomationFact {
  readonly label: string;
  readonly value: string;
  /** The value says that something is not as it should be. */
  readonly tone?: "warn" | "fail";
  /** More of it, as its title. */
  readonly detail?: string;
}

/** The picture of an automation, as the design draws it: by what fires it or what it is for. */
export type AutomationTile = "sun" | "bars" | "trophy" | "hook" | "poll";

const TILE_ICON = {
  sun: "sun",
  bars: "metrics",
  trophy: "benchmarks",
  hook: "branch",
  poll: "search",
} as const;

/** One line of words; what stands between two code marks is drawn as code, without them. */
const CodeMarks = ({ text }: { readonly text: string }) =>
  [...text.matchAll(/`([^`]+)`|[^`]+|`/g)].map(({ 0: part, 1: code, index }) =>
    code === undefined ? part : <code key={index}>{code}</code>,
  );

export function AutomationCard(props: {
  readonly tile: AutomationTile;
  readonly name: string;
  /** The address its name leads to. */
  readonly to?: string | undefined;
  /** What fires it and when, in a pill beside its name. */
  readonly fires: string;
  readonly about: string;
  readonly facts: readonly AutomationFact[];
  /** Its file, by its name in the factory. */
  readonly file: string;
  /** It does not fire: drawn a little fainter. */
  readonly quiet?: boolean;
  /** At the card's end: what can be done with it. */
  readonly end?: ReactNode;
}) {
  const { name, to, about, facts } = props;
  return (
    <section
      className="kit-box ofs-automation-card"
      aria-label={name}
      data-quiet={props.quiet || undefined}
    >
      <span className="ofs-automation-tile" data-tile={props.tile}>
        <Icon name={TILE_ICON[props.tile]} />
      </span>
      <div className="ofs-automation-words">
        <div className="ofs-automation-line">
          <h2 className="ofs-automation-name" title={name}>
            {to === undefined ? name : <a href={to}>{name}</a>}
          </h2>
          <PlainPill text={props.fires} />
        </div>
        {about !== "" && (
          <p className="ofs-automation-about" title={about.replaceAll("`", "")}>
            <CodeMarks text={about} />
          </p>
        )}
        <div className="ofs-automation-facts">
          {facts.map(({ label, value, tone, detail }) => (
            <span key={label} title={detail ?? `${label}: ${value}`}>
              {label}: <b data-tone={tone}>{value}</b>
            </span>
          ))}
          <span className="ofs-automation-file" title={props.file}>
            {props.file}
          </span>
        </div>
      </div>
      {props.end !== undefined && (
        <div className="ofs-automation-end">{props.end}</div>
      )}
    </section>
  );
}

/** A line between two controls at a card's end. */
export const EndRule = () => <hr aria-hidden="true" />;

/** Whether the runner runs, what that means for what is listed, and a note at the line's end. */
export const RunnerLine = (props: {
  readonly on: boolean;
  /** `Runner online`. */
  readonly title: string;
  /** After the title: how many it polls. */
  readonly text: string;
  readonly note: string;
}) => (
  <div className="ofs-runner-line">
    <span className="ofs-runner-dot" data-on={props.on || undefined} />
    <p>
      <b>{props.title}</b> · {props.text}
    </p>
    <span className="ofs-runner-note">
      <Icon name="info" size="small" />
      {props.note}
    </span>
  </div>
);

const kept = () => undefined;

/**
 * A switch of the design that the control room cannot work yet: it shows what is so, takes the
 * focus, says "Not built yet", and stays as it is when it is pressed.
 */
export const OffSwitch = (props: {
  readonly label: string;
  readonly checked: boolean;
}) => (
  <Tooltip text="Not built yet">
    <span className="ofs-off-switch">
      <Switch
        label={props.label}
        checked={props.checked}
        onChange={kept}
        aria-disabled
        aria-description="Not built yet"
      />
    </span>
  </Tooltip>
);

/** A text that came from outside (a command's output, a tracker's words): plain, whole, scrolled in place. */
export const OutsideText = (props: {
  /** What the text is: its accessible name. */
  readonly label: string;
  readonly text: string;
}) => (
  // It takes the focus: a box that scrolls is reached by the keyboard too.
  <pre className="ofs-outside-text" aria-label={props.label} tabIndex={0}>
    {props.text}
  </pre>
);
