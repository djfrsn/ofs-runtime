/** How a benchmark run stands, in the words and the mark of its row. */
import type { State } from "../../kit/state-mark.tsx";
import type { RunRowData } from "./reads.ts";

interface Standing {
  readonly text: string;
  readonly state: State;
  readonly why: string;
}

const SUCCEEDED: Standing = {
  text: "Succeeded",
  state: "ok",
  why: "The run wrote its report",
};

/** A queued run by the state its log gives it. */
const STANDINGS: ReadonlyMap<string, Standing> = new Map([
  [
    "queued",
    { text: "Queued", state: "held", why: "No trial of it has started" },
  ],
  ["running", { text: "Running", state: "run", why: "Its trials run" }],
  [
    "cancelling",
    {
      text: "Cancelling",
      state: "run",
      why: "Its running trials finish and no other starts",
    },
  ],
  [
    "cancelled",
    {
      text: "Cancelled",
      state: "warn",
      why: "A person cancelled it; what had run is kept",
    },
  ],
  [
    "failed",
    {
      text: "Failed",
      state: "fail",
      why: "A configuration of it measured nothing",
    },
  ],
]);

/** A run whose report cannot be read is failed whatever its log says; one without a state is over. */
export function standingOf({
  state,
  reason,
  problem,
}: Pick<RunRowData, "state" | "reason" | "problem">): Standing {
  if (problem !== undefined)
    return { text: "Failed", state: "fail", why: problem };
  const standing = STANDINGS.get(state ?? "") ?? SUCCEEDED;
  return reason === undefined ? standing : { ...standing, why: reason };
}

/** Whether the run has not ended: there is no result of it to show yet. */
export const goesOn = ({ state }: RunRowData) =>
  state === "queued" || state === "running" || state === "cancelling";
