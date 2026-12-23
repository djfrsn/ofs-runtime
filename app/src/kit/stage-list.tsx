/**
 * What happened to a record, stage by stage, oldest first: how long the work took, each stage with
 * what became of it, its workers, the gates that were answered, and rows from outside the control
 * room, each of which names the plugin it is from. A row that arrives is added at its time.
 */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { StateMark } from "./state-mark.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./stage-list.css";
import { Tooltip } from "./tooltip.tsx";

export const StageList = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <ol className="ofs-stages" aria-label={props.label}>
    {props.children}
  </ol>
);

/**
 * How long the work under it took. With `to` it leads to that work, on a page of its own; without
 * it the line is drawn switched off.
 */
export const WorkedFor = (props: {
  readonly text: string;
  readonly to?: string | undefined;
}) => (
  <li className="ofs-stage-worked">
    {props.to === undefined ? (
      <Tooltip text="Not built yet">
        <button type="button" aria-disabled="true">
          {props.text}
          <RecordIcon name="more" />
          <span className="kit-spoken">: open the work</span>
        </button>
      </Tooltip>
    ) : (
      <a href={props.to}>
        {props.text}
        <RecordIcon name="more" />
        <span className="kit-spoken">: open the work</span>
      </a>
    )}
  </li>
);

/** What became of a stage: `idle` is one the record has not started. */
export type StageEnd =
  | "done"
  | "fail"
  | "run"
  | "wait"
  | "held"
  | "stopped"
  | "idle";

/** The mark at the end of a row; the other ends have none. */
const endIcon = (end: StageEnd): RecordIconName | undefined =>
  end === "done" ? "done" : end === "fail" ? "cross" : undefined;

const END_WORD = {
  done: "completed",
  fail: "failed",
  run: "running",
  wait: "waits on a person",
  held: "held",
  stopped: "stopped",
  idle: "not started",
} satisfies Record<StageEnd, string>;

/** The hue of a stage's tile: it tells kinds of stage apart, and says nothing by itself. */
type StageHue = "triage" | "spec" | "implement" | "security" | "neutral";

/** How a stage is drawn before its name: its icon, and the hue of its tile. */
export interface StageLook {
  readonly icon: RecordIconName;
  readonly hue: StageHue;
}

/** A stage's tile alone, as before its name in a list of the stages to come. */
const StageTile = (props: { readonly look?: StageLook | undefined }) => (
  <span className="ofs-stage-tile" data-hue={props.look?.hue ?? "neutral"}>
    <RecordIcon name={props.look?.icon ?? "stage"} />
  </span>
);

/** A stage: its tile, its name, and in words what became of it. */
export const StageRow = (props: {
  readonly name: string;
  readonly words: string;
  readonly end: StageEnd;
  /** Without it the stage has the cube of any stage on a neutral tile. */
  readonly look?: StageLook | undefined;
}) => {
  const { name, words, end } = props;
  const icon = endIcon(end);
  return (
    <li className="ofs-stage-row" data-end={end}>
      <StageTile look={props.look} />
      <code className="ofs-stage-name" title={name}>
        {name}
      </code>
      <span className="ofs-stage-words">{words}</span>
      {end === "run" && <StateMark state="run" live />}
      {icon !== undefined && <RecordIcon name={icon} />}
      <span className="kit-spoken">: {END_WORD[end]}</span>
    </li>
  );
};

/** What is under an opened line, while it closes: it leaves, and is then gone. */
function Leaving(props: {
  readonly open: boolean;
  readonly children: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const [was, setWas] = useState(props.open);
  const body = useRef<HTMLDivElement>(null);
  if (was !== props.open) {
    setWas(props.open);
    setLeaving(!props.open);
  }
  // Where nothing moves (reduced motion, no stylesheet) there is no end of a movement to wait for.
  useEffect(() => {
    if (!leaving || body.current === null) return;
    const { animationName, animationDuration } = getComputedStyle(body.current);
    if (animationName === "none" || Number.parseFloat(animationDuration) === 0)
      setLeaving(false);
  }, [leaving]);
  if (!props.open && !leaving) return null;
  return (
    <div
      ref={body}
      className="ofs-stage-more"
      data-leaving={leaving || undefined}
      onAnimationEnd={() => setLeaving(false)}
    >
      {props.children}
    </div>
  );
}

/**
 * The workers a stage ran, under its row. With `more` the line opens the stage in place: what is
 * in `more` stands under the workers then. Without it the line is drawn switched off.
 */
export function StageWorkers(props: {
  readonly text: string;
  readonly children: ReactNode;
  /** The stage at a glance, shown while the line is open. */
  readonly more?: ReactNode;
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
}) {
  const id = useId();
  const { more, open = false } = props;
  return (
    <li className="ofs-stage-workers">
      {more === undefined ? (
        <Tooltip text="Not built yet">
          <button type="button" aria-disabled="true">
            <RecordIcon name="worker" />
            {props.text}
            <RecordIcon name="unfold" />
            <span className="kit-spoken">: open the stage</span>
          </button>
        </Tooltip>
      ) : (
        <button
          type="button"
          className="ofs-stage-opens"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => props.onOpenChange?.(!open)}
        >
          <RecordIcon name="worker" />
          {props.text}
          <RecordIcon name="unfold" />
          <span className="kit-spoken">: the stage at a glance</span>
        </button>
      )}
      <ul>{props.children}</ul>
      <div id={id} className="ofs-stage-more-place">
        {more !== undefined && <Leaving open={open}>{more}</Leaving>}
      </div>
    </li>
  );
}

/** One worker of a stage: whether its work stood, its name, and one line about it. */
export const WorkerLine = (props: {
  readonly name: string;
  readonly text: string;
  readonly end: "done" | "fail" | "run";
  /** More about it than the line says, as its title. */
  readonly detail?: string | undefined;
}) => (
  <li className="ofs-stage-worker" data-end={props.end}>
    {props.end === "run" ? (
      <span className="ofs-stage-live" />
    ) : (
      <RecordIcon name={props.end === "done" ? "check" : "cross"} />
    )}
    <code>{props.name}</code>
    <span className="ofs-stage-worker-text" title={props.detail ?? props.text}>
      {props.text}
    </span>
  </li>
);

/**
 * One attempt of a stage: its number, how it ended and how long it took, and under that what the
 * log says of its end. The way to its output is not built yet.
 */
export const AttemptLine = (props: {
  readonly attempt: number;
  readonly end: "done" | "fail" | "run";
  /** How it ended, in two or three words. */
  readonly words: string;
  readonly took?: string | undefined;
  /** A command or an identifier the detail begins with. */
  readonly code?: string | undefined;
  readonly detail?: string | undefined;
  /** The words of the way to its output; without them it has none. */
  readonly output?: string | undefined;
}) => (
  <li className="ofs-stage-attempt" data-end={props.end}>
    <div className="ofs-stage-attempt-head">
      {props.end === "run" ? (
        <span className="ofs-stage-live" />
      ) : (
        <RecordIcon name={props.end === "done" ? "check" : "cross"} />
      )}
      <b>Attempt {props.attempt}</b>
      <span className="ofs-stage-attempt-words">{props.words}</span>
      {props.took !== undefined && (
        <span className="ofs-stage-attempt-took">{props.took}</span>
      )}
    </div>
    {(props.code !== undefined || props.detail !== undefined) && (
      <p className="ofs-stage-attempt-detail">
        {props.code !== undefined && <code>{props.code}</code>}
        {props.detail}
      </p>
    )}
    {props.output !== undefined && (
      <Tooltip text="Not built yet">
        <button type="button" aria-disabled="true">
          {props.output}
          <RecordIcon name="unfold" />
          <span className="kit-spoken"> of attempt {props.attempt}</span>
        </button>
      </Tooltip>
    )}
  </li>
);

/** A gate that was answered: its name, the answer, who gave it and when. */
export const GateLine = (props: {
  readonly name: string;
  readonly answer: string;
  readonly by: string;
  /** All of the answer, as the title of the row. */
  readonly detail?: string;
}) => (
  <li
    className="ofs-stage-gate"
    title={[props.name, props.detail].filter(Boolean).join(" · ")}
  >
    <span className="ofs-stage-tile">
      <RecordIcon name="hand" />
    </span>
    <code className="ofs-stage-name">{props.name}</code>
    <span className="ofs-stage-answer">{props.answer}</span>
    <span className="ofs-stage-by">{props.by}</span>
    <span className="ofs-stage-end">
      <RecordIcon name="done" />
      <span className="kit-spoken">answered</span>
    </span>
  </li>
);

/** One thing that happened and belongs to no stage's row: who cancelled, what a person recorded. */
export const EventLine = (props: {
  readonly icon: RecordIconName;
  readonly text: string;
  /** Something that went wrong: with a tile, in the colour of a failure. */
  readonly fail?: boolean | undefined;
  /** The plugin a row is from, when it is not the control room's own. */
  readonly from?: string | undefined;
}) => (
  <li className="ofs-stage-event" data-fail={props.fail}>
    {props.fail ? (
      <span className="ofs-stage-tile">
        <RecordIcon name={props.icon} />
      </span>
    ) : (
      <RecordIcon name={props.icon} />
    )}
    <span className="ofs-stage-event-text">{props.text}</span>
    {props.from !== undefined && (
      <span className="ofs-stage-from">from outside: {props.from}</span>
    )}
  </li>
);

/** A card among the rows: a gate that waits, what holds the record. */
export const StageCard = (props: { readonly children: ReactNode }) => (
  <li className="ofs-stage-card">{props.children}</li>
);

/** One line over what happened: how the record ended, and what it took. */
export const StageStrip = (props: {
  readonly text: string;
  readonly more: string;
}) => (
  <p className="ofs-stage-strip">
    <RecordIcon name="done" />
    <b>{props.text}</b>
    <span>{props.more}</span>
  </p>
);

/**
 * What a person settled after the record ended, as a card among the rows: who (the first letter of
 * the name, as a mark), what, and the words they left.
 */
export const SettledLine = (props: {
  readonly what: string;
  /** The state it gave the record, as a pill: `PlainPill`. */
  readonly pill: ReactNode;
  readonly who: string;
  readonly by: string;
  readonly note: string;
}) => (
  <li className="ofs-stage-settled">
    <span className="ofs-stage-avatar" aria-hidden="true">
      {props.who.slice(0, 1).toUpperCase()}
    </span>
    <div>
      <div className="ofs-stage-settled-head">
        <b>{props.what}</b>
        {props.pill}
        <span>{props.by}</span>
      </div>
      <p>{props.note}</p>
    </div>
  </li>
);

interface Ahead {
  readonly name: string;
  readonly look?: StageLook | undefined;
  readonly text?: string | undefined;
}

/** Before the first stage has begun: where the record starts, and the stages ahead of it. */
export const StartingCard = (props: {
  readonly title: ReactNode;
  /** The look of the stage it starts at. */
  readonly look?: StageLook | undefined;
  readonly label: string;
  readonly stages: readonly Ahead[];
  readonly foot?: string | undefined;
}) => (
  <li className="ofs-stage-starting">
    <p className="ofs-stage-starting-title">
      <StageTile look={props.look} />
      <span>{props.title}</span>
    </p>
    {props.stages.length > 0 && (
      <>
        <p className="ofs-stage-starting-label">{props.label}</p>
        <ol>
          {props.stages.map((stage) => (
            <li key={stage.name}>
              <StageTile look={stage.look} />
              <code className="ofs-stage-name" title={stage.name}>
                {stage.name}
              </code>
              {stage.text !== undefined && (
                <span title={stage.text}>{stage.text}</span>
              )}
            </li>
          ))}
        </ol>
      </>
    )}
    {props.foot !== undefined && (
      <p className="ofs-stage-starting-foot">{props.foot}</p>
    )}
  </li>
);

/** One line while something begins: a mark that beats, and what begins. */
export const StartingLine = (props: { readonly text: string }) => (
  <li className="ofs-stage-starting-line">
    <span className="ofs-stage-live" />
    {props.text}
  </li>
);
