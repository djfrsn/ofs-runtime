import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { AttemptLine } from "./attempt-line.tsx";
import {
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
} from "./stage-list.tsx";
import { WorkersFold } from "./stage-workers.tsx";
import { BlockPerson, StageBlock } from "./stage-open.tsx";
import { StepInLine, StepInWords } from "./step-in.tsx";
import { StageName } from "./stage-name.tsx";
import { AgentSaid, SaidToAgent, TalkEntries } from "./talk.tsx";
import { WorkerQuiet, WorkerTalk } from "./worker-talk.tsx";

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

const talkWith = (name: string, of: string) => ({
  name,
  of,
  look: { icon: "lifecycle" } as const,
  turns: "3 turns",
  onTurn: nothing,
  head: <StageName id={of} />,
  children: undefined,
});

/** What an answered gate keeps for its card. */
const BY_SAM = [
  { label: "By", value: "sam" },
  { label: "Answered", value: "12m ago" },
];

const STAGE_LIST_STATES: readonly BenchState[] = [
  {
    name: "every row",
    draw: (surface) => (
      <StageList label={`What happened, on ${surface}`}>
        <WorkedFor text="Worked for 4m 2s" />
        <StageRow name="plan" words="Completed in 4m 2s" end="done" />
        <StageWorkers label="Workers of the stage">
          <WorkerTalk {...talkWith("planner", "Plan")} open={false} />
        </StageWorkers>
        <GateLine name="approve-plan" answer="approve" facts={BY_SAM} />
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
          <WorkerTalk {...talkWith("checker", "Check")} open={false} />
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
          facts={BY_SAM}
          note={NOTE_TEXT}
        >
          {ANSWERED}
        </GateLine>
        <GateLine
          name="ship"
          answer="approve"
          facts={BY_SAM}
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
          words="Failed after 9m"
          facts={[{ label: "Attempts", value: 2 }]}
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
            output={{ open: true, onTurn: () => {}, text: "1 test failed" }}
          />
          <AttemptLine attempt={2} end="done" words="Accepted" took="5m" />
          <AttemptLine attempt={3} end="run" words="Running" />
        </StageWorkers>
        <StepInLine
          icon="check"
          title="Marked resolved"
          facts={[{ label: "Commit", value: <code>c41a9b2</code> }]}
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
    name: "one worker, and three",
    draw: (surface) => (
      <StageList label={`Workers, on ${surface}`}>
        <StageRow name="implement" visit={2} words="Running for 8m" end="run" />
        <StageWorkers label="The worker of the stage">
          <WorkerTalk {...talkWith("implementer", "Implement")} open={false} />
        </StageWorkers>
        <StageRow name="review" words="Failed after 3m" end="fail" />
        <StageWorkers label="The workers of the review">
          <WorkersFold count={3}>
            <WorkerTalk {...talkWith("reviewer", "Review")} open={false} />
            <WorkerTalk
              {...talkWith("reviewer", "Review")}
              again={2}
              open={false}
            />
            <WorkerTalk {...talkWith("docs-reviewer", "Review")} open={false} />
          </WorkersFold>
        </StageWorkers>
      </StageList>
    ),
  },
  {
    name: "the conversation of a worker",
    draw: (surface) => (
      <StageList label={`Conversations, on ${surface}`}>
        <StageRow name="plan" words="Completed in 4m" end="done" to={THREAD} />
        <StageWorkers label="The worker of the plan">
          <WorkerTalk {...talkWith("planner", "Plan")} open={false} />
        </StageWorkers>
        <StageRow name="implement" words="Running" end="run" to={THREAD} />
        <StageWorkers label="The worker that is at work">
          <WorkerTalk {...talkWith("implementer", "Implement")} open>
            <TalkEntries
              label={`Conversation of the implementer, on ${surface}`}
              follows={false}
              ids={[]}
            >
              <SaidToAgent text="Build it.">Build it.</SaidToAgent>
              <AgentSaid>The index is built at night.</AgentSaid>
            </TalkEntries>
          </WorkerTalk>
        </StageWorkers>
        <StageRow name="review" words="Failed" end="fail" to={THREAD} />
        <StageWorkers label="A worker without a turn">
          <WorkerQuiet name="reviewer" look={{ icon: "reviewer" }} />
        </StageWorkers>
      </StageList>
    ),
  },
  {
    name: "a stage that was opened",
    draw: (surface) => (
      <StageList label={`An opened stage, on ${surface}`}>
        <StageRow
          name="implement"
          words="Completed in 4m 2s"
          facts={[{ label: "Followed by", value: "Note change" }]}
          visit={2}
          end="done"
          to={THREAD}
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
        <StagesBefore text="7 earlier stages" open={false} onPress={nothing} />
        <StageRow name="review" words="Running for 8m" end="run" />
      </StageList>
    ),
  },
  {
    name: "completed",
    draw: () => (
      <StageStrip
        text="Completed in 58m"
        facts={[{ label: "Stages", value: 5 }]}
      />
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`Long, on ${surface}`}>
        <WorkedFor text={LONG} />
        <StageRow name={UNBROKEN} words="Completed in 4m" end="done" />
        <StageWorkers label={LONG}>
          <WorkerTalk {...talkWith(UNBROKEN, "Plan")} open={false} />
        </StageWorkers>
        <GateLine name={UNBROKEN} answer={LONG} facts={BY_SAM} />
        <GateLine name={UNBROKEN} answer="approve" facts={BY_SAM} note={LONG}>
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
