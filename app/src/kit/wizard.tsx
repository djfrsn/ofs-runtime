/**
 * A first-run page (boards Wiz1 to Wiz4): outside the frame, in two halves. The left asks one
 * thing at a step, with the way back and the ways on at its foot; the right is a picture of what
 * the answers make. What a step cannot do yet is drawn where it will be, off, and says so.
 */
import { type ComponentPropsWithRef, type ReactNode, useId } from "react";
import { Icon, type IconName } from "./icon.tsx";
import { addressOf, type Place } from "./place.ts";
import { Tooltip } from "./tooltip.tsx";
import "./wizard.css";

/** Which of the four tints a tile has; a tint tells one thing from the next and says nothing. */
export type WizardTint = "first" | "second" | "third" | "fourth" | "plain";
/** The ground of the right half: each step has its own, and the blueprint's is the canvas. */
export type WizardTone = "create" | "set-up" | "ready" | "canvas";

const NOT_BUILT = "Not built yet";

export function Wizard(props: {
  /** The step the reader is at, from 1, and how many there are. */
  readonly step: number;
  readonly steps?: number;
  readonly title: string;
  readonly lead: string;
  /** Where the way out leads. */
  readonly exit: Place;
  readonly tone: WizardTone;
  /** What the right half is a picture of, for who does not see it. */
  readonly pictureLabel: string;
  readonly picture: ReactNode;
  readonly foot: ReactNode;
  readonly narrow?: boolean;
  /** Drawn among other things and not as the page: its left half is then no landmark. */
  readonly sample?: boolean;
  readonly children: ReactNode;
}) {
  const { step, steps = 4, title, lead, tone, narrow = false } = props;
  const id = useId();
  const Left = props.sample === true ? "div" : "main";
  return (
    <div className="kit-wizard" data-narrow={narrow}>
      <Left className="kit-wizard-left" aria-labelledby={id}>
        <a className="kit-wizard-exit" href={addressOf(props.exit)}>
          <Icon name="close" />
          Exit
        </a>
        <div
          className="kit-wizard-steps"
          role="img"
          aria-label={`Step ${step} of ${steps}`}
        >
          {Array.from({ length: steps }, (_, at) => (
            <i key={at} data-done={at < step} />
          ))}
        </div>
        <h1 id={id} className="kit-wizard-title">
          {title}
        </h1>
        <p className="kit-wizard-lead">{lead}</p>
        {props.children}
        {props.foot}
      </Left>
      <aside
        className="kit-wizard-right"
        data-tone={tone}
        aria-label={props.pictureLabel}
      >
        <div className="kit-wizard-paper" />
        <div className="kit-wizard-picture">{props.picture}</div>
      </aside>
    </div>
  );
}

/** What stands in the window when there is no step to draw: a notice, alone. */
export const WizardAlone = (props: { readonly children: ReactNode }) => (
  <main className="kit-wizard-alone">{props.children}</main>
);

/** What a step holds, one under the other. */
export const WizardBody = (props: {
  readonly gap?: "snug";
  readonly children: ReactNode;
}) => (
  <div className="kit-wizard-body" data-gap={props.gap}>
    {props.children}
  </div>
);

export const WizardTile = (props: {
  readonly icon: IconName;
  readonly tint?: WizardTint;
  readonly size?: "small";
}) => (
  <span
    className="kit-wizard-tile"
    data-tint={props.tint ?? "plain"}
    data-size={props.size}
  >
    <Icon name={props.icon} />
  </span>
);

/** A few choices of which one holds: cards, each a radio. */
export const WizardOptions = (props: {
  /** What is chosen, said over the cards or only to who does not see them. */
  readonly label: string;
  readonly labelShown?: boolean;
  readonly children: ReactNode;
}) => (
  <div className="kit-wizard-group" role="radiogroup" aria-label={props.label}>
    {props.labelShown === true && (
      <span className="kit-wizard-label" aria-hidden="true">
        {props.label}
      </span>
    )}
    {props.children}
  </div>
);

export function WizardOption(props: {
  readonly icon: IconName;
  readonly tint: WizardTint;
  readonly title: string;
  readonly text: string;
  readonly checked: boolean;
  /** It cannot be chosen yet: it is drawn off and says so. */
  readonly notBuilt?: boolean;
  readonly onPick?: () => void;
}) {
  const { notBuilt = false } = props;
  const card = (
    <button
      type="button"
      className="kit-wizard-option"
      role="radio"
      aria-checked={props.checked}
      aria-disabled={notBuilt || undefined}
      onClick={notBuilt ? undefined : props.onPick}
    >
      <WizardTile icon={props.icon} tint={props.tint} />
      <span className="kit-wizard-words">
        <b>{props.title}</b>
        <span>{props.text}</span>
      </span>
      <span className="kit-wizard-radio" />
    </button>
  );
  return notBuilt ? <Tooltip text={NOT_BUILT}>{card}</Tooltip> : card;
}

/** A card that says one thing, with what leads on from it at its end. */
export const WizardFact = (props: {
  readonly icon: IconName;
  readonly tint: WizardTint;
  readonly title: string;
  /** Said after the title, quieter. */
  readonly beside?: string;
  readonly text: ReactNode;
  readonly end?: ReactNode;
}) => (
  <div className="kit-wizard-option" data-middle="true">
    <WizardTile icon={props.icon} tint={props.tint} />
    <span className="kit-wizard-words">
      <b>
        {props.title}
        {props.beside !== undefined && <small> · {props.beside}</small>}
      </b>
      <span>{props.text}</span>
    </span>
    {props.end}
  </div>
);

export const WizardBox = (props: {
  /** Room around what it holds; without it the parts go to its edges. */
  readonly pad?: boolean;
  readonly children: ReactNode;
}) => (
  <div className="kit-wizard-box" data-pad={props.pad}>
    {props.children}
  </div>
);

export const WizardBoxHead = (props: {
  readonly icon: IconName;
  readonly tint?: WizardTint;
  readonly title: string;
  readonly text: ReactNode;
  readonly end?: ReactNode;
  /** The head of a list: less room under it. */
  readonly tight?: boolean;
  /** The end stands at the top, beside the first line. */
  readonly top?: boolean;
}) => (
  <div
    className="kit-wizard-box-head"
    data-tight={props.tight}
    data-top={props.top}
  >
    <WizardTile icon={props.icon} tint={props.tint ?? "plain"} />
    <span className="kit-wizard-words" data-close={props.tight}>
      <b>{props.title}</b>
      <span>{props.text}</span>
    </span>
    {props.end}
  </div>
);

export const WizardPill = (props: {
  readonly text: string;
  readonly tone?: "ok" | "warn";
}) => (
  <span className="kit-wizard-pill" data-tone={props.tone ?? "ok"}>
    {props.text}
  </span>
);

export const WizardLabel = (props: {
  readonly text: string;
  /** Said after it, quieter: "optional". */
  readonly beside?: string;
  readonly htmlFor?: string;
  readonly id?: string;
}) => {
  const words = (
    <>
      {props.text}
      {props.beside !== undefined && <small> {props.beside}</small>}
    </>
  );
  return props.htmlFor === undefined ? (
    <span id={props.id} className="kit-wizard-label">
      {words}
    </span>
  ) : (
    <label id={props.id} className="kit-wizard-label" htmlFor={props.htmlFor}>
      {words}
    </label>
  );
};

/** What stands under a field: what to write, or why it was refused, with what is wrong. */
export const WizardHint = (props: {
  readonly id?: string;
  readonly text: string;
  readonly error?: boolean;
  readonly problems?: readonly string[];
}) => (
  <span
    id={props.id}
    className="kit-wizard-hint"
    data-error={props.error === true}
    role={props.error === true ? "alert" : undefined}
  >
    {props.text}
    {(props.problems ?? []).length > 0 && (
      <ul>
        {props.problems?.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    )}
  </span>
);

type InputProps = Omit<ComponentPropsWithRef<"input">, "className">;

export const WizardInput = (
  props: InputProps & { readonly mono?: boolean },
) => {
  const { mono, ...rest } = props;
  return (
    <input
      type="text"
      autoComplete="off"
      spellCheck={false}
      {...rest}
      className="kit-wizard-input"
      data-mono={mono}
    />
  );
};

type AreaProps = Omit<ComponentPropsWithRef<"textarea">, "className">;

export const WizardArea = (props: AreaProps) => (
  <textarea rows={2} {...props} className="kit-wizard-input" />
);

type ButtonProps = Omit<ComponentPropsWithRef<"button">, "className">;

/** The way on: the one black button of a step. Off, it is grey and keeps the focus. */
export const WizardGo = (props: ButtonProps & { readonly off?: boolean }) => {
  const { off = false, onClick, children, ...rest } = props;
  return (
    <button
      type="button"
      {...rest}
      className="kit-wizard-go"
      aria-disabled={off || undefined}
      onClick={off ? undefined : onClick}
    >
      {children}
    </button>
  );
};

export const WizardGoLink = (props: {
  readonly to: Place;
  readonly children: ReactNode;
}) => (
  <a className="kit-wizard-go" href={addressOf(props.to)}>
    {props.children}
  </a>
);

/** A bordered button of a card. Off because it is not built, it says so. */
export const WizardLine = (
  props: ButtonProps & {
    readonly notBuilt?: boolean;
    /** At the start of its line, where it stands alone in a column. */
    readonly start?: boolean;
  },
) => {
  const { notBuilt = false, start, onClick, children, ...rest } = props;
  const button = (
    <button
      type="button"
      {...rest}
      className="kit-wizard-line"
      data-start={start}
      aria-disabled={notBuilt || undefined}
      onClick={notBuilt ? undefined : onClick}
    >
      {children}
    </button>
  );
  return notBuilt ? <Tooltip text={NOT_BUILT}>{button}</Tooltip> : button;
};

/** Words that act, in the accent. Off because it is not built, it says so. */
export const WizardTextButton = (
  props: ButtonProps & { readonly notBuilt?: boolean },
) => {
  const { notBuilt = false, onClick, children, ...rest } = props;
  const button = (
    <button
      type="button"
      {...rest}
      className="kit-wizard-textlink"
      aria-disabled={notBuilt || undefined}
      onClick={notBuilt ? undefined : onClick}
    >
      {children}
    </button>
  );
  return notBuilt ? <Tooltip text={NOT_BUILT}>{button}</Tooltip> : button;
};

export const WizardFoot = (props: {
  /** The step before, at the left. */
  readonly back?: Place;
  /** Leaves the steps: at the left of the first step, else before the way on. */
  readonly skip?: { readonly text: string; readonly to: Place };
  /** The way on. */
  readonly children: ReactNode;
}) => {
  const skip = props.skip && (
    <a
      className="kit-wizard-skip"
      data-first={props.back === undefined}
      href={addressOf(props.skip.to)}
    >
      {props.skip.text}
    </a>
  );
  return (
    <div className="kit-wizard-foot">
      {props.back === undefined ? (
        skip
      ) : (
        <a className="kit-wizard-quiet" href={addressOf(props.back)}>
          <Icon name="back" />
          Back
        </a>
      )}
      <span className="kit-wizard-foot-end">
        {props.back !== undefined && skip}
        {props.children}
      </span>
    </div>
  );
};

/** A square link with an icon alone, at the end of a card: it opens what the card is about. */
export const WizardIconLink = (props: {
  readonly to: Place;
  readonly label: string;
  readonly icon: IconName;
}) => (
  <a
    className="kit-wizard-icon-link"
    href={addressOf(props.to)}
    aria-label={props.label}
  >
    <Icon name={props.icon} />
  </a>
);

/** A field with what stands under it, close together. */
export const WizardStack = (props: { readonly children: ReactNode }) => (
  <div className="kit-wizard-stack">{props.children}</div>
);
