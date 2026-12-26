/**
 * What happened to a record, stage by stage, oldest first: how long the work took, each stage with
 * what became of it, its workers, the gates that were answered, and rows from outside the control
 * room, each of which names the plugin it is from. A row that arrives is added at its time.
 */
import { type ReactNode, useId, useState } from "react";
import { firstWords } from "./first-words.ts";
import type { LineFact } from "./line-facts.tsx";
import { LineFold } from "./line-fold.tsx";
import { SaysMore } from "./says-more.tsx";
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

/** What a stage or its worker came to, in words: said beside a mark that is only seen. */
export const END_WORD = {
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
  /** The rest of what is known, in a card under the words; without `to` they take the focus for it. */
  readonly facts?: readonly LineFact[] | undefined;
}) => {
  const { words, end, to, facts = [] } = props;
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
      <SaysMore facts={facts}>{said}</SaysMore>
    </span>
  ) : (
    <Tooltip text="" facts={facts}>
      <a className="ofs-stage-said" data-end={end} href={to}>
        {said}
        <span className="kit-spoken">, open the thread</span>
      </a>
    </Tooltip>
  );
};

/** Whether what is under a stage's row is shown, and what a press on the row does about it. */
export interface StageFold {
  readonly open: boolean;
  readonly onPress: () => void;
}

/** The arrow at the start of a stage's row that opens: down while it is open. */
const StageArrow = () => (
  <span className="ofs-stage-arrow">
    <RecordIcon name="more" />
  </span>
);

/** The part of a stage's row that opens and closes it: its arrow and what names it. */
export const StageOpener = (props: {
  readonly name: string;
  /** What became of it, for who does not see the mark at the row's end. */
  readonly says: string;
  readonly fold: StageFold;
  /** What else is known of it, in a card under the row. */
  readonly facts?: readonly LineFact[] | undefined;
  readonly children: ReactNode;
}) => (
  <Tooltip text="" facts={props.facts ?? []}>
    <button
      type="button"
      className="ofs-stage-fold"
      // Its words stand beside it, and may be a link of their own.
      aria-label={`${stageName(props.name)}: ${props.says}`}
      aria-expanded={props.fold.open}
      onClick={props.fold.onPress}
    >
      <StageArrow />
      {props.children}
    </button>
  </Tooltip>
);

/** At the end of a stage's row: the way to its page with the conversation of its worker open. */
export const StageTalk = (props: {
  readonly name: string;
  readonly to: string;
}) => (
  <Tooltip text="Conversation">
    <a
      className="ofs-stage-talk"
      href={props.to}
      aria-label={`Open the conversation of ${stageName(props.name)}`}
    >
      <RecordIcon name="conversation" />
    </a>
  </Tooltip>
);

/** Which visit of its stage a row is, beside the name; a first one says nothing. */
export const StageAgain = (props: { readonly visit: number | undefined }) =>
  props.visit !== undefined &&
  props.visit > 1 && (
    <span className="ofs-stage-again">Visit {props.visit}</span>
  );

/** A stage: its tile, its name, and in words the one thing that became of it. */
export const StageRow = (props: {
  readonly name: string;
  readonly words: ReactNode;
  readonly end: StageEnd;
  /** What else is known of it, for the card of its words. */
  readonly facts?: readonly LineFact[] | undefined;
  /** Which visit of the stage it is, from 1. */
  readonly visit?: number | undefined;
  /** Without it the stage has the cube of any stage on a neutral tile. */
  readonly look?: StageLook | undefined;
  /** How risky the change is that was reviewed in it. */
  readonly risk?: ShownRisk | undefined;
  /** The address of its worker's thread; a stage without a worker has none. */
  readonly to?: string | undefined;
  /** With it a press on the row, but for its link, opens and closes the stage. */
  readonly fold?: StageFold | undefined;
  /** The address of the conversation of its worker. */
  readonly talk?: string | undefined;
}) => {
  const { name, words, end, to, fold, talk } = props;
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
        <StageOpener
          name={name}
          says={END_WORD[end]}
          fold={fold}
          // Words that lead nowhere are a part of what opens the row, and so is their card.
          facts={to === undefined ? props.facts : undefined}
        >
          {named}
        </StageOpener>
      )}
      <StageAgain visit={props.visit} />
      <StageSaid
        words={words}
        end={end}
        to={to}
        facts={to === undefined && fold !== undefined ? [] : props.facts}
      />
      {props.risk !== undefined && <RiskMark risk={props.risk} />}
      {talk !== undefined && <StageTalk name={name} to={talk} />}
    </li>
  );
};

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

/** The workers a stage ran, or its attempts, under its row: a line each. */
export const StageWorkers = (props: {
  /** What the lines are, for who does not see the row over them: "Workers of Plan". */
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <li className="ofs-stage-workers">
    <ul aria-label={props.label}>{props.children}</ul>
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
  /** What else is known of its end, for the card of the detail. */
  readonly facts?: readonly LineFact[] | undefined;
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
        <SaysMore facts={props.facts}>{props.detail}</SaysMore>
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
 * A gate that was answered: its name and the answer; who gave it and when is in its card. The row opens to what was
 * asked and answered, and is open while it is the newest; the card of a closed one has the note's first words.
 */
export function GateLine(props: {
  readonly name: string;
  readonly answer: string;
  /** Who gave it and when, for the card of the row. */
  readonly facts: readonly LineFact[];
  /** The note as it was written. */
  readonly note?: string | undefined;
  /** Nothing happened since. */
  readonly newest?: boolean;
  /** What the row opens to; without it, it does not open. */
  readonly children?: ReactNode;
}) {
  const { name, note, facts, newest = false, children } = props;
  const id = useId();
  // What a person chose holds until the row is the newest no more.
  const [chosen, setChosen] = useState({ newest, open: newest });
  const open = chosen.newest === newest ? chosen.open : newest;
  const more =
    note === undefined || open
      ? facts
      : [...facts, { label: "Note", value: firstWords(note) }];
  const line = (
    <>
      <span className="ofs-stage-tile">
        <RecordIcon name="hand" />
      </span>
      <code className="ofs-stage-name">{name}</code>{" "}
      <span className="ofs-stage-answer">{props.answer}</span>{" "}
      <span className="ofs-stage-end">
        <RecordIcon name="done" />
        <span className="kit-spoken">answered</span>
      </span>
    </>
  );
  if (children === undefined)
    return (
      <li className="ofs-stage-gate" title={name}>
        <div className="ofs-stage-gate-row">
          <SaysMore facts={more}>{line}</SaysMore>
        </div>
      </li>
    );
  return (
    <li className="ofs-stage-gate">
      <Tooltip text="" facts={more}>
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
      </Tooltip>
      {open && (
        <div id={id} className="ofs-stage-gate-more">
          {children}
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

/** One line over what happened: how the record ended; what it took is in its card. */
export const StageStrip = (props: {
  readonly text: string;
  readonly facts: readonly LineFact[];
}) => (
  <div className="ofs-stage-strip">
    <SaysMore facts={props.facts}>
      <RecordIcon name="done" />
      <b>{props.text}</b>
    </SaysMore>
  </div>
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
