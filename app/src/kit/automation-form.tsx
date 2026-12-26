/**
 * The forms that write an automation's file. That of a new automation, as the AutomationNew board
 * draws it, is not built yet: its controls stand where the design has them, look switched off, take
 * the focus and say "Not built yet". That of a new loop is, and has the same parts with a hand on them.
 */
import { type ReactNode, useId } from "react";
import { OffSwitch } from "./automation-card.tsx";
import { Switch } from "./choice.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { PlainPill } from "./record.tsx";
import { Select } from "./select.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./card.css";
import "./automation-form.css";

/** The head of a form's page over the form, with the design's room between. */
export const FormPage = (props: { readonly children: ReactNode }) => (
  <div className="ofs-form-page">{props.children}</div>
);

/** The form beside what it will write: the form no wider than it reads well, the rest for the file. */
export const FormColumns = (props: {
  readonly form: ReactNode;
  readonly aside: ReactNode;
}) => (
  <div className="ofs-form-columns">
    <div className="ofs-form-main">{props.form}</div>
    <aside className="ofs-form-aside">{props.aside}</aside>
  </div>
);

/** The fields of a form, one group under the other. */
export const FormGroups = (props: { readonly children: ReactNode }) => (
  <div className="ofs-form-groups">{props.children}</div>
);

/** A name over a few controls that answer one question. */
export const FormGroup = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-form-group">
    <span className="ofs-form-label">{props.label}</span>
    {props.children}
  </div>
);

/** A quiet sentence under the controls of a group. */
export const FormHint = (props: { readonly text: string }) => (
  <span className="ofs-form-hint">{props.text}</span>
);

/** What a choice of the group asks for besides: it stands a little further under the choice. */
export const FormMore = (props: { readonly children: ReactNode }) => (
  <div className="ofs-form-group-more">{props.children}</div>
);

/** Fields side by side, each as wide as the design gives it; one under the other where it is narrow. */
export const FormFields = (props: { readonly children: ReactNode }) => (
  <div className="ofs-form-fields">{props.children}</div>
);

/** A choice from a list that cannot be made yet: the select itself, off, with what would stand in it. */
export const OffSelect = (props: {
  readonly label: string;
  /** What would stand in it: an example, not a value. */
  readonly example: string;
  readonly mono?: boolean;
  /** How much of a row of fields it takes. */
  readonly width?: "wide" | "stage";
  readonly hint?: string;
}) => (
  <Select
    label={props.label}
    hint={props.hint}
    mono={props.mono}
    width={props.width ?? "wide"}
    off="Not built yet"
    options={[{ value: props.example, label: props.example }]}
    value={props.example}
  />
);

/** A time that cannot be set yet: its name, the box with an example written quietly, and a clock. */
export function OffTime(props: {
  readonly label: string;
  readonly example: string;
}) {
  const id = useId();
  return (
    <div className="ofs-off-time">
      <span id={`${id}-name`} className="ofs-form-label">
        {props.label}
      </span>
      <Tooltip text="Not built yet">
        <button
          type="button"
          className="ofs-off-control"
          aria-disabled
          // Its name and what stands in it, as a field is read.
          aria-labelledby={`${id}-name ${id}-in`}
        >
          <span id={`${id}-in`}>{props.example}</span>
          <Icon name="clock" size="small" />
        </button>
      </Tooltip>
    </div>
  );
}

/** One of a few, as wide as the form, none of which can be chosen yet. */
export const OffSegments = (props: {
  /** What is chosen: the accessible name of the group. */
  readonly label: string;
  readonly items: readonly string[];
}) => (
  // A group with a name: the buttons answer one question.
  <div className="ofs-off-segments" role="group" aria-label={props.label}>
    {props.items.map((item) => (
      <Tooltip key={item} text="Not built yet">
        <button type="button" aria-disabled aria-pressed={false}>
          {item}
        </button>
      </Tooltip>
    ))}
  </div>
);

export interface StartCard {
  readonly icon: "tasks" | "metrics" | "benchmarks";
  readonly title: string;
  readonly line: string;
}

/** What an automation would start, each as a card with its picture, its name and a line; none can be chosen yet. */
export const StartCards = (props: {
  readonly label: string;
  readonly cards: readonly StartCard[];
}) => (
  <div className="ofs-start-cards" role="group" aria-label={props.label}>
    {props.cards.map(({ icon, title, line }) => (
      <Tooltip key={title} text="Not built yet">
        <button type="button" aria-disabled aria-pressed={false}>
          <span className="ofs-start-card-title">
            <Icon name={icon} size="small" />
            {title}
          </span>
          <span className="ofs-start-card-line">{line}</span>
        </button>
      </Tooltip>
    ))}
  </div>
);

export interface PickCard {
  readonly value: string;
  readonly icon: IconName;
  readonly title: string;
  readonly line: string;
  /** Why it cannot be chosen now. */
  readonly off?: string | undefined;
}

/** The same cards, one of them chosen; one that cannot be says why. */
export const PickCards = (props: {
  /** What is chosen: the accessible name of the group. */
  readonly label: string;
  readonly cards: readonly PickCard[];
  readonly value: string;
  readonly onPick: (value: string) => void;
}) => (
  <div className="ofs-start-cards" role="group" aria-label={props.label}>
    {props.cards.map(({ value, icon, title, line, off }) => {
      const card = (
        <button
          key={value}
          type="button"
          aria-disabled={off !== undefined || undefined}
          aria-pressed={value === props.value}
          onClick={() => {
            if (off === undefined) props.onPick(value);
          }}
        >
          <span className="ofs-start-card-title">
            <Icon name={icon} size="small" />
            {title}
          </span>
          <span className="ofs-start-card-line">{line}</span>
        </button>
      );
      return off === undefined ? (
        card
      ) : (
        <Tooltip key={value} text={off}>
          {card}
        </Tooltip>
      );
    })}
  </div>
);

/** A switch at the end of a row that says what it does and what follows from it; off without `onChange`. */
export const ActivateRow = (props: {
  readonly title: string;
  readonly under?: string;
  readonly checked: boolean;
  readonly onChange?: (checked: boolean) => void;
}) => (
  <div className="ofs-activate-row">
    <div>
      <div className="ofs-activate-title" aria-hidden="true">
        {props.title}
      </div>
      {props.under !== undefined && (
        <div className="ofs-activate-under">{props.under}</div>
      )}
    </div>
    {props.onChange === undefined ? (
      <OffSwitch label={props.title} checked={props.checked} />
    ) : (
      <Switch
        label={props.title}
        checked={props.checked}
        onChange={(event) => props.onChange?.(event.currentTarget.checked)}
      />
    )}
  </div>
);

/** The file a form will write: its name in the head, and under it the file or why it is not drawn. */
export const FilePreview = (props: {
  /** The file's name in the factory. */
  readonly file: string;
  /** In a pill at the head's end: `New file`. */
  readonly state: string;
  readonly children: ReactNode;
}) => (
  <section className="ofs-file-preview" aria-label={props.file}>
    <div className="ofs-file-preview-head">
      <Icon name="file" size="small" />
      <span className="ofs-file-preview-name" title={props.file}>
        {props.file}
      </span>
      <PlainPill text={props.state} />
    </div>
    <div className="ofs-file-preview-body">{props.children}</div>
  </section>
);

/** A sentence about what a form does, with the "i" before it. */
export const FormNote = (props: { readonly text: string }) => (
  <p className="ofs-form-note">
    <Icon name="info" size="small" />
    {props.text}
  </p>
);

/** The buttons of a form, at its end under a line. */
export const FormFoot = (props: { readonly children: ReactNode }) => (
  <div className="ofs-form-foot">{props.children}</div>
);
