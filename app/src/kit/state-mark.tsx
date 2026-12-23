import { Icon } from "./icon.tsx";
import "./kit.css";

export type State = "ok" | "fail" | "run" | "warn" | "merge" | "held";

/** The states that have a form of their own at the start of a row. */
const ROW_FORMS: ReadonlySet<string> = new Set(["warn", "held", "fail"]);

/**
 * The one mark of a state in the kit, always beside its word. Each state has a shape of its own as
 * well as a colour: ok a dot, fail a square, run a ring, warn a triangle, merge a diamond, held two
 * bars, and a thin ring for what has no state. Only a run that is live pulses.
 *
 * At the start of a `row` the mark has a place of one size, and three states that wait for a person
 * have a larger form there: warn a filled square, held a tile with a lock, fail a cross.
 */
export function StateMark(props: {
  readonly state: State | "none";
  readonly live?: boolean | undefined;
  /** At the start of a row, in a place as large as an icon. */
  readonly row?: boolean;
  /** For `ok`: a faint ring around the dot, for something that is alive now. */
  readonly ring?: boolean | undefined;
}) {
  const { state, live = false, row = false, ring } = props;
  const mark = (
    <span
      className={live && state === "run" ? "kit-mark kit-live" : "kit-mark"}
      data-state={state}
      data-large={row || undefined}
      data-ring={ring}
      aria-hidden="true"
    />
  );
  if (!row) return mark;
  return (
    <span className="kit-mark-place" aria-hidden="true">
      {ROW_FORMS.has(state) ? (
        <span className="kit-mark-row" data-state={state}>
          {state === "held" && <Icon name="lock" />}
          {state === "fail" && <Icon name="close" />}
        </span>
      ) : (
        mark
      )}
    </span>
  );
}
