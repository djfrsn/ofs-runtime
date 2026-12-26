/**
 * What happened to a record, stage by stage, oldest first: how long the work took, each stage with
 * what became of it, its workers, the gates that were answered, and rows from outside the control
 * room, each of which names the plugin it is from. A row that arrives is added at its time.
 */
import { type ReactNode, useId, useState } from "react";
import { After } from "./after.tsx";
import { AgentText } from "./agent-text.tsx";
import { firstWords } from "./first-words.ts";
import { LineFold } from "./line-fold.tsx";
import { StateMark } from "./state-mark.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { RiskMark, type ShownRisk } from "./risk-mark.tsx";
import "./stage-list.css";
import { Tooltip } from "./tooltip.tsx";
import { StageName } from "./stage-name.tsx";
import { stageName } from "./stage-words.ts";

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
  /** It was at work, and its runner is stopped: nothing about it moves. */
  | "paused"
  | "wait"
  | "held"
  | "stopped"
  | "idle";

/** The mark at the end of a row; the other ends have none. */
const endIcon = (end: StageEnd): RecordIconName | undefined =>
  end === "done" ? "done" : end === "fail" ? "cross" : undefined;

/** How one worker of a stage, or one attempt, ended. */
export type WorkEnd = "done" | "fail" | "run" | "paused";

const WORK_ICON = {
  done: "check",
  fail: "cross",
  paused: "power",
} satisfies Record<Exclude<WorkEnd, "run">, RecordIconName>;

const WorkMark = ({ end }: { readonly end: WorkEnd }) =>
  end === "run" ? (
    <span className="ofs-stage-live" />
  ) : (
    <RecordIcon name={WORK_ICON[end]} />
  );

const END_WORD = {
  done: "completed",
  fail: "failed",
  run: "running",
  paused: "paused",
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

/** What a stage says of itself, and its mark: with `to` they lead to the thread of its worker. */
const StageSaid = (props: {
  readonly words: ReactNode;
  readonly end: StageEnd;
  readonly to?: string | undefined;
}) => {
  const { words, end, to } = props;
  const icon = endIcon(end);
  const said = (
    <>
      <span className="ofs-stage-words">{words}</span>
      {end === "run" && <StateMark state="run" live />}
      {icon !== undefined && <RecordIcon name={icon} />}
      <span className="kit-spoken">: {END_WORD[end]}</span>
    </>
  );
  return to === undefined ? (
    <span className="ofs-stage-said" data-end={end}>
      {said}
    </span>
  ) : (
    <a className="ofs-stage-said" data-end={end} href={to}>
      {said}
      <span className="kit-spoken">, open the thread</span>
    </a>
  );
};

/** Whether what is under a stage's row is shown, and what a press on the row does about it. */
export interface StageFold {
  readonly open: boolean;
  readonly onPress: () => void;
}

/** A stage: its tile, its name, and in words what became of it. */
export const StageRow = (props: {
  readonly name: string;
  readonly words: ReactNode;
  readonly end: StageEnd;
  /** Without it the stage has the cube of any stage on a neutral tile. */
  readonly look?: StageLook | undefined;
  /** How risky the change is, where the stage's own card does not say it. */
  readonly risk?: ShownRisk | undefined;
  /** The address of its worker's thread; a stage without a worker has none. */
  readonly to?: string | undefined;
  /** With it a press on the row, but for its link, opens and closes the stage. */
  readonly fold?: StageFold | undefined;
}) => {
  const { name, words, end, to, fold } = props;
  const named = (
    <>
      <StageTile look={props.look} />
      <StageName id={name} className="ofs-stage-name" />
    </>
  );
  return (
    <li className="ofs-stage-row" data-end={end} data-folds={fold?.open}>
      {fold === undefined ? (
        named
      ) : (
        <button
          type="button"
          className="ofs-stage-fold"
          // Its words are a link of their own, beside it.
          aria-label={`${stageName(name)}: ${END_WORD[end]}`}
          aria-expanded={fold.open}
          onClick={fold.onPress}
        >
          <StageArrow />
          {named}
        </button>
      )}
      <StageSaid words={words} end={end} to={to} />
      {props.risk !== undefined && <RiskMark risk={props.risk} />}
    </li>
  );
};

/** The arrow at the start of a stage's row that opens: down while it is open. */
export const StageArrow = () => (
  <span className="ofs-stage-arrow">
    <RecordIcon name="more" />
  </span>
);

/** The row of one of the runtime's own stages that is open, which is a button. */
export const StageOpened = (props: { readonly children: ReactNode }) => (
  <li className="ofs-stage-opened">{props.children}</li>
);

/** The stages before those that are listed, as one closed line that opens to their rows. */
export const StagesBefore = (props: {
  /** How many: "7 steps completed". */
  readonly text: string;
  readonly children: ReactNode;
}) => (
  <li className="ofs-stages-before">
    <LineFold look="line" title={props.text}>
      <ol className="ofs-stages" aria-label={props.text}>
        {props.children}
      </ol>
    </LineFold>
  </li>
);

/** Where the rows of a stage begin, for what goes to it. It draws nothing. */
export const StagePlace = (props: { readonly id: string }) => (
  <li id={props.id} className="ofs-stage-place" aria-hidden="true" />
);

/**
 * The workers a stage ran, under its row. With `more` the line opens the stage in place: what is
 * in `more` stands under the workers then. Without it the line is drawn switched off.
 */
export const StageWorkers = (props: {
  readonly text: string;
  readonly children: ReactNode;
  /** The stage at a glance, shown while the line is open. */
  readonly more?: ReactNode;
  /** Open at first. */
  readonly open?: boolean | undefined;
}) => {
  const { more, open = false } = props;
  const workers = <ul>{props.children}</ul>;
  return (
    <li className="ofs-stage-workers">
      {more === undefined ? (
        <>
          <Tooltip text="Not built yet">
            <button type="button" aria-disabled="true">
              <RecordIcon name="worker" />
              {props.text}
              <RecordIcon name="more" />
              <span className="kit-spoken">: open the stage</span>
            </button>
          </Tooltip>
          {workers}
        </>
      ) : (
        <LineFold
          look="line"
          lead={<RecordIcon name="worker" />}
          title={props.text}
          open={open}
          always={workers}
        >
          <div className="ofs-stage-more">{more}</div>
        </LineFold>
      )}
    </li>
  );
};

/** One worker of a stage: whether its work stood, its name, and one line about it. */
export const WorkerLine = (props: {
  readonly name: string;
  readonly text: string;
  readonly end: WorkEnd;
  /** More about it than the line says, as its title. */
  readonly detail?: string | undefined;
  /** The address of its thread: its name leads there. */
  readonly to?: string | undefined;
}) => (
  <li className="ofs-stage-worker" data-end={props.end}>
    <WorkMark end={props.end} />
    <code>
      {props.to === undefined ? (
        props.name
      ) : (
        <a href={props.to}>
          {props.name}
          <span className="kit-spoken">: open the thread</span>
        </a>
      )}
    </code>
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
  readonly end: WorkEnd;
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
      <WorkMark end={props.end} />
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
          <RecordIcon name="more" />
          <span className="kit-spoken"> of attempt {props.attempt}</span>
        </button>
      </Tooltip>
    )}
  </li>
);

/**
 * A gate that was answered: its name, the answer, who gave it and when. The note written with the
 * answer is a part of the row: open while the row is the newest, and its first words after that.
 */
export function GateLine(props: {
  readonly name: string;
  readonly answer: string;
  readonly by: string;
  /** The note as it was written, and as it is to be read. */
  readonly note?:
    | { readonly text: string; readonly drawn: ReactNode }
    | undefined;
  /** Nothing happened since. */
  readonly newest?: boolean;
}) {
  const { name, note, newest = false } = props;
  const id = useId();
  // What a person chose holds until the row is the newest no more.
  const [chosen, setChosen] = useState({ newest, open: newest });
  const open = chosen.newest === newest ? chosen.open : newest;
  const line = (
    <>
      <span className="ofs-stage-tile">
        <RecordIcon name="hand" />
      </span>
      <code className="ofs-stage-name">{name}</code>{" "}
      <span className="ofs-stage-answer">{props.answer}</span>{" "}
      <span className="ofs-stage-by">{props.by}</span>{" "}
      {note !== undefined && !open && (
        <span className="ofs-stage-gate-first">{firstWords(note.text)}</span>
      )}
      <span className="ofs-stage-end">
        <RecordIcon name="done" />
        <span className="kit-spoken">answered</span>
      </span>
    </>
  );
  if (note === undefined)
    return (
      <li className="ofs-stage-gate" title={name}>
        <div className="ofs-stage-gate-row">{line}</div>
      </li>
    );
  return (
    <li className="ofs-stage-gate">
      <button
        type="button"
        className="ofs-stage-gate-row"
        title={name}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setChosen({ newest, open: !open })}
      >
        <RecordIcon name="more" />
        {line}
      </button>
      {open && (
        <div id={id} className="ofs-stage-gate-note">
          <AgentText>{note.drawn}</AgentText>
        </div>
      )}
    </li>
  );
}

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
    <span>
      <After text={props.more} />
    </span>
  </p>
);

/** Before the first stage has begun: where the record starts, and what follows. */
export const StartingCard = (props: {
  readonly title: ReactNode;
  /** The look of the stage it starts at. */
  readonly look?: StageLook | undefined;
  readonly foot?: string | undefined;
}) => (
  <li className="ofs-stage-starting">
    <p className="ofs-stage-starting-title">
      <StageTile look={props.look} />
      <span>{props.title}</span>
    </p>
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
