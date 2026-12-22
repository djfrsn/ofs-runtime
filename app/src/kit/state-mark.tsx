import "./kit.css";

export type State = "ok" | "fail" | "run" | "warn" | "merge";

/**
 * The one mark of a state in the kit, always beside its word. Each state has a shape of its own as
 * well as a colour: ok a dot, fail a square, run a ring, warn a triangle, merge a diamond, and a thin
 * ring for what has no state. Only a run that is live pulses.
 */
export function StateMark(props: {
  readonly state: State | "none";
  readonly live?: boolean | undefined;
}) {
  const { state, live = false } = props;
  return (
    <span
      className={live && state === "run" ? "kit-mark kit-live" : "kit-mark"}
      data-state={state}
      aria-hidden="true"
    />
  );
}
