/**
 * Where a person writes what a task should do: a column in the middle of the page over a drawing of
 * a factory, and in it a box for the request with a bar of small controls under the text, marks
 * for what was added to it, and a row of suggestions under the box.
 */
import {
  type ComponentPropsWithoutRef,
  type ComponentPropsWithRef,
  type ReactElement,
  type ReactNode,
  useId,
  useRef,
} from "react";
import "./composer.css";
import { useDraft } from "./draft.ts";
import { Heading } from "./text.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/** What says that a control is drawn where it will be and does nothing yet. */
const NOT_BUILT = "Not built yet";

/** A control that is off keeps the focus, so its tooltip is reached by the keyboard too. */
const Off = (props: {
  readonly off: boolean;
  /** Why, where it is off for another reason than that it is not built. */
  readonly why?: string | undefined;
  readonly children: ReactElement;
}) =>
  props.off ? (
    <Tooltip text={props.why ?? NOT_BUILT}>{props.children}</Tooltip>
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
  ComponentPropsWithoutRef<"textarea">,
  "className" | "id" | "rows"
>;

/** The box. Its edge answers the focus; the text in it has no ring of its own. */
export function Composer(
  props: AreaProps & {
    /** The name of the text, read and not drawn. */
    readonly label: string;
    /** Names the draft of the text, as `keep` of a `TextField` does. What was added is not kept. */
    readonly keep?: string | undefined;
    /** What was added to the request, over the text. */
    readonly marks?: ReactNode;
    /** The controls under the text, from the start. */
    readonly tools: ReactNode;
    /** The last control: the one that sends. */
    readonly send: ReactNode;
  },
) {
  const { label, keep, onChange, marks, tools, send, ...rest } = props;
  const id = useId();
  const draft = useDraft<HTMLTextAreaElement>(keep, onChange);
  return (
    <div className="kit-request">
      {marks !== undefined && marks !== null && marks !== false && (
        <div className="kit-request-marks">{marks}</div>
      )}
      <label className="kit-spoken" htmlFor={id}>
        {label}
      </label>
      <textarea
        {...rest}
        {...draft}
        id={id}
        rows={3}
        className="kit-request-text"
      />
      <div className="kit-request-bar">
        {tools}
        <span className="kit-request-spring" />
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
          <Icon name="add" fine />
        ) : (
          <span className="kit-request-letter" aria-hidden="true">
            {mark.letter}
          </span>
        )}
      </button>
    </Off>
  );
}

/**
 * The control that adds files: it opens the system's own file chooser, where several can be
 * chosen at once. The field behind it is never drawn or reached; the button is the control.
 */
export function RequestFiles(props: {
  readonly label: string;
  /** What the chooser offers, by the end of a name: `.md`. */
  readonly endings: readonly string[];
  readonly onChoose: (files: readonly File[]) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={field}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden="true"
        accept={props.endings.join(",")}
        onChange={({ currentTarget }) => {
          props.onChoose([...(currentTarget.files ?? [])]);
          // The same file can be chosen again once it was taken away.
          currentTarget.value = "";
        }}
      />
      <Tooltip text={props.label}>
        <RequestTool
          label={props.label}
          mark="add"
          onClick={() => field.current?.click()}
        />
      </Tooltip>
    </>
  );
}

/** What the task works on, as an identifier one would choose from a list. */
export function RequestPick(
  props: NativeButton & {
    /** What it names: "Repository". */
    readonly label: string;
    /** The identifier; without one it says that it is not known. */
    readonly text: string | undefined;
    /** The whole of it, where `text` is a short form: what the pointer is told. */
    readonly full?: string | undefined;
    /** A folder without it. */
    readonly icon?: IconName;
    readonly off?: boolean;
    /** What it names cannot be used: `RequestProblem` says why. */
    readonly bad?: boolean;
  },
) {
  const { label, text, full, icon = "folder", off, bad, ...rest } = props;
  return (
    <Off off={off ?? false}>
      <button
        type="button"
        {...rest}
        aria-disabled={off || undefined}
        className="kit-request-pick"
        data-bad={bad || undefined}
        title={full ?? text}
      >
        <Icon name={icon} size="small" fine />
        <span className="kit-spoken">{label}: </span>
        <span className="kit-request-pick-text">{text ?? "not known"}</span>
        <Icon name="open" size="micro" fine />
      </button>
    </Off>
  );
}

/** Under the box: why what is chosen in it cannot be started with. */
export const RequestProblem = (props: { readonly text: string }) => (
  <p role="alert" className="kit-request-problem">
    <Icon name="warning" size="small" fine />
    {props.text}
  </p>
);

/** The control that sends the request. */
export const RequestSend = (props: {
  readonly label: string;
  readonly off?: boolean;
  /** Why it is off, in a few words; without it, that it is not built yet. */
  readonly why?: string | undefined;
  /** The request is being sent: it is off, and says so. */
  readonly busy?: boolean;
  readonly onClick?: () => void;
}) => (
  <Off off={props.off ?? false} why={props.why}>
    <button
      type="button"
      aria-label={props.label}
      aria-disabled={props.off || props.busy || undefined}
      aria-busy={props.busy || undefined}
      className="kit-request-send"
      onClick={props.off || props.busy ? undefined : props.onClick}
    >
      <Icon name="up" fine />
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
    <Icon name="document" fine />
    <span className="kit-request-mark-text">{props.text}</span>
    <button
      type="button"
      aria-label={props.removeLabel}
      className="kit-request-drop"
      onClick={props.onRemove}
    >
      <Icon name="close" size="micro" fine />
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
      <Icon name="document" size="small" fine />
      {props.text}
    </button>
  </Off>
);
