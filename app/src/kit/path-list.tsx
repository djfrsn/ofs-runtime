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
}

function Step({ step }: { readonly step: PathStep }) {
  const { id, name, known, state, note, times = 1, onPress } = step;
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

/** The most stages a path lists before it folds those between its first and its last. */
const MOST_STAGES = 4;

const steps = (all: readonly PathStep[]) =>
  all.map((step) => <Step key={step.id} step={step} />);

/**
 * The steps of a record in their order, each with where the record stands to it. Of more than four
 * stages the first and the last are listed, and one line between them opens the rest in place:
 * it says how many they are and where the record is.
 */
export function PathList(props: {
  readonly steps: readonly PathStep[];
  /** Where the record is, on the line that folds: `at Scoping`. */
  readonly where?: string | undefined;
}) {
  const { steps: all, where } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  const count = all.filter(({ after }) => after !== true).length;
  const last = all.findLastIndex(({ after }) => after !== true);
  if (count <= MOST_STAGES) return <ol className="ofs-path">{steps(all)}</ol>;
  return (
    <ol className="ofs-path">
      {steps(all.slice(0, 1))}
      <li className="ofs-path-rest">
        <MoreBetween
          count={count - 2}
          what="stages"
          says={where && `· ${where}`}
          open={open}
          controls={id}
          onPress={() => setOpen(!open)}
        />
        <ol id={id} className="ofs-path" hidden={!open}>
          {open && steps(all.slice(1, last))}
        </ol>
      </li>
      {steps(all.slice(last))}
    </ol>
  );
}
