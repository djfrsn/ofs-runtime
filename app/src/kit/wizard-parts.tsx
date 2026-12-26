/**
 * The lists of a first-run step and the pictures of its right half (boards Wiz1 to Wiz4). A list
 * says what is so on this machine; a picture shows what the step makes, from the same answers.
 */
import { Fragment, type ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import { addressOf, type Place } from "./place.ts";
import { Tooltip } from "./tooltip.tsx";
import { WizardTile, type WizardTint } from "./wizard.tsx";
import "./wizard-parts.css";

const NOT_BUILT = "Not built yet";

/** The place of a search over the rows of a list, which is not built: it takes no words. */
export const WizardSearchOff = (props: { readonly text: string }) => (
  <div className="kit-wparts-search">
    <Tooltip text={NOT_BUILT}>
      <span
        className="kit-wparts-search-box"
        tabIndex={0}
        role="searchbox"
        aria-label={props.text}
        aria-disabled="true"
      >
        <Icon name="search" />
        {props.text}
      </span>
    </Tooltip>
  </div>
);

export const WizardRows = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <ul className="kit-wparts-rows" aria-label={props.label}>
    {props.children}
  </ul>
);

/** One thing of a list that is there or is not, with what is said of it and what fixes it. */
export const WizardRow = (props: {
  readonly name: string;
  readonly note: string;
  /** Whether it is there: the mark of a box that is ticked. */
  readonly on: boolean;
  readonly end?: ReactNode;
  /** Under the row: the field that fixes what it lacks. */
  readonly children?: ReactNode;
}) => (
  <li data-on={props.on}>
    <div className="kit-wparts-row">
      <span className="kit-wparts-check" data-on={props.on}>
        <Icon name="check" />
      </span>
      <span className="kit-wparts-names">
        <b>{props.name}</b>
        <span>{props.note}</span>
      </span>
      {props.end}
    </div>
    {props.children !== undefined && props.children !== false && (
      <div className="kit-wparts-fix">{props.children}</div>
    )}
  </li>
);

/** A field with the button that sends it beside it. */
export const WizardFixLine = (props: {
  readonly field: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="kit-wparts-fix-line">
    <div>{props.field}</div>
    {props.children}
  </div>
);

export const WizardRowsFoot = (props: { readonly children: ReactNode }) => (
  <div className="kit-wparts-rows-foot">{props.children}</div>
);

const AVATARS: readonly IconName[] = [
  "stage",
  "spec",
  "settings",
  "workers",
  "transition",
  "blueprint",
];

/** The pictures a factory could take as its own, which is not built: none can be chosen. */
export const WizardAvatarsOff = (props: { readonly labelledBy: string }) => (
  <div
    className="kit-wparts-avatars"
    role="group"
    aria-labelledby={props.labelledBy}
  >
    {AVATARS.map((icon, at) => (
      <Tooltip key={icon} text={NOT_BUILT}>
        <button
          type="button"
          className="kit-wparts-avatar"
          data-at={at}
          aria-disabled="true"
          aria-label={`Avatar ${at + 1}`}
        >
          <Icon name={icon} />
        </button>
      </Tooltip>
    ))}
  </div>
);

export interface LegendItem {
  readonly icon: IconName;
  readonly tint: WizardTint;
  readonly title: string;
  readonly text: string;
}

export const WizardLegend = (props: {
  readonly items: readonly LegendItem[];
}) => (
  <ul className="kit-wparts-legend">
    {props.items.map(({ icon, tint, title, text }) => (
      <li key={title}>
        <WizardTile icon={icon} tint={tint} size="small" />
        <span>
          <b>{title}</b>
          <span>{text}</span>
        </span>
      </li>
    ))}
  </ul>
);

export interface CheckItem {
  readonly state: "ok" | "warn";
  readonly label: string;
  readonly detail: string;
}

export const WizardChecks = (props: {
  readonly label: string;
  readonly items: readonly CheckItem[];
}) => (
  <ul className="kit-wparts-checks" aria-label={props.label}>
    {props.items.map(({ state, label, detail }) => (
      <li key={label} data-state={state}>
        <Icon name={state === "ok" ? "end" : "warning"} />
        <span>
          <span className="kit-spoken">
            {state === "ok" ? "Passes: " : "Needs attention: "}
          </span>
          {label}
        </span>
        <span title={detail}>{detail}</span>
      </li>
    ))}
  </ul>
);

/** What stands under a list inside its card. */
export const WizardUnder = (props: { readonly children: ReactNode }) => (
  <div className="kit-wparts-under">{props.children}</div>
);

/** One row under the rows of a card: a command that takes the room, and a button as high at its end. */
export const WizardUnderRow = (props: { readonly children: ReactNode }) => (
  <div className="kit-wparts-under-row">{props.children}</div>
);

export const WizardNote = (props: { readonly text: string }) => (
  <span className="kit-wparts-note">{props.text}</span>
);

/** A switch that is not built: it is off and cannot be turned. */
export const WizardSwitchOff = (props: { readonly label: string }) => (
  <Tooltip text={NOT_BUILT}>
    <button
      type="button"
      className="kit-wparts-switch"
      role="switch"
      aria-checked="false"
      aria-disabled="true"
      aria-label={props.label}
    >
      <i />
    </button>
  </Tooltip>
);

/** The squares that come down the paper of the first picture. */
export const PictureSpots = () => (
  <div className="kit-wparts-spots" aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
    <i />
    <i />
  </div>
);

export interface PictureLine {
  readonly name: string;
  readonly text: string;
  readonly state?: "ok" | "off";
}

/** A card with a name, a tag and a few lines, on two cards that lie behind it. */
export const PictureFile = (props: {
  readonly icon: IconName;
  readonly name: string;
  readonly tag: string;
  readonly lines: readonly PictureLine[];
  readonly under: string;
}) => (
  <div className="kit-wparts-stack">
    <div className="kit-wparts-card kit-wparts-behind" aria-hidden="true" />
    <div
      className="kit-wparts-card kit-wparts-behind"
      data-at="2"
      aria-hidden="true"
    />
    <div className="kit-wparts-card">
      <div className="kit-wparts-head">
        <span className="kit-wparts-head-tile">
          <Icon name={props.icon} />
        </span>
        <b>{props.name}</b>
        <span className="kit-wparts-tag">{props.tag}</span>
      </div>
      <ul className="kit-wparts-lines">
        {props.lines.map(({ name, text, state }) => (
          <li key={name} data-state={state}>
            <code>{name}</code>
            {text}
          </li>
        ))}
      </ul>
      <div className="kit-wparts-under-line">{props.under}</div>
    </div>
  </div>
);

/** A small card at the right: what was found, and how much of it. */
export const PictureChip = (props: {
  readonly text: string;
  readonly value: string;
  readonly state: "ok" | "warn";
}) => (
  <div className="kit-wparts-card kit-wparts-chip" data-state={props.state}>
    {props.text}
    <b>
      {props.state === "ok" && <Icon name="check" size="small" />}
      {props.value}
    </b>
  </div>
);

export const PictureCaption = (props: { readonly text: string }) => (
  <div className="kit-wparts-caption">{props.text}</div>
);

const SIDE_ITEMS: ReadonlyArray<readonly [IconName, string, boolean]> = [
  ["add", "New task", false],
  ["tasks", "Tasks", true],
  ["blueprint", "Blueprint", false],
];

/** How a factory stands in the sidebar. */
export const PictureSidebar = (props: {
  readonly name: string;
  readonly note: string;
}) => (
  <div className="kit-wparts-card kit-wparts-side">
    <div className="kit-wparts-head">
      <span className="kit-wparts-head-tile" data-size="side">
        <Icon name="factory" />
      </span>
      <span className="kit-wparts-side-names">
        <b>{props.name}</b>
        <span>{props.note}</span>
      </span>
    </div>
    <div className="kit-wparts-side-items" aria-hidden="true">
      {SIDE_ITEMS.map(([icon, label, on]) => (
        <span key={label} data-on={on}>
          <Icon name={icon} />
          {label}
        </span>
      ))}
    </div>
  </div>
);

/** The repositories that have a folder on this machine, one card each; else why there is none. */
export const PictureRepos = (props: {
  readonly names: readonly string[];
  readonly none: string;
}) => (
  <div className="kit-wparts-repos">
    {props.names.map((name) => (
      <div key={name} className="kit-wparts-card kit-wparts-repo">
        <Icon name="folder" />
        <code>{name}</code>
        <b>
          <Icon name="check" size="small" />
          local
        </b>
      </div>
    ))}
    {props.names.length === 0 && (
      <div className="kit-wparts-card kit-wparts-repo">{props.none}</div>
    )}
  </div>
);

export interface SummaryTerm {
  readonly term: string;
  readonly value: ReactNode;
  readonly mono?: boolean;
  /** Nothing is known of it: the value says why, quieter. */
  readonly off?: boolean;
}

/** What a factory is on this machine, in a few terms, with whether a runner is alive. */
export const PictureSummary = (props: {
  readonly name: string;
  readonly note: string;
  readonly runner: boolean;
  readonly terms: readonly SummaryTerm[];
}) => (
  <div className="kit-wparts-stack">
    <div
      className="kit-wparts-card kit-wparts-behind"
      data-whole="true"
      aria-hidden="true"
    />
    <div className="kit-wparts-card kit-wparts-summary">
      <div className="kit-wparts-head">
        <span className="kit-wparts-head-tile" data-size="side">
          <Icon name="factory" />
        </span>
        <span className="kit-wparts-side-names">
          <b>{props.name}</b>
          <span>{props.note}</span>
        </span>
        <span className="kit-wparts-online" data-on={props.runner}>
          <i />
          {props.runner ? "Runner online" : "Runner offline"}
        </span>
      </div>
      <dl className="kit-wparts-terms">
        {props.terms.map(({ term, value, mono, off }) => (
          <Fragment key={term}>
            <dt>{term}</dt>
            <dd data-mono={mono} data-off={off}>
              {value}
            </dd>
          </Fragment>
        ))}
      </dl>
    </div>
  </div>
);

/** What comes after the steps, as a card that leads there. */
export const PictureNext = (props: {
  readonly title: string;
  readonly text: string;
  readonly to: Place;
}) => (
  <a className="kit-wparts-card kit-wparts-next" href={addressOf(props.to)}>
    <span className="kit-wparts-head-tile" data-tint="second">
      <Icon name="add" />
    </span>
    <span className="kit-wparts-side-names">
      <b>{props.title}</b>
      <span>{props.text}</span>
    </span>
  </a>
);

export interface FlowStage {
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  /** The gates that may stop a task at it. */
  readonly gates: readonly string[];
  /** A stage that holds others: they are drawn in its box. */
  readonly group?: {
    readonly worker: string;
    readonly stages: readonly FlowStage[];
  };
}

function Stages({ stages }: { readonly stages: readonly FlowStage[] }) {
  return stages.map((stage, at) => (
    <div key={stage.name} className="kit-wparts-contents">
      {at > 0 && <i className="kit-wparts-wire" />}
      {stage.group === undefined ? (
        <div className="kit-wparts-stage">
          <code title={stage.known}>{stage.name}</code>
          {stage.gates[0] !== undefined && (
            <span className="kit-wparts-gate">
              <Icon name="gate" size="small" />
              <code>{stage.gates[0]}</code>
              <span className="kit-spoken"> (a gate)</span>
            </span>
          )}
        </div>
      ) : (
        <div className="kit-wparts-group">
          <span className="kit-wparts-group-name">
            <code title={stage.known}>{stage.name}</code>
            {stage.group.stages.length === 1
              ? "1 nested stage"
              : `${stage.group.stages.length} nested stages`}
          </span>
          <Stages stages={stage.group.stages} />
          <span className="kit-wparts-group-by">
            Orchestrated by <code>{stage.group.worker}</code>
          </span>
        </div>
      )}
    </div>
  ));
}

/** The stages of a blueprint from Start to End, in the order its files give them. */
export const PictureFlow = (props: {
  readonly label: string;
  readonly stages: readonly FlowStage[];
}) => (
  <div className="kit-wparts-flow" role="img" aria-label={props.label}>
    <div className="kit-wparts-end">
      <Icon name="start" size="small" />
      Start
    </div>
    <i className="kit-wparts-wire" data-long="true" />
    <Stages stages={props.stages} />
    <i className="kit-wparts-wire" data-long="true" />
    <div className="kit-wparts-end">
      <Icon name="end" size="small" />
      End
    </div>
  </div>
);
