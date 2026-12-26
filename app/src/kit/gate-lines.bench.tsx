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
          how={[
            { label: "Command", value: <code>test -f build.ok</code> },
            { label: "Exit code", value: 1 },
          ]}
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
          how={[
            { label: "Decided by", value: "The worker" },
            { label: "Reason", value: "Docs only, no scope to approve" },
          ]}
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
          facts={[
            { label: "By", value: "release-desk" },
            { label: "Answered", value: "29m ago" },
            { label: "Waited", value: "12m" },
          ]}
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
          words="The answer at scoping sent it to ready-for-review"
        />
      </StageList>
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <StageList label={`Long, on ${surface}`}>
        <ClosedGateLine
          name={UNBROKEN}
          after={UNBROKEN}
          how={[{ label: "Reason", value: LONG }]}
        />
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
