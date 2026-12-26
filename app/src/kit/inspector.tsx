/**
 * The panel beside a canvas: what is chosen in the drawing, by its name, with its parts as lists
 * that fold. With nothing chosen it is about the whole. It is paper on the canvas, at its right.
 */
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Stale } from "./data-state.tsx";
import type { Hue } from "./diagram.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { tokenPx } from "./token.ts";
import { type Titled, TitleWords, WholeTitle } from "./title.tsx";
import { StatusPill } from "./pill.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./inspector.css";

/** The icon of a stage on a wash of its hue. */
export const StageTile = (props: {
  readonly icon: IconName;
  readonly hue?: Hue;
  readonly small?: boolean;
}) => (
  <span
    className="kit-stage-tile"
    data-hue={props.hue ?? "neutral"}
    data-small={props.small}
    aria-hidden="true"
  >
    <Icon name={props.icon} />
  </span>
);

export function Inspector(props: {
  /** What the panel is: its accessible name. */
  readonly label: string;
  readonly title: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  /** The title is a name of the factory's file, set in the monospace face. */
  readonly mono?: boolean;
  /** One quiet line under the title. */
  readonly sub: string;
  /** The line with the identifiers of what it names, as its title. */
  readonly subKnown?: string | undefined;
  readonly tile: ReactNode;
  /** The way back to what holds this, over the title. */
  readonly back?:
    | { readonly label: ReactNode; readonly onClick: () => void }
    | undefined;
  readonly onClose: () => void;
  /** Changes when another thing is shown, so that the panel comes in again. */
  readonly shows: string;
  readonly children: ReactNode;
}) {
  const { title, sub, back, mono = true, onClose } = props;
  const [leaving, setLeaving] = useState(false);
  // It goes in the time a pointer's answer takes, and at once where nothing moves.
  const close = () => {
    const time = tokenPx("duration-hover");
    if (time === 0) return onClose();
    setLeaving(true);
    setTimeout(onClose, time);
  };
  return (
    <aside
      className="kit-inspector"
      aria-label={props.label}
      data-leaving={leaving}
    >
      <div key={props.shows} className="kit-inspector-in">
        <header className="kit-inspector-head">
          {back !== undefined && (
            <button
              type="button"
              className="kit-inspector-back"
              onClick={back.onClick}
            >
              <Icon name="previous" />
              {back.label}
            </button>
          )}
          <div className="kit-inspector-title">
            {props.tile}
            <h2
              className="kit-inspector-name"
              data-mono={mono}
              title={props.known ?? title}
            >
              {title}
            </h2>
            <Tooltip text="Close the panel">
              <button
                type="button"
                className="kit-inspector-close"
                aria-label="Close the panel"
                onClick={close}
              >
                <Icon name="close" />
              </button>
            </Tooltip>
          </div>
          <p className="kit-inspector-sub" title={props.subKnown ?? sub}>
            {sub}
          </p>
        </header>
        <div className="kit-inspector-body">{props.children}</div>
      </div>
    </aside>
  );
}

/** A named list of the panel that folds, with how many it holds. */
export const Fold = (props: {
  readonly title: string;
  /** The title by its identifiers, shown by pointing at it. */
  readonly known?: string | undefined;
  readonly count?: number | undefined;
  readonly open?: boolean;
  /** Before the chevron: a few quiet words on what it holds. */
  readonly note?: ReactNode;
  /** At the end of its line: a small control that belongs to it. */
  readonly beside?: ReactNode;
  readonly children: ReactNode;
}) => (
  <details className="kit-fold" open={props.open ?? false}>
    <summary className="kit-fold-row">
      <span className="kit-fold-title" title={props.known}>
        {props.title}
      </span>
      {props.count !== undefined && (
        <span className="kit-fold-count">{props.count}</span>
      )}
      <span className="kit-fold-end">
        {props.note !== undefined && (
          <span className="kit-fold-note">{props.note}</span>
        )}
        {props.beside}
      </span>
      <Icon name="next" />
    </summary>
    <div className="kit-fold-body">{props.children}</div>
  </details>
);

/** A list of the design that the control room cannot fill yet: at its place, and off. */
export const FoldLater = (props: { readonly title: string }) => (
  <div className="kit-fold">
    <Tooltip text="Not built yet">
      <button
        type="button"
        className="kit-fold-row"
        aria-disabled
        aria-label={`${props.title}: not built yet`}
      >
        <span className="kit-fold-title">{props.title}</span>
        <span className="kit-fold-end" />
        <Icon name="next" />
      </button>
    </Tooltip>
  </div>
);

/** What a row is called: by a name with its identifier as the title, or as a task is. */
const PickName = (props: {
  readonly name: string;
  readonly of: Titled | undefined;
  readonly known: string | undefined;
}) =>
  props.of === undefined ? (
    <span className="kit-pick-name" title={props.known ?? props.name}>
      {props.name}
    </span>
  ) : (
    <TitleWords of={props.of} />
  );

/** One row of such a list: a thing of the drawing, which choosing shows in the panel. */
export function PickRow(props: {
  readonly icon: IconName;
  readonly hue?: Hue;
  readonly name: string;
  /** The name is what a task is called: this, with its ticket under it. */
  readonly of?: Titled | undefined;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  /** How deep it is nested: it is set in by as much. */
  readonly depth?: number;
  /** A quiet line under the name. */
  readonly note?: string | undefined;
  /** The line with the identifiers of what it names, as its title. */
  readonly noteKnown?: string | undefined;
  /** At the end: a word about it, such as "Viewing". */
  readonly tag?: string | undefined;
  /** At the end, quiet: how many, with the word for it ("12 tasks"). */
  readonly count?: string | undefined;
  /** What stands there now: a task that runs, or one that waits on a person. */
  readonly mark?: "run" | "warn" | undefined;
  /** At the end: a chip, or words in the colour of what they say. */
  readonly end?: ReactNode;
  /** It holds more, which choosing it shows. */
  readonly leads?: boolean;
  readonly current?: boolean;
  readonly onPick?: (() => void) | undefined;
  /** A place in the control room it leads to: the row is then a link. */
  readonly href?: string | undefined;
}) {
  const { name, of, note, tag, depth = 0, onPick, href } = props;
  const inside = (
    <>
      {props.hue === undefined ? (
        <span className="kit-pick-icon">
          <Icon name={props.icon} />
        </span>
      ) : (
        <StageTile icon={props.icon} hue={props.hue} small />
      )}
      <span className="kit-pick-words">
        <PickName name={name} of={of} known={props.known} />
        {note !== undefined && note !== "" && (
          <span className="kit-pick-note" title={props.noteKnown ?? note}>
            {note}
          </span>
        )}
      </span>
      {tag !== undefined && <span className="kit-pick-tag">{tag}</span>}
      {props.end}
      {props.count !== undefined && (
        <span className="kit-pick-count">{props.count}</span>
      )}
      {props.mark !== undefined && (
        <span className="kit-pick-mark" data-mark={props.mark} />
      )}
      {props.leads === true && (
        <span className="kit-pick-go">
          <Icon name="outside" />
        </span>
      )}
    </>
  );
  if (href !== undefined) {
    const row = (
      <a className="kit-pick" data-depth={Math.min(depth, 3)} href={href}>
        {inside}
      </a>
    );
    return of === undefined ? row : <WholeTitle of={of}>{row}</WholeTitle>;
  }
  if (onPick === undefined)
    return (
      <div className="kit-pick" data-depth={Math.min(depth, 3)}>
        {inside}
      </div>
    );
  return (
    <button
      type="button"
      className="kit-pick"
      data-depth={Math.min(depth, 3)}
      aria-current={props.current === true ? "true" : undefined}
      onClick={onPick}
    >
      {inside}
    </button>
  );
}

/** A fact of what is chosen, in a box of its own: a small label over its value. */
export const FieldCard = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <div className="kit-field-card">
    <div className="kit-field-card-label">{props.label}</div>
    <div className="kit-field-card-value">{props.children}</div>
  </div>
);

/** Text of the factory's files as it was written: a prompt's source, a command. */
export const Written = (props: {
  readonly children: ReactNode;
  readonly source?: boolean;
}) => (
  <div className="kit-written" data-source={props.source}>
    {props.children}
  </div>
);

/** The canvas with its panel: the panel keeps its width, and the canvas takes the rest. */
export function Workspace(props: {
  readonly children: ReactNode;
  /** Told how wide both are together, at first and when that changes. */
  readonly onWidth?: (width: number) => void;
}) {
  const { onWidth } = props;
  const whole = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = whole.current;
    if (box === null || onWidth === undefined) return;
    onWidth(box.clientWidth);
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(() => onWidth(box.clientWidth));
    sizes.observe(box);
    return () => sizes.disconnect();
  }, [onWidth]);
  return (
    <div ref={whole} className="kit-workspace">
      {props.children}
    </div>
  );
}

/** Something the factory's files get wrong: how grave, its code, what it says, and where. */
export const Finding = (props: {
  readonly grave: boolean;
  readonly code: string;
  readonly message: string;
  /** The file, and the place in it. */
  readonly where?: string | undefined;
}) => (
  <div className="kit-finding" data-grave={props.grave}>
    <div className="kit-finding-head">
      <StatusPill
        state={props.grave ? "fail" : "warn"}
        word={props.grave ? "Error" : "Warning"}
      />
      <code className="kit-finding-code">{props.code}</code>
    </div>
    <p className="kit-finding-message">{props.message}</p>
    {props.where !== undefined && props.where !== "" && (
      <code className="kit-finding-where">{props.where}</code>
    )}
  </div>
);

/** A quiet sentence of the panel: what a list is, or that it holds nothing. */
export const PanelNote = (props: { readonly children: ReactNode }) => (
  <p className="kit-panel-note">{props.children}</p>
);

/** On the canvas in place of a drawing: paper with what is to be said, or a word that it loads. */
export const CanvasPaper = (props: {
  readonly children: ReactNode;
  /** Only a word on the canvas, with no paper under it. */
  readonly bare?: boolean;
}) => (
  <div className="kit-canvas-paper" data-bare={props.bare}>
    <div className="kit-canvas-sheet">{props.children}</div>
  </div>
);

/**
 * What fills the page area: a canvas, with or without its panel. When what it shows is from
 * before, a line over it says since when.
 */
export const Filled = (props: {
  readonly lastGood?: Date | undefined;
  readonly children: ReactNode;
}) => (
  <div className="kit-filled">
    <div className="kit-filled-said">
      {props.lastGood !== undefined && (
        <Stale lastGood={props.lastGood}>{null}</Stale>
      )}
    </div>
    {props.children}
  </div>
);
