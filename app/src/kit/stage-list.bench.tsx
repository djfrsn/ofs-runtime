import type { BenchState } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  EventLine,
  GateLine,
  StageList,
  StageRow,
  StageStrip,
  StageWorkers,
  WorkedFor,
  WorkerLine,
} from "./stage-list.tsx";

export const STAGE_LIST_STATES: readonly BenchState[] = [
  {
    name: "every row",
    draw: (surface) => (
      <StageList label={`What happened, on ${surface}`}>
        <WorkedFor text="Worked for 4m 2s" />
        <StageRow name="plan" words="Completed in 4m 2s" end="done" />
        <StageWorkers text="Launched 1 worker">
          <WorkerLine
            name="planner"
            text="claude / sonnet · 2 turns"
            end="done"
          />
        </StageWorkers>
        <GateLine name="approve-plan" answer="approve" by="by sam · 12m ago" />
        <StageRow name="implement" words="Running for 8m" end="run" />
        <StageRow name="review" words="Waiting on you · 2m" end="wait" />
        <StageRow name="check" words="Failed after 3m" end="fail" />
        <StageWorkers text="Launched 1 worker">
          <WorkerLine
            name="checker"
            text="check unit-tests failed"
            end="fail"
          />
        </StageWorkers>
        <StageRow name="hold" words="Held before visit 1" end="held" />
        <StageRow name="stop" words="Cancelled after 1m" end="stopped" />
        <EventLine icon="cross" text="the check failed 3 times" fail />
        <EventLine icon="check" text="Marked resolved by sam" />
        <StageRow name="deliver" words="Not started" end="idle" />
      </StageList>
    ),
  },
  {
    name: "a row from a plugin",
    draw: (surface) => (
      <StageList label={`From outside, on ${surface}`}>
        <EventLine icon="cross" text="CI failed on main" fail from="ci-watch" />
        <EventLine icon="clock" text="A review is asked for" from="reviews" />
      </StageList>
    ),
  },
  {
    name: "completed",
    draw: () => <StageStrip text="Completed in 58m" more="· 5 stages" />,
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`Long, on ${surface}`}>
        <WorkedFor text={LONG} />
        <StageRow name={UNBROKEN} words="Completed in 4m" end="done" />
        <StageWorkers text={LONG}>
          <WorkerLine name={UNBROKEN} text={LONG} end="done" />
        </StageWorkers>
        <GateLine name={UNBROKEN} answer={LONG} by="by sam" />
        <EventLine icon="cross" text={LONG} fail from={UNBROKEN} />
      </StageList>
    ),
  },
];
