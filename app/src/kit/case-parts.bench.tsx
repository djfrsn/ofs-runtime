/** The parts a page of cases is made of: its head, its rows, and the small lists of the cards beside. */
import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Button, ButtonLink } from "./button.tsx";
import { Section, Words } from "./card.tsx";
import {
  CaseList,
  type CaseRow,
  CaseStatus,
  CasesDone,
  KindBadge,
} from "./case-list.tsx";
import { type Entry, EntryList } from "./entry-list.tsx";
import { Icon } from "./icon.tsx";
import { AmountList, type Meter, MeterList, PairList } from "./meter-list.tsx";
import { FactLine, PageHead } from "./page-head.tsx";
import { CountPill } from "./pill.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { Tabs } from "./tabs.tsx";
import { Text } from "./text.tsx";
import { WithAside } from "./with-aside.tsx";

const NOW = "2026-01-15T10:42:00.000Z";

const ROWS: readonly CaseRow[] = [
  {
    id: "1",
    to: "/workbench?section=case-list",
    kind: "factory",
    title: "Tell the implementer to run the tests before it finishes",
    state: { state: "warn", word: "Waiting for you" },
    facts: ["3 signals in 3 tasks", "check failed: tests"],
    start: "branch ofs/improve-p-1a2b3c4d-1",
    at: "2026-01-15T10:30:00.000Z",
    action: "Review",
  },
  {
    id: "2",
    to: "/workbench?section=case-list",
    kind: "factory",
    title: "Ask for changes once, with every finding in one answer",
    state: { state: "ok", word: "Merged" },
    facts: ["5 signals in 4 tasks", "visit limit reached"],
    start: "branch ofs/improve-p-5e6f7a8b-1",
    at: "2026-01-14T07:42:00.000Z",
  },
  {
    id: "3",
    to: "/workbench?section=case-list",
    kind: "factory",
    title: "permission denied: git push",
    state: { state: "none", word: "Dismissed" },
    facts: ["2 signals in 2 tasks"],
    start: "nothing kept",
    at: null,
  },
];

const LONG_ROWS = ROWS.map(
  (row): CaseRow => ({
    ...row,
    title: UNBROKEN,
    state: { state: "warn", word: "Waiting for you" },
    facts: [LONG, UNBROKEN],
    start: UNBROKEN,
  }),
);

/** Each state is a card of its own, so each has a name of its own. */
const cases =
  (rows: readonly CaseRow[], state: string) => (surface: string) => (
    <Section title={`To review, ${state}, on the ${surface}`} look="rows">
      <CaseList
        label={`Cases, ${state}, on the ${surface}`}
        rows={rows}
        now={NOW}
        empty="Nothing to review"
      />
    </Section>
  );

const done = (open: boolean) => (surface: string) => (
  <CasesDone
    title={`Done, on the ${surface}`}
    count={2}
    beside="Merged, dismissed and refused"
    open={open}
  >
    <CaseList
      label={`Cases that are done, ${open ? "open" : "closed"}, on the ${surface}`}
      rows={ROWS.slice(1)}
      now={NOW}
      empty="Nothing is done yet"
    />
  </CasesDone>
);

const CASE_LIST_STATES: readonly BenchState[] = [
  { name: "Rest", draw: cases(ROWS, "at rest") },
  { name: "Hover", force: "hover", draw: cases(ROWS, "hover") },
  { name: "Focus", force: "focus", draw: cases(ROWS, "focus") },
  { name: "Pressed", force: "pressed", draw: cases(ROWS, "pressed") },
  { name: "Empty", draw: cases([], "empty") },
  { name: "Long text", draw: cases(LONG_ROWS, "long") },
  { name: "Done, closed", draw: done(false) },
  { name: "Done, open", draw: done(true) },
  {
    name: "Kind and states alone",
    draw: () => (
      <FactLine
        before={
          <>
            <KindBadge kind="factory" />
            <CaseStatus state="warn" word="Waiting for you" />
            <CaseStatus state="ok" word="Merged" />
            <CaseStatus state="fail" word="Refused" />
            <CaseStatus state="none" word="Dismissed" />
          </>
        }
        facts={[]}
      />
    ),
  },
];

const head = (title: string, about: string) => () => (
  <PageHead
    title={title}
    about={about}
    action={
      <>
        <Button>
          <Icon name="settings" />
          Settings
        </Button>
        <Button look="primary">
          <Icon name="improvement" />
          Run now
        </Button>
      </>
    }
  >
    <FactLine
      icon="clock"
      facts={["a person starts each proposal", "11 signals counted in the log"]}
    />
  </PageHead>
);

const thing = (title: string, force: boolean) => () => (
  <PageHead
    back={{ text: "Self-improvement", to: "/workbench?section=page-head" }}
    title={title}
  >
    <FactLine
      icon="clock"
      before={
        <>
          <CaseStatus state="warn" word="Waiting for you" />
          <KindBadge kind="factory" />
        </>
      }
      facts={[
        force ? UNBROKEN : "started by release-desk at a terminal (cli)",
        "12m ago",
      ]}
    />
    <FactLine facts={["3 signals in 3 tasks", "check failed: tests"]} />
  </PageHead>
);

const answer = (surface: string) => (
  <Tabs
    label={`An answer, on the ${surface}`}
    look="segments"
    value="approve"
    onChange={() => undefined}
    items={[
      { value: "approve", label: "Approve", content: "Merge it yourself." },
      {
        value: "back",
        label: "Send back",
        content: null,
        disabled: true,
        hint: "Not built yet",
      },
      { value: "reject", label: "Reject", content: "Dismiss it." },
    ]}
  />
);

const PAGE_HEAD_STATES: readonly BenchState[] = [
  {
    name: "A page: title, what it is about, actions, a line of facts",
    draw: head("Self-improvement", "What repeats across this factory's tasks."),
  },
  { name: "A page, long text", draw: head(UNBROKEN, LONG) },
  {
    name: "A page, what it is about as a lead",
    draw: () => (
      <PageHead
        lead
        title="Inbox"
        about={LONG}
        action={
          <ButtonLink
            back
            text="Tasks"
            to={{ kind: "inside", path: "/workbench?section=page-head" }}
          />
        }
      />
    ),
  },
  {
    name: "One thing: the way back, its state and kind, its facts",
    draw: thing("Tell the implementer to run the tests", false),
  },
  {
    name: "One thing, the way back under the pointer",
    force: "hover",
    draw: thing("Tell the implementer to run the tests", false),
  },
  { name: "One thing, long text", draw: thing(UNBROKEN, true) },
  {
    name: "Cards with narrower cards beside them",
    draw: (surface) => (
      <WithAside
        label={`Beside, on the ${surface}`}
        aside={
          <Section title={`Beside, on the ${surface}`} look="rows">
            <Words>
              <Text text="A narrower card." />
            </Words>
          </Section>
        }
      >
        <Section
          title={`Rows, on the ${surface}`}
          look="rows"
          beside={<CountPill count={2} label="rows" />}
          under={<Text look="note" text="A line under the head." />}
          foot={<Text look="note" text="The foot of the card." />}
          action={<Button size="row">Open</Button>}
        >
          <Words>
            <Text text="Words that are no row." />
          </Words>
          <Words>
            <Text text="And more of them, under a line." />
          </Words>
        </Section>
      </WithAside>
    ),
  },
  { name: "Button, row", draw: () => <Button size="row">Review</Button> },
  {
    name: "Button, row, off",
    draw: () => (
      <Button size="row" aria-disabled>
        Open the task
      </Button>
    ),
  },
  { name: "Tabs as segments", draw: answer },
  { name: "Tabs as segments, hover", force: "hover", draw: answer },
  { name: "Tabs as segments, focus", force: "focus", draw: answer },
];

const METERS: readonly Meter[] = [
  {
    id: "1",
    name: "stage implement",
    kind: "permission-denied",
    bar: { done: 6, total: 3, start: "6 signals, 3 needed", end: "4 tasks" },
    line: "A candidate: Run now starts a proposal",
    note: "permission denied, every kind together",
  },
  {
    id: "2",
    name: "stage review",
    kind: "check-failed",
    bar: { done: 2, total: 3, start: "2 signals, 3 needed", end: "2 tasks" },
    line: "Under the threshold",
  },
  {
    id: "3",
    name: "worker foreman",
    kind: "error",
    line: "Nothing counted yet",
  },
];

const LONG_METERS = METERS.map((meter) => ({
  ...meter,
  name: UNBROKEN,
  kind: "permission-denied",
  line: LONG,
  note: UNBROKEN,
}));

const meters = (rows: readonly Meter[]) => (surface: string) => (
  <MeterList
    label={`Meters on the ${surface}`}
    meters={rows}
    empty="Nothing repeats yet"
  />
);

const ENTRIES: readonly Entry[] = [
  {
    id: "1",
    title: "workers/implementer/worker.md",
    mono: true,
    lines: [
      { text: "The instructions now end with a run of the tests." },
      { label: "Expected to prevent", text: "a check that fails late" },
    ],
  },
  {
    id: "2",
    title: "Task t-k3m9qa",
    to: "/workbench?section=side-lists",
    end: "e-000041",
    facts: [
      { text: "check failed" },
      { text: "Early result", known: "early_result" },
    ],
    lines: [
      {
        label: "Evidence",
        text: "https://example.com/storefront/pull/41",
        to: { kind: "outside", url: "https://example.com/storefront/pull/41" },
      },
    ],
  },
];

const LONG_ENTRIES = ENTRIES.map((entry) => ({
  ...entry,
  title: UNBROKEN,
  end: UNBROKEN,
  lines: [{ label: LONG, text: UNBROKEN }],
}));

const entries = (rows: readonly Entry[]) => (surface: string) => (
  <EntryList
    label={`Entries on the ${surface}`}
    entries={rows}
    empty="Nothing stands behind it"
  />
);

const SIDE_LISTS_STATES: readonly BenchState[] = [
  { name: "Meters", draw: meters(METERS) },
  { name: "Meters, none", draw: meters([]) },
  { name: "Meters, long text", draw: meters(LONG_METERS) },
  {
    name: "Amounts, one of them not built",
    draw: (surface) => (
      <AmountList
        label={`Amounts on the ${surface}`}
        amounts={[
          { label: "Proposal sessions", value: "≥ $0.14", note: "lower bound" },
          { label: "Reading the log", value: "$0" },
          { label: "Benchmarks", value: undefined },
          { label: LONG, value: UNBROKEN, note: LONG },
        ]}
      />
    ),
  },
  {
    name: "Pairs",
    draw: () => (
      <PairList
        pairs={[
          { label: "Proposal", value: "p-1a2b3c4d-1", mono: true },
          { label: "Model", value: "made-up-model", note: "on claude-code" },
          { label: LONG, value: UNBROKEN, mono: true },
        ]}
      />
    ),
  },
  { name: "Entries", draw: entries(ENTRIES) },
  {
    name: "Entries, a name under the pointer",
    force: "hover",
    draw: entries(ENTRIES),
  },
  { name: "Entries, none", draw: entries([]) },
  { name: "Entries, long text", draw: entries(LONG_ENTRIES) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "page-head", title: "Page head", order: 350, states: PAGE_HEAD_STATES },
  { id: "case-list", title: "CaseList", order: 360, states: CASE_LIST_STATES },
  {
    id: "side-lists",
    title: "Lists beside",
    order: 370,
    states: SIDE_LISTS_STATES,
  },
];
