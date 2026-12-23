/**
 * The card of one plugin that is enabled for a factory: its name and how its deliveries stand, what
 * could be done with it (drawn off, the control room changes nothing of a plugin), a few facts side
 * by side, one line of what it adds, and under that what a person should know of it now.
 */
import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";
import "./plugin-card.css";
import type { State } from "./state-mark.tsx";
import { StatusPill } from "./pill.tsx";

interface CardFact {
  readonly label: string;
  readonly value: string;
  /** More of the value, as its title: the whole time of what is said as an age. */
  readonly detail?: string;
  /** Nothing is recorded for it. */
  readonly quiet?: boolean;
}

interface Count {
  readonly count: number;
  /** What is counted, after the number. */
  readonly of: string;
}

export interface PluginNote {
  /** Names the note among those of its card. */
  readonly id: string;
  readonly tone: "warn" | "fail";
  readonly text: string;
  /** Under the text: the command that puts it right. */
  readonly next?: ReactNode;
}

/** The cards, one below the other. */
export const PluginCards = (props: {
  /** What they are the plugins of, for who does not see where they stand. */
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <ul className="ofs-plugins" aria-label={props.label}>
    {props.children}
  </ul>
);

export function PluginCard(props: {
  readonly name: string;
  /** Its id and version, quieter, after the state. */
  readonly id: string;
  readonly state: {
    readonly state: State;
    readonly word: string;
    readonly detail?: string;
  };
  /** What could be done with it, at the end of its head. */
  readonly acts?: ReactNode;
  readonly facts: readonly CardFact[];
  /** One line under the facts: what the line is of, and its counts. */
  readonly line?: { readonly label: string; readonly counts: readonly Count[] };
  readonly notes?: readonly PluginNote[];
}) {
  const { name, id, state, acts, facts, line, notes = [] } = props;
  return (
    <li className="ofs-plugin">
      <div className="ofs-plugin-head">
        <div className="ofs-plugin-named">
          <h3 className="ofs-plugin-name">{name}</h3>
          <StatusPill
            bare
            state={state.state}
            word={state.word}
            {...(state.detail !== undefined && { detail: state.detail })}
          />
          <span className="ofs-plugin-id">{id}</span>
        </div>
        {acts !== undefined && <div className="ofs-plugin-acts">{acts}</div>}
      </div>
      <dl className="ofs-plugin-facts">
        {facts.map(({ label, value, detail, quiet = false }) => (
          <div key={label} className="ofs-plugin-fact">
            <dt>{label}</dt>
            <dd data-quiet={quiet} title={detail}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {line !== undefined && (
        <p className="ofs-plugin-line">
          <span className="ofs-plugin-line-label">{line.label}</span>
          {line.counts.map(({ count, of }, at) => (
            <span key={of}>
              {at > 0 && (
                <span className="ofs-plugin-dot" aria-hidden="true">
                  ·{" "}
                </span>
              )}
              <span className="ofs-plugin-count">
                {count.toLocaleString("en-US")}
              </span>{" "}
              {of}
            </span>
          ))}
        </p>
      )}
      {notes.length > 0 && (
        <div className="ofs-plugin-notes">
          {notes.map(({ id: note, tone, text, next }) => (
            <div key={note} className="ofs-plugin-note" data-tone={tone}>
              <Icon name={tone === "warn" ? "warning" : "close"} size="small" />
              <div className="ofs-plugin-note-words">
                <span>
                  <span className="kit-spoken">
                    {tone === "warn" ? "Warning: " : "Failed: "}
                  </span>
                  {text}
                </span>
                {next}
              </div>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}
