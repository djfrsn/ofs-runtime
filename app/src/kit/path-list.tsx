/**
 * The way a record took and has ahead, in a card beside what happened to it (`SideCard`): its steps
 * in their order, each with where the record stands to it. Its styles are the record's.
 */
import { useId, useState } from "react";
import { MoreBetween } from "./more-between.tsx";
import "./record.css";

/** Where a step of a path stands: passed, where the record is now (and how), or still ahead. */
export type PathState =
  | "done"
  | "wait"
  | "run"
  | "fail"
  | "held"
  | "ahead"
  | "closed"
  | "preapproved"
  | "stopped"
  | "cancelled";

const PATH_WORDS = {
  done: "passed",
  wait: "waits on a person here",
  run: "is here",
  fail: "failed here",
  held: "is held here",
  ahead: "ahead",
  closed: "passed without being opened",
  preapproved: "passed, answered ahead by a person's approval",
  stopped: "stopped here",
  cancelled: "cancelled here",
} satisfies Record<PathState, string>;

export interface PathStep {
  readonly id: string;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly state: PathState;
  /** What is said of it in passing, after its name: "not opened". */
  readonly note?: string | undefined;
  /** How often the record was at it: said from twice on. */
  readonly times?: number;
  /** It belongs to the stage before it, as a gate does, and is not counted as one. */
  readonly after?: boolean;
  /** Opens what happened at it elsewhere on the page, or closes it; without it, it is a line. */
  readonly onPress?: () => void;
  /** What happened at it is open. */
  readonly open?: boolean;
  /** How long the record was at it, all times together: "1h 24m 12s". */
  readonly time?: string | undefined;
}

/** One step, for a list of them: `PathList` here, and `PathGroups`. */
export function PathStepRow({ step }: { readonly step: PathStep }) {
  const { id, name, known, state, note, times = 1, onPress, time } = step;
  const says = (
    <>
      <span className="ofs-path-dot" />
      {known === undefined ? name : <span title={known}>{name}</span>}
      {times > 1 && (
        <>
          <span className="ofs-path-times" aria-hidden="true">
            ×{times}
          </span>
          <span className="kit-spoken">, {times} times</span>
        </>
      )}
      <span className="kit-spoken">: {PATH_WORDS[state]}</span>
      {note !== undefined && <span className="ofs-path-note">{note}</span>}
      {time !== undefined && (
        <>
          {" "}
          <span className="ofs-path-time">{time}</span>
        </>
      )}
    </>
  );
  return (
    <li data-state={state}>
      {onPress === undefined ? (
        <span className="ofs-path-step">{says}</span>
      ) : (
        <button
          type="button"
          id={id}
          className="ofs-path-step"
          aria-expanded={step.open === true}
          onClick={onPress}
        >
          {says}
        </button>
      )}
    </li>
  );
}

/** The most stages a path lists before it folds those that are neither its first nor its current. */
const MOST_STAGES = 4;

/** The states of a step the record is past, or has not come to. */
export const ELSEWHERE: ReadonlySet<PathState> = new Set([
  "done",
  "ahead",
  "closed",
  "preapproved",
]);

/** A stage with the rows that belong to it. */
type Stage = readonly PathStep[];

const stagesOf = (all: readonly PathStep[]): readonly Stage[] => {
  const stages: PathStep[][] = [];
  for (const step of all) {
    const last = stages.at(-1);
    if (step.after === true && last !== undefined) last.push(step);
    else stages.push([step]);
  }
  return stages;
};

/** Where the record is, or where it ended: of a record that is over, the last stage it was at. */
function currentOf(stages: readonly Stage[]): number {
  const here = stages.findLastIndex((stage) =>
    stage.some(({ state }) => !ELSEWHERE.has(state)),
  );
  if (here >= 0) return here;
  return Math.max(
    0,
    stages.findLastIndex(([step]) => step?.state !== "ahead"),
  );
}

const steps = (stages: readonly Stage[]) =>
  stages.flat().map((step) => <PathStepRow key={step.id} step={step} />);

/** One line that says how many stages it holds, and opens them in place. */
function Rest(props: {
  readonly stages: readonly Stage[];
  /** What stands with them, as the gates of the stage before; not counted. */
  readonly with?: Stage;
  readonly says?: string;
}) {
  const { stages, says } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li
      className="ofs-path-rest"
      // Which steps it folds away, for what looks for the place of one.
      data-steps={stages
        .flat()
        .map((step) => step.id)
        .join(" ")}
    >
      <MoreBetween
        count={stages.length}
        what={stages.length === 1 ? "stage" : "stages"}
        says={says}
        open={open}
        controls={id}
        onPress={() => setOpen(!open)}
      />
      <ol id={id} className="ofs-path" hidden={!open}>
        {open && steps([props.with ?? [], ...stages])}
      </ol>
    </li>
  );
}

/**
 * The steps of a record in their order, each with where the record stands to it. Of more than four
 * stages the first and the current one are listed: a line between them says how many there are and
 * opens them in place, and another does so for those still ahead.
 */
export function PathList(props: { readonly steps: readonly PathStep[] }) {
  const stages = stagesOf(props.steps);
  if (stages.length <= MOST_STAGES)
    return <ol className="ofs-path">{steps(stages)}</ol>;
  const at = currentOf(stages);
  const [first = []] = stages;
  const between = stages.slice(1, at);
  const ahead = stages.slice(at + 1);
  const folds = between.length > 0;
  return (
    <ol className="ofs-path">
      {at > 0 && steps(folds ? [first.slice(0, 1)] : [first])}
      {folds && <Rest key="between" stages={between} with={first.slice(1)} />}
      {steps(stages.slice(at, at + 1))}
      {/* A line that said "1 more" would take the room of the stage itself. */}
      {ahead.length > 1 ? (
        <Rest key="ahead" stages={ahead} says="ahead" />
      ) : (
        steps(ahead)
      )}
    </ol>
  );
}
