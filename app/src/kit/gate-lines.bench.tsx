import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  CheckpointLine,
  ClosedGateLine,
  PreApprovedLine,
} from "./gate-lines.tsx";
import type { Place } from "./place.ts";
import { LONG, UNBROKEN } from "./samples.ts";
import { GateLine, StageList } from "./stage-list.tsx";

/** Where a made-up answer is. */
const ANSWER: Place = { kind: "inside", path: "workbench" };

const GATE_LINE_STATES: readonly BenchState[] = [
  {
    name: "A gate a command kept closed",
    draw: (surface) => (
      <StageList label={`Closed by a command, on ${surface}`}>
        <ClosedGateLine
          name="cut"
          after="release"
          how={
            <>
              <code>test -f build.ok</code> exited 1
            </>
          }
        />
      </StageList>
    ),
  },
  {
    name: "A gate the worker kept closed",
    draw: (surface) => (
      <StageList label={`Closed by the worker, on ${surface}`}>
        <ClosedGateLine
          name="scoping"
          after="triage"
          how="the worker decided: docs-only change, no scope to approve"
        />
      </StageList>
    ),
  },
  {
    name: "A gate answered ahead",
    draw: (surface) => (
      <StageList label={`Answered ahead, on ${surface}`}>
        <GateLine
          name="scoping"
          answer="Approved scope"
          by="by release-desk · 29m ago · waited 12m · task to ready-for-review"
        />
        <PreApprovedLine
          name="spec-review"
          at={<code>scoping</code>}
          to={<code>ready-for-review</code>}
          answer={ANSWER}
        />
        <PreApprovedLine
          name="docs-review"
          at="the last stop"
          to="the pull request"
        />
      </StageList>
    ),
  },
  {
    name: "A checkpoint that was passed",
    draw: (surface) => (
      <StageList label={`Passed, on ${surface}`}>
        <CheckpointLine
          name="spec-done"
          words="kept going: the answer at scoping sent it to ready-for-review"
        />
      </StageList>
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <StageList label={`Long, on ${surface}`}>
        <ClosedGateLine name={UNBROKEN} after={UNBROKEN} how={LONG} />
        <PreApprovedLine
          name={UNBROKEN}
          at={<code>{UNBROKEN}</code>}
          to={<code>{UNBROKEN}</code>}
          answer={ANSWER}
        />
        <CheckpointLine name={UNBROKEN} words={LONG} />
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "gate-lines", title: "GateLines", states: GATE_LINE_STATES },
];
