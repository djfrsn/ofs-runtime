/** What an opened stage shows: one look for each kind of what a task records of one. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList, StageRow } from "./stage-list.tsx";
import {
  BlockFail,
  type BlockFinding,
  BlockModel,
  BlockPerson,
  BlockSize,
  BlockWorker,
  StageBlock,
  type StageBlockProps,
  StageBlockRow,
} from "./stage-open.tsx";

const nothing = () => undefined;

const MODEL = <BlockModel adapter="claude-code" model="claude-opus-5-6" />;
const WORKER = (
  <BlockWorker id="lifecycle-worker" look={{ icon: "lifecycle" }} />
);
const ROBOT = <BlockWorker id="odd-jobs" look={{ icon: "worker" }} />;

const finding = (at: number, blocks = false): BlockFinding => ({
  id: String(at),
  title: `The new index is read before it is whole, case ${at}`,
  place: `index.ts:${at * 14}`,
  blocks,
});

const Under = (props: { on: string; what: string; block: StageBlockProps }) => (
  <StageList label={`${props.what}, on ${props.on}`}>
    <StageRow
      name={props.block.name}
      words="Completed in 4m 2s"
      end="done"
      to="#thread"
      talk="#conversation"
      fold={{ open: true, onPress: nothing }}
    />
    <StageBlockRow to="#stage" {...props.block} />
  </StageList>
);

const under = (name: string, block: StageBlockProps): BenchState => ({
  name,
  draw: (surface) => <Under on={surface} what={name} block={block} />,
});

const STATES: readonly BenchState[] = [
  under("agent work", {
    name: "implement",
    lead: "Built the index at night and swapped the two when the new one is whole",
    facts: [
      {
        label: "Files",
        value: (
          <>
            5<BlockSize added={142} removed={18} />
          </>
        ),
      },
    ],
    by: { model: MODEL, worker: WORKER, cost: "$0.96" },
  }),
  under("agent work, by a worker on the robot", {
    name: "tidy",
    lead: "Failed: the check did not pass",
    mark: "fail",
    by: { model: MODEL, worker: ROBOT, cost: "$0.12" },
  }),
  under("review", {
    name: "review",
    lead: "Changes requested",
    mark: "fail",
    facts: [
      { label: "Criteria", value: "2 of 3 met" },
      {
        label: "Findings",
        value: (
          <>
            5 · <BlockFail>1 blocking</BlockFail>
          </>
        ),
      },
    ],
    findings: [finding(1, true), ...[2, 3, 4, 5].map((at) => finding(at))],
    by: { model: <BlockModel model="gpt-terra" />, cost: "$0.31" },
  }),
  under("review, nothing found", {
    name: "review",
    lead: "Approved",
    mark: "ok",
    facts: [{ label: "Criteria", value: "3 of 3 met" }],
    by: { model: <BlockModel model="gpt-terra" /> },
  }),
  under("delivery", {
    name: "deliver",
    lead: `#${132} Build the search index at night`,
    pull: "open",
    facts: [
      { label: "State", value: "Open" },
      { label: "CI", value: "27 of 27 passed", mark: "ok" },
      { label: "Conflict", value: "2 files with main", mark: "fail" },
    ],
  }),
  under("command", {
    name: "land",
    lead: "The change fails the tests on the newest main",
    mark: "fail",
    facts: [
      { label: "Passed", value: "214" },
      { label: "Failed", value: "3" },
      { label: "Runs", value: "3 over 14m" },
    ],
  }),
  under("answer", {
    name: "plan",
    lead: "Is this the plan to build?",
    facts: [
      { label: "Answer", value: "Approve" },
      { label: "Note", value: "Keep it to the index." },
    ],
    by: { person: <BlockPerson name="sam" /> },
  }),
  {
    name: "without a page to open",
    draw: () => (
      <StageBlock
        name="implement"
        lead="Built the index at night"
        by={{ model: MODEL, worker: WORKER, cost: "$0.96" }}
      />
    ),
  },
  under("long text", {
    name: UNBROKEN,
    lead: LONG,
    mark: "fail",
    facts: [
      { label: "Passed", value: UNBROKEN },
      { label: UNBROKEN, value: LONG },
    ],
    findings: [
      { id: "1", title: LONG, place: `${UNBROKEN}.ts:120456`, blocks: true },
      { id: "2", title: UNBROKEN, place: "a.ts", blocks: false },
    ],
    by: {
      model: <BlockModel model={UNBROKEN} />,
      worker: <BlockWorker id={UNBROKEN} look={{ icon: "worker" }} />,
      person: <BlockPerson name={UNBROKEN} />,
      cost: "$1,204.00",
    },
  }),
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "stage-open", title: "StageBlock", states: STATES },
];
