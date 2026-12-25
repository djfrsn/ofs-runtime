import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import { CriteriaCard, CriteriaOpener, CriterionRow } from "./criteria.tsx";
import { FileName } from "./file-name.tsx";
import { Link } from "./link.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList, StageRow } from "./stage-list.tsx";

const FIRST =
  "Given a night with new notes, when the job has ended, then a search finds each of them.";
const SECOND =
  "Given the job fails half way, when a person searches, then the index of the day before answers.";
const THIRD =
  "Given a night of 10,000 notes, when the job begins, then it ends before morning.";

const WHOLE = { text: FIRST, whole: true } as const;

const way = (file: string, line: number) => (
  <FileName
    key={file}
    text={`${file}:${line}`}
    short={`${file.slice(file.lastIndexOf("/") + 1)}:${line}`}
    way={{
      kind: "editor",
      address: `/api/task/t-made01/editor/open?file=${encodeURIComponent(file)}&line=${line}`,
      onOpen: () => undefined,
    }}
  />
);

/** Judged by a review: one not met and one not proven, which stand first and are open. */
const rows = (
  <>
    <CriterionRow
      id="AC2"
      line={SECOND}
      text={SECOND}
      whole
      mark="unmet"
      found={
        <>
          <p>The index is swapped too early:</p>
          <ul>
            <li>The last batch is written after the swap.</li>
            <li>Nothing tests a job that fails half way.</li>
          </ul>
        </>
      }
      places={[way("src/index/swap.ts", 88)]}
      flag="flagged proof"
    />
    <CriterionRow
      id="AC4"
      line={THIRD}
      text={THIRD}
      whole
      mark="unproven"
      found={<p>Nothing measures it: no test has a long night.</p>}
    />
    <CriterionRow
      id="AC1"
      line={FIRST}
      {...WHOLE}
      mark="met"
      found={<p>A test searches after the job and finds each note.</p>}
      places={[
        way("test/index/nightly.test.ts", 41),
        way("src/index/job.ts", 19),
      ]}
    />
    <CriterionRow
      id="AC3"
      line="Given the two indexes are swapped, then no search was refused."
      text=""
      whole
      mark="removed"
      under="Removed at gate ship by sam · 6m ago"
    />
  </>
);

const reviewed = (
  <CriteriaCard
    tally="1 of 3 met"
    tone="fail"
    source="Proposed by role foreman · approved at gate criteria by sam · 56m ago"
    end={<Link text="Evidence" small to={{ kind: "inside", path: "/tasks" }} />}
  >
    {rows}
  </CriteriaCard>
);

const met = () => (
  <CriteriaCard tally="1 of 1 met" tone="ok">
    <CriterionRow
      id="AC1"
      line={FIRST}
      {...WHOLE}
      mark="met"
      found={<p>A test searches after the job and finds each note.</p>}
      places={[way("test/index/nightly.test.ts", 41)]}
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
  { name: "card: all met", draw: met },
  { name: "card: all met, hover", force: "hover", draw: met },
  { name: "card: all met, focus", force: "focus", draw: met },
  {
    name: "card: not reviewed",
    draw: () => (
      <CriteriaCard tally="Not reviewed yet">
        <CriterionRow id="AC1" line={FIRST} {...WHOLE} mark="open" />
        <CriterionRow
          id="AC2"
          line={SECOND}
          text={SECOND}
          whole
          mark="open"
          under="Changed at gate ship by sam · 6m ago"
        />
      </CriteriaCard>
    ),
  },
  {
    name: "card: proposed",
    draw: () => (
      <CriteriaCard
        tally="2 proposed, not in force until gate criteria is answered"
        tone="wait"
        source="Proposed by role foreman · 2m ago"
      >
        <CriterionRow id="AC1" line={FIRST} {...WHOLE} mark="proposed" />
        <CriterionRow
          id="AC2"
          line={SECOND}
          text={SECOND}
          whole
          mark="proposed"
        />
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
          line={LONG}
          text={
            <ul>
              <li>{LONG}</li>
              <li>{UNBROKEN}</li>
            </ul>
          }
          whole={false}
          mark="unmet"
          found={<p>{LONG}</p>}
          places={[way(`src/${UNBROKEN}/${UNBROKEN}.ts`, 1)]}
          under={LONG}
          flag="flagged proof"
        />
        <CriterionRow id="AC2" line={LONG} text={LONG} whole mark="met" />
        <CriterionRow
          id="AC3"
          line={UNBROKEN}
          text={UNBROKEN}
          whole
          mark="open"
          under={UNBROKEN}
        />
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
