import "./kit.css";

export type State = "ok" | "fail" | "run" | "warn" | "merge" | "held";

/**
 * The one mark of a state in the kit, always beside its word. Each state has a shape of its own as
 * well as a colour: ok a dot, fail a square, run a ring, warn a triangle, merge a diamond, held two
 * bars, and a thin ring for what has no state. Only a run that is live pulses.
 */
export function StateMark(props: {
  readonly state: State | "none";
  readonly live?: boolean | undefined;
  /** As large as an icon, at the start of a row. */
  readonly large?: boolean;
}) {
  const { state, live = false, large } = props;
  return (
    <span
      className={live && state === "run" ? "kit-mark kit-live" : "kit-mark"}
      data-state={state}
      data-large={large}
      aria-hidden="true"
    />
  );
}
