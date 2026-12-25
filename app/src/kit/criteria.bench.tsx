import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import { CriteriaCard, CriteriaOpener, CriterionRow } from "./criteria.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList, StageRow } from "./stage-list.tsx";

const FIRST =
  "Given a night with new notes, when the job has ended, then a search finds each of them.";
const SECOND =
  "Given the job fails half way, when a person searches, then the index of the day before answers.";

const reviewed = (
  <CriteriaCard
    tally="1 of 2 met"
    tone="fail"
    source="Proposed by role foreman · approved at gate criteria by sam · 56m ago"
  >
    <CriterionRow
      id="AC1"
      text={FIRST}
      mark="met"
      said={{
        words: "Met, says the review:",
        text: (
          <p>
            <code>test/index/nightly.test.ts:41</code> searches after the job.
          </p>
        ),
      }}
    />
    <CriterionRow
      id="AC2"
      text={SECOND}
      mark="unmet"
      said={{
        words: "Not met, says the review:",
        text: (
          <>
            <p>The index is swapped too early:</p>
            <ul>
              <li>
                <code>src/index/swap.ts:88</code> swaps before the last batch.
              </li>
              <li>Nothing tests a job that fails half way.</li>
            </ul>
          </>
        ),
      }}
      flag="flagged proof"
    />
    <CriterionRow
      id="AC3"
      text="Given the two indexes are swapped, then no search was refused."
      mark="removed"
      under="Removed at gate ship by sam · 6m ago"
    />
  </CriteriaCard>
);

/** The line among the rows of what happened; the page holds whether it is open. */
function Opening(props: { readonly surface: string; readonly open: boolean }) {
  const [open, setOpen] = useHeld(props.open);
  return (
    <StageList label={`Criteria, on ${props.surface}`}>
      <StageRow name="criteria" words="Completed in 4m 2s" end="done" />
      <CriteriaOpener
        text="Proposed 2 acceptance criteria"
        open={open}
        onOpenChange={setOpen}
      >
        {reviewed}
      </CriteriaOpener>
      <StageRow name="implement" words="Not started" end="idle" />
    </StageList>
  );
}

const STATES: readonly BenchState[] = [
  { name: "card: reviewed", draw: () => reviewed },
  {
    name: "card: proposed",
    draw: () => (
      <CriteriaCard
        tally="2 proposed, not in force until gate criteria is answered"
        tone="wait"
        source="Proposed by role foreman · 2m ago"
      >
        <CriterionRow id="AC1" text={FIRST} mark="proposed" />
        <CriterionRow id="AC2" text={SECOND} mark="proposed" />
      </CriteriaCard>
    ),
  },
  {
    name: "card: all proven",
    draw: () => (
      <CriteriaCard
        tally="2 of 2 proven"
        tone="ok"
        source="From the proof plan"
      >
        <CriterionRow
          id="AC1"
          text={FIRST}
          mark="met"
          under="Proven by the test"
        />
        <CriterionRow id="AC2" text={SECOND} mark="open" />
      </CriteriaCard>
    ),
  },
  {
    name: "card: none",
    draw: () => <CriteriaCard none="This task has no acceptance criteria." />,
  },
  {
    name: "card: long text",
    draw: () => (
      <CriteriaCard tally={LONG} source={LONG}>
        <CriterionRow
          id="AC1"
          text={LONG}
          mark="met"
          under={LONG}
          flag="flagged proof"
        />
        <CriterionRow id="AC2" text={UNBROKEN} mark="open" under={UNBROKEN} />
      </CriteriaCard>
    ),
  },
  {
    name: "line that opens",
    draw: (surface) => <Opening surface={surface} open={false} />,
  },
  {
    name: "line, opened",
    draw: (surface) => <Opening surface={surface} open />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "criteria", title: "Criteria", order: 399, states: STATES },
];
