/**
 * Where a person writes what a task should do: a column in the middle of the page over a drawing of
 * a factory, and in it a box for the request with a bar of small controls under the text, marks
 * for what was added to it, and a row of suggestions under the box.
 */
import {
  type ComponentPropsWithRef,
  type ReactElement,
  type ReactNode,
  useId,
} from "react";
import "./composer.css";
import { Heading } from "./text.tsx";
import { Tooltip } from "./tooltip.tsx";

/** The small icons of the box, each drawn on a grid of 24 as the design draws them. */
const MARKS = {
  add: "M12 5v14M5 12h14",
  document: "M6 3h8l4 4v14H6zM14 3v4h4",
  folder: "M3.5 6.5h6l2 2.5h9V19h-17z",
  open: "M6 9.5l6 6 6-6",
  remove: "M6 6l12 12M18 6L6 18",
  send: "M12 19V5M6 11l6-6 6 6",
};

type MarkName = keyof typeof MARKS;

const Mark = (props: {
  readonly name: MarkName;
  readonly size?: "pick" | "chip" | "drop";
}) => (
  <svg
    className="kit-request-icon"
    data-size={props.size}
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path d={MARKS[props.name]} />
  </svg>
);

/** What says that a control is drawn where it will be and does nothing yet. */
const NOT_BUILT = "Not built yet";

/** A control that is off keeps the focus, so its tooltip is reached by the keyboard too. */
const Off = (props: {
  readonly off: boolean;
  readonly children: ReactElement;
}) =>
  props.off ? (
    <Tooltip text={NOT_BUILT}>{props.children}</Tooltip>
  ) : (
    props.children
  );

/** The factory at the foot of the column: a hall with a saw-tooth roof, a chimney and its smoke. */
const Drawing = () => (
  <svg className="kit-stage-drawing" viewBox="0 0 520 300" aria-hidden="true">
    <polygon points="40,270 40,150 120,110 120,150 200,110 200,150 280,110 280,150 360,110 360,270" />
    <polyline points="360,270 360,60 408,60 408,270" />
    <polyline points="408,270 408,120 470,120 470,270" />
    <line x1="20" y1="270" x2="500" y2="270" />
    {[76, 156, 236].map((x) => (
      <rect key={x} x={x} y="190" width="40" height="36" rx="4" />
    ))}
    <circle cx="384" cy="36" r="10" />
    <circle cx="398" cy="16" r="7" />
  </svg>
);

/** The column: its title in the middle, what is given under it, and the drawing behind the foot. */
export const Stage = (props: {
  readonly title: string;
  readonly children: ReactNode;
}) => (
  <div className="kit-stage">
    <Drawing />
    <div className="kit-stage-column">
      <div className="kit-stage-head">
        <Heading level={1} look="page" text={props.title} />
      </div>
      {props.children}
    </div>
  </div>
);

type AreaProps = Omit<
  ComponentPropsWithRef<"textarea">,
  "className" | "id" | "rows"
>;

/** The box. Its edge answers the focus; the text in it has no ring of its own. */
export function Composer(
  props: AreaProps & {
    /** The name of the text, read and not drawn. */
    readonly label: string;
    /** What was added to the request, over the text. */
    readonly marks?: ReactNode;
    /** The controls under the text, from the start. */
    readonly tools: ReactNode;
    /** A few words before the last control. */
    readonly note?: string;
    /** The last control: the one that sends. */
    readonly send: ReactNode;
  },
) {
  const { label, marks, tools, note, send, ...rest } = props;
  const id = useId();
  return (
    <div className="kit-request">
      {marks !== undefined && marks !== null && marks !== false && (
        <div className="kit-request-marks">{marks}</div>
      )}
      <label className="kit-spoken" htmlFor={id}>
        {label}
      </label>
      <textarea {...rest} id={id} rows={3} className="kit-request-text" />
      <div className="kit-request-bar">
        {tools}
        <span className="kit-request-spring" />
        {note !== undefined && <span className="kit-request-note">{note}</span>}
        {send}
      </div>
    </div>
  );
}

type NativeButton = Omit<
  ComponentPropsWithRef<"button">,
  "className" | "children" | "type"
>;

/** A square control of the bar with an icon, or with the letter of what it lists. */
export function RequestTool(
  props: NativeButton & {
    /** What it does, in words: its accessible name. */
    readonly label: string;
    readonly mark: "add" | { readonly letter: string };
    /** Drawn and not built. */
    readonly off?: boolean;
  },
) {
  const { label, mark, off = false, ...rest } = props;
  return (
    <Off off={off}>
      <button
        type="button"
        {...rest}
        aria-label={label}
        aria-disabled={off || undefined}
        className="kit-request-tool"
      >
        {mark === "add" ? (
          <Mark name="add" />
        ) : (
          <span className="kit-request-letter" aria-hidden="true">
            {mark.letter}
          </span>
        )}
      </button>
    </Off>
  );
}

/** What the task works on, as an identifier one would choose from a list. */
export const RequestPick = (props: {
  /** What it names: "Repository". */
  readonly label: string;
  /** The identifier; without one it says that it is not known. */
  readonly text: string | undefined;
  readonly off?: boolean;
}) => (
  <Off off={props.off ?? false}>
    <button
      type="button"
      aria-disabled={props.off || undefined}
      className="kit-request-pick"
      title={props.text}
    >
      <Mark name="folder" size="pick" />
      <span className="kit-spoken">{props.label}: </span>
      <span className="kit-request-pick-text">{props.text ?? "not known"}</span>
      <Mark name="open" size="drop" />
    </button>
  </Off>
);

/** The control that sends the request. */
export const RequestSend = (props: {
  readonly label: string;
  readonly off?: boolean;
  readonly onClick?: () => void;
}) => (
  <Off off={props.off ?? false}>
    <button
      type="button"
      aria-label={props.label}
      aria-disabled={props.off || undefined}
      className="kit-request-send"
      onClick={props.onClick}
    >
      <Mark name="send" />
    </button>
  </Off>
);

/** One thing added to the request, with a button that takes it away again. */
export const RequestMark = (props: {
  readonly text: string;
  /** What the button says: "Remove notes.md". */
  readonly removeLabel: string;
  readonly onRemove: () => void;
}) => (
  <span className="kit-request-mark" title={props.text}>
    <Mark name="document" size="chip" />
    <span className="kit-request-mark-text">{props.text}</span>
    <button
      type="button"
      aria-label={props.removeLabel}
      className="kit-request-drop"
      onClick={props.onRemove}
    >
      <Mark name="remove" size="drop" />
    </button>
  </span>
);

/** The row of suggestions under the box. */
export const Suggestions = (props: {
  /** What the row holds, read and not drawn. */
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <div role="group" aria-label={props.label} className="kit-suggestions">
    {props.children}
  </div>
);

/** A request to start from. One that is chosen is pressed. */
export const Suggestion = (props: {
  readonly text: string;
  readonly pressed?: boolean;
  readonly off?: boolean;
  readonly onClick?: () => void;
}) => (
  <Off off={props.off ?? false}>
    <button
      type="button"
      aria-pressed={props.pressed}
      aria-disabled={props.off || undefined}
      className="kit-suggestion"
      onClick={props.onClick}
    >
      <Mark name="document" size="pick" />
      {props.text}
    </button>
  </Off>
);
