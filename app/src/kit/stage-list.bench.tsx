import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { PlainPill } from "./record.tsx";
import {
  AttemptLine,
  EventLine,
  GateLine,
  StageList,
  StageRow,
  StagesBefore,
  StageStrip,
  StageWorkers,
  StartingCard,
  StartingLine,
  WorkedFor,
  WorkerLine,
} from "./stage-list.tsx";
import { BlockPerson, StageBlock } from "./stage-open.tsx";
import { StepInLine, StepInWords } from "./step-in.tsx";
import { StageName } from "./stage-name.tsx";

const NOTE_TEXT = `Keep it to the index. The search page can wait: it has its own cache, and changing both at once makes the review harder.

Two things I care about:

- The old index is there until the new one is whole.
- A build that fails says so in the morning.`;
/** What an answer opens to: the page gives it the block of a stage. */
const ANSWERED = (
  <StageBlock
    name="ship"
    to="#stage"
    lead="Is this the plan to build?"
    facts={[
      { label: "Answer", value: "Approve" },
      { label: "Note", value: NOTE_TEXT },
    ]}
    by={{ person: <BlockPerson name="sam" /> }}
  />
);

/** In the page a press closes the stage; here the row stays, to be looked at. */
const nothing = () => undefined;
const THREAD = "/workbench?section=stage-list";

const STAGE_LIST_STATES: readonly BenchState[] = [
  {
    name: "every row",
    draw: (surface) => (
      <StageList label={`What happened, on ${surface}`}>
        <WorkedFor text="Worked for 4m 2s" />
        <StageRow name="plan" words="Completed in 4m 2s" end="done" />
        <StageWorkers label="Workers of the stage">
          <WorkerLine
            name="planner"
            text="claude / sonnet · 2 turns"
            end="done"
            to={THREAD}
          />
        </StageWorkers>
        <GateLine name="approve-plan" answer="approve" by="by sam · 12m ago" />
        <StageRow
          name="implement"
          words="Running for 8m"
          end="run"
          to={THREAD}
          fold={{ open: false, onPress: nothing }}
        />
        <StageRow name="review" words="Waiting on you · 2m" end="wait" />
        <StageRow name="check" words="Failed after 3m" end="fail" />
        <StageWorkers label="Workers of the stage">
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
    name: "an answer with a note: the newest, and later",
    draw: (surface) => (
      <StageList label={`Notes, on ${surface}`}>
        <GateLine
          name="approve-plan"
          answer="approve"
          by="by sam · 1h 4m ago"
          note={NOTE_TEXT}
        >
          {ANSWERED}
        </GateLine>
        <GateLine
          name="ship"
          answer="approve"
          by="by sam · just now"
          note={NOTE_TEXT}
          newest
        >
          {ANSWERED}
        </GateLine>
      </StageList>
    ),
  },
  {
    name: "attempts, and what a person settled",
    draw: (surface) => (
      <StageList label={`Attempts, on ${surface}`}>
        <StageRow
          name="security-check"
          words="Failed after 2 attempts · 9m"
          end="fail"
          look={{ icon: "security", hue: "security" }}
        />
        <StageWorkers label="Workers of the stage">
          <AttemptLine
            attempt={1}
            end="fail"
            words="Check failed"
            took="4m"
            code="npm test"
            detail="exited 1"
            output="Show output"
          />
          <AttemptLine attempt={2} end="done" words="Accepted" took="5m" />
          <AttemptLine attempt={3} end="run" words="Running" />
        </StageWorkers>
        <StepInLine
          icon="check"
          title="Marked resolved"
          pill={<PlainPill icon="check" text="Resolved ·" code="c41a9b2" />}
          who={{ kind: "person", words: "sam" }}
          when="2m ago"
        >
          <StepInWords text="Fixed by hand." />
        </StepInLine>
      </StageList>
    ),
  },
  {
    name: "starting",
    draw: (surface) => (
      <StageList label={`Starting, on ${surface}`}>
        <StartingLine text="Starting task…" />
        <StartingCard
          title={
            <>
              Starting at <StageName id="plan" />
            </>
          }
          look={{ icon: "spec", hue: "spec" }}
          foot="Runner: this machine"
        />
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
    name: "a stage that was opened",
    draw: (surface) => (
      <StageList label={`An opened stage, on ${surface}`}>
        <StageRow
          name="implement"
          words="Completed in 4m 2s · then Note change"
          end="done"
          to={THREAD}
          talk={THREAD}
          fold={{ open: true, onPress: nothing }}
        />
        <StageRow name="review" words="Running for 8m" end="run" />
      </StageList>
    ),
  },
  {
    name: "the stages before",
    draw: (surface) => (
      <StageList label={`What came before, on ${surface}`}>
        <StagesBefore text="7 steps completed">
          <StageRow name="plan" words="Completed in 4m 2s" end="done" />
        </StagesBefore>
        <StageRow name="review" words="Running for 8m" end="run" />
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
        <StageWorkers label={LONG}>
          <WorkerLine name={UNBROKEN} text={LONG} end="done" />
        </StageWorkers>
        <GateLine name={UNBROKEN} answer={LONG} by="by sam" />
        <GateLine name={UNBROKEN} answer="approve" by="by sam" note={LONG}>
          {LONG}
        </GateLine>
        <EventLine icon="cross" text={LONG} fail from={UNBROKEN} />
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // After the parts of Metrics, where it stood in the list.
  {
    id: "stage-list",
    title: "StageList",
    order: 397,
    states: STAGE_LIST_STATES,
  },
];
