/**
 * Settings that a file of the factory sets and the control room only shows: the ways of one thing
 * as cards or as segments, a line of text, where it is set, and what follows from it. Nothing here
 * can be worked. A control that is `set` says so in its tooltip; one that is not is drawn as it
 * will be, with nothing chosen.
 */
import type { ReactNode } from "react";
import "./declared.css";
import { Icon } from "./icon.tsx";
import { Off } from "./off.tsx";
import { Tooltip } from "./tooltip.tsx";

const NOT_BUILT = "Not built yet";
const FILE = "factory.yaml";

/** What the tooltip of a control says. */
const why = (set: boolean) =>
  set ? `Set in ${FILE}, so it can't be changed here` : NOT_BUILT;

/** The line under a section's title, no wider than it reads well. */
export const DeclaredLead = (props: { readonly text: string }) => (
  <span className="ofs-declared-lead">{props.text}</span>
);

/** The room of a setting's row under the lead. */
export const DeclaredRow = (props: { readonly children: ReactNode }) => (
  <div className="ofs-declared-row">{props.children}</div>
);

interface DeclaredOption {
  readonly value: string;
  readonly label: string;
  /** A quiet word after the label: that it is the default. */
  readonly aside?: string;
  readonly detail: string;
  /** What belongs to this way alone, in its card. */
  readonly more?: ReactNode;
}

interface DeclaredProps {
  /** The file sets it. */
  readonly set: boolean;
  /** What is set; none where the file does not say, or says something this page does not know. */
  readonly chosen: string | undefined;
}

/** The ways of one thing as cards: side by side, or each `across` the whole column. */
export const DeclaredOptions = (
  props: DeclaredProps & {
    /** The question the options answer. */
    readonly legend: string;
    readonly across?: boolean;
    readonly options: readonly DeclaredOption[];
  },
) => (
  <div
    className="ofs-declared-options"
    role="radiogroup"
    aria-label={props.legend}
    data-set={props.set}
    data-across={props.across}
  >
    {props.options.map(({ value, label, aside, detail, more }) => (
      <div
        key={value}
        className="ofs-declared-option"
        data-chosen={value === props.chosen}
        data-more={more !== undefined}
      >
        <Tooltip text={why(props.set)}>
          <button
            type="button"
            role="radio"
            className="ofs-declared-radio"
            aria-checked={value === props.chosen}
            aria-disabled
          >
            <span className="ofs-declared-mark" aria-hidden="true" />
            <span className="ofs-declared-words">
              <span className="ofs-declared-name">
                {label}
                {aside !== undefined && (
                  <span className="ofs-declared-aside"> · {aside}</span>
                )}
              </span>
              <span className="ofs-declared-detail">{detail}</span>
            </span>
          </button>
        </Tooltip>
        {more !== undefined && <div className="ofs-declared-more">{more}</div>}
      </div>
    ))}
  </div>
);

/** The ways of one thing in a word each, at the end of a setting's row. */
export const DeclaredSegments = (
  props: DeclaredProps & {
    readonly legend: string;
    readonly options: readonly {
      readonly value: string;
      readonly label: string;
    }[];
  },
) => (
  <div
    className="ofs-declared-segments"
    role="radiogroup"
    aria-label={props.legend}
  >
    {props.options.map(({ value, label }) => (
      <Tooltip key={value} text={why(props.set)}>
        <button
          type="button"
          role="radio"
          className="ofs-declared-segment"
          aria-checked={value === props.chosen}
          aria-disabled
        >
          {label}
        </button>
      </Tooltip>
    ))}
  </div>
);

/** A line of text at the end of a setting's row. */
export const DeclaredField = (props: {
  readonly label: string;
  readonly set: boolean;
  readonly value: string;
}) => (
  <Tooltip text={why(props.set)}>
    <input
      className="ofs-declared-field"
      aria-label={props.label}
      data-set={props.set}
      aria-disabled
      readOnly
      value={props.value}
    />
  </Tooltip>
);

const DeclaredCode = (props: { readonly text: string }) => (
  <code className="ofs-declared-code">{props.text}</code>
);

/** Where it is set, and the way there. */
export const DeclaredIn = (props: {
  /** The line of the file, where it has one. */
  readonly line: number | undefined;
  /** What is set there, read to who does not see where the button stands. */
  readonly about: string;
}) => (
  <div className="ofs-declared-bar">
    <span className="ofs-declared-bar-set">
      <Icon name="lock" size="small" />
      <span className="ofs-declared-bar-words">
        Set in{" "}
        <DeclaredCode
          text={props.line === undefined ? FILE : `${FILE}:${props.line}`}
        />
        , so it can't be changed here.
      </span>
    </span>
    <Off
      size="setting"
      text="Open in editor"
      about={`opens the factory's file where ${props.about} is set`}
    />
  </div>
);

/** A script the file names, in the card of the way that runs it. */
export const DeclaredScript = (props: { readonly script: string }) => (
  <div className="ofs-declared-script">
    <Icon name="file" size="small" />
    <DeclaredCode text={props.script} />
    <span>
      read-only here · named in{" "}
      <code className="ofs-declared-script-file">{FILE}</code>
    </span>
    <Off
      size="setting"
      text="Open in editor"
      about="opens the script in an editor"
    />
  </div>
);

/** What follows from what is set: `warn` for something a person should know before relying on it. */
export const DeclaredNotice = (props: {
  readonly tone?: "warn";
  readonly children: ReactNode;
}) => (
  <p className="ofs-declared-notice" data-tone={props.tone}>
    <Icon name={props.tone === "warn" ? "warning" : "info"} size="small" />
    <span>{props.children}</span>
  </p>
);

/** How it reads where it is written: a title, and the line it is about at the end. */
export const DeclaredPreview = (props: {
  readonly title: string;
  readonly text: string;
  readonly last: string;
}) => (
  <div className="ofs-declared-preview">
    <p className="ofs-declared-preview-title">{props.title}</p>
    <p className="ofs-declared-preview-text">
      {props.text}
      {"\n\n"}
      <span className="ofs-declared-preview-last">{props.last}</span>
    </p>
  </div>
);
