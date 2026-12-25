/**
 * The kit parts made for the Scorers and the Benchmarks pages, each as those pages hold it and in
 * the states they do not reach: a number with nothing recorded, a card with no value, a table with
 * no row, a head with a long name.
 */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";

type Surface = Parameters<BenchState["draw"]>[0];
import { Button } from "./button.tsx";
import { Choices, FilterSign, OffFilter } from "./choices.tsx";
import { FileText } from "./file-text.tsx";
import { ScoreKpi } from "./score-kpi.tsx";
import { Row, Stack } from "./layout.tsx";
import { CardNote, CardWords, LinkCard } from "./link-card.tsx";
import { MarkPill } from "./mark-pill.tsx";
import { FootCard, Notice } from "./notice.tsx";
import { Group, Panel, PanelLines, Panels } from "./panel.tsx";
import { RowFact, RowFacts, Rows } from "./rows.tsx";
import {
  LeadRange,
  ResultCard,
  ResultFacts,
  ResultLead,
  ResultPick,
} from "./result-card.tsx";
import { RunCard } from "./run-card.tsx";
import { UNBROKEN } from "./samples.ts";
import { Sparkline } from "./sparkline.tsx";
import { StatusPill } from "./pill.tsx";
import { AgentBox, AgentMark } from "./agent-mark.tsx";
import { ThingHead, ThingSteps } from "./thing-head.tsx";
import { Trend } from "./trend.tsx";

const WEEKS = ["Sep 29", "Oct 6", "Oct 13", "Oct 20", "Oct 27", "Nov 3"];
const RISING = [62, 66, 71, 70, 78, 84];
const FALLING = [96, 94, 95, 91, 90, 88];

const nothing = () => undefined;

const head = (title: string) => () => (
  <ThingHead
    back={{ text: "Scorers", to: "#" }}
    title={title}
    mono
    beside={<StatusPill state="ok" word="Validated" />}
    about="Checks that a change does what its request asks, and nothing more."
    action={<Button look="secondary">Open in editor</Button>}
  />
);

const oneOfSeveral = () => (
  <ThingHead
    title="b-k3m9qa"
    mono
    beside={
      <ThingSteps
        before={{ label: "Run before this one: b-p7wd2c", to: "#" }}
        after={{ label: "No run after this one", to: undefined }}
      />
    }
  />
);

const numbers = () => (
  <Row>
    <ScoreKpi
      label="Pass rate"
      info="Of the last 12 weeks"
      value="84"
      unit="%"
    />
    <ScoreKpi label="Tasks scored" value="313" note="in 12 weeks" />
    <ScoreKpi label="Agreement" value={null} note="No agreement record yet" />
    <ScoreKpi label="All-time cost" value={null} notBuilt />
    <ScoreKpi label="Kappa" value="0.71" small />
  </Row>
);

const card = (name: string, value: string | null) => () => (
  <LinkCard
    to="#"
    name={name}
    value={value}
    valueName="pass rate"
    foot={
      <MarkPill
        state={value === null ? "warn" : "ok"}
        word={value === null ? "Unvalidated" : "Validated"}
        {...(value === null ? { detail: "12 of 20 labelled" } : {})}
      />
    }
  >
    <CardWords text="Checks that a change does what its request asks." />
    {value === null ? (
      <CardNote text="No verdict in the last 12 weeks" />
    ) : (
      <Sparkline values={RISING} series={1} dashed />
    )}
  </LinkCard>
);

function Chosen() {
  return (
    <Stack>
      <Row>
        <FilterSign />
        <OffFilter name="Repo" value="All" about="narrows to one repository" />
        <OffFilter value="Last 12 weeks" about="chooses the weeks counted" />
      </Row>
      <Choices
        label="Which rows are shown"
        look="chips"
        value="all"
        onChange={nothing}
        items={[
          { value: "all", label: "All", count: 10 },
          { value: "fail", label: "Fail", count: 3 },
          { value: "flagged", label: "Flagged", notBuilt: true },
        ]}
      />
      <Choices
        label="What is drawn"
        look="segments"
        value="rate"
        onChange={nothing}
        items={[
          { value: "rate", label: "Pass rate" },
          { value: "cost", label: "Daily cost", notBuilt: true },
        ]}
      />
    </Stack>
  );
}

const trend = (several: boolean) => () => (
  <Trend
    title="Pass rate by scorer"
    named="Week of"
    times={WEEKS}
    several={several}
    series={
      several
        ? [
            { label: "tests-run", values: FALLING },
            { label: "pr-quality", values: RISING, dashed: true },
          ]
        : [{ label: "pr-quality", values: RISING }]
    }
  />
);

const COLUMNS = [
  { id: "name", label: "Configuration" },
  { id: "rate", label: "Correctness", share: 22, end: true, sorted: true },
  { id: "cost", label: "Avg cost", share: 18, end: true },
];

const rows = (name: string) => () => (
  <Rows
    label="Configurations"
    columns={COLUMNS}
    firstOpen={["first"]}
    rows={[
      {
        id: "first",
        cells: {
          name: { text: name, mono: true, strong: true, series: 1 },
          rate: { text: "0.92" },
          cost: { text: "$0.31" },
        },
        more: (
          <RowFacts>
            <RowFact label="Trials" value="12 / 12" />
            <RowFact label="Overrides" value={undefined} why="None" mono />
          </RowFacts>
        ),
      },
      {
        id: "second",
        cells: {
          name: {
            text: "balanced",
            mono: true,
            strong: true,
            series: 2,
            under: { label: "Worker:", text: "implementer", mono: true },
          },
          rate: { text: undefined, why: "No check decided a trial" },
          cost: { text: "$0.20" },
        },
      },
    ]}
  />
);

const run = (name: string | undefined) => () => (
  <RunCard
    lead="Overall recommendation"
    name={name}
    series={1}
    why="No configuration is recommended yet"
    facts={[
      { label: "Target evaluated", value: "worker implementer", mono: true },
      { label: "Started by", value: undefined, why: "Not built yet" },
      { label: "Started", value: "Jan 11, 02:01" },
      { label: "Completed", value: "Jan 11, 02:42 · 41m" },
      { label: "Total cost", value: "≥ $7.56" },
      { label: "Trials per task", value: "3" },
    ]}
    overall={{
      label: "Overall",
      value: name === undefined ? undefined : "0.92",
      note:
        name === undefined ? "No overall score is worked out yet" : "of 1.00",
    }}
  />
);

/** Of two things: the first is named, or with `close` neither is. */
const comparison = (name: string, close: boolean) => (surface: Surface) => (
  <ResultCard
    sideTitle={`Beside ${close ? "neither" : name} on ${surface}`}
    side={
      <>
        <ResultPick
          label="Most efficient"
          before={<AgentMark adapter="codex" />}
          name={name}
          value="0.89 · $5.20"
          text="Every other configuration was shown to be worse."
          lines={["fast: 19 points lower, for 46% of the cost"]}
        />
        <ResultPick
          label="Lowest cost option"
          text="No configuration got at least half of its trials right."
        />
      </>
    }
  >
    {close ? (
      <>
        <ResultLead
          label="Highest quality"
          name="No clear winner"
          text={`${name} could still be up to 18 points better, or fast up to 10 points.`}
        />
        <LeadRange left="fast" right={name} low={-0.1} high={0.18} />
      </>
    ) : (
      <ResultLead
        label="Highest quality"
        before={<AgentBox adapter="codex" />}
        name={name}
        mono
        value={{ text: "0.89", label: "Overall" }}
        text="52 of 60 trials passed, likely between 73% and 97%."
      />
    )}
    <ResultFacts
      facts={[
        {
          label: "Counted trials",
          value: "58 of 60",
          under: "2 never started",
        },
        { label: "Started by", value: undefined },
      ]}
    />
  </ResultCard>
);

const panels = (surface: Surface) => (
  <Group title={`By scorer on ${surface}`} note="Mean of 3 trials">
    <Panels split="lead">
      <Panel
        title={`Summary on ${surface}`}
        look="snug"
        under="What the run found"
      >
        <Notice text="A benchmark is run from a terminal." />
      </Panel>
      <Panel title={`Recommendations on ${surface}`} look="snug">
        <PanelLines
          lines={[
            {
              label: "Most efficient",
              name: "balanced",
              value: "0.75 · $0.20",
            },
            { label: "Lowest cost option", name: undefined, value: undefined },
          ]}
        />
      </Panel>
    </Panels>
  </Group>
);

const file = (name: string, text: string) => (surface: Surface) => (
  <FileText
    name={`${surface}/${name}`}
    text={text}
    action={
      <Button look="secondary" size="small">
        Open in editor
      </Button>
    }
  />
);

const MEASURE_PARTS_STATES: readonly BenchState[] = [
  { name: "The head of a thing", draw: head("pr-quality") },
  { name: "The head of a thing, long name", draw: head(UNBROKEN) },
  { name: "The head of one of several", draw: oneOfSeveral },
  { name: "Numbers", draw: numbers },
  { name: "A card that is a link", draw: card("pr-quality", "78%") },
  {
    name: "A card that is a link, focus",
    force: "focus",
    draw: card("pr-quality", "78%"),
  },
  { name: "A card with no value, long name", draw: card(UNBROKEN, null) },
  { name: "Filters and choices", draw: () => <Chosen /> },
  { name: "A trend of one", draw: trend(false) },
  { name: "A trend of several", draw: trend(true) },
  { name: "Rows that open", draw: rows("high-quality") },
  { name: "Rows, long name", draw: rows(UNBROKEN) },
  { name: "The card of a run", draw: run("high-quality") },
  { name: "The card of a run, nothing recommended", draw: run(undefined) },
  { name: "Panels, a notice and lines", draw: panels },
  { name: "The card of a comparison", draw: comparison("careful", false) },
  {
    name: "The card of a comparison, too close to call",
    draw: comparison("careful", true),
  },
  {
    name: "The card of a comparison, long names",
    draw: comparison(UNBROKEN, false),
  },
  {
    name: "A notice that warns",
    draw: () => (
      <Notice warn="Check this task" text="It failed in every configuration." />
    ),
  },
  {
    name: "A foot card",
    draw: () => (
      <FootCard
        icon="file"
        text="A scorer is a file of the factory."
        action={
          <Button look="secondary" size="small">
            New scorer
          </Button>
        }
      />
    ),
  },
  {
    name: "The text of a file",
    draw: file(
      "scorers/pr-quality/scorer.md",
      "# Rubric\n\n- **solid**: the change does what the request asks",
    ),
  },
  {
    name: "The text of a file, long",
    draw: file(`scorers/${UNBROKEN}/scorer.md`, UNBROKEN),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "measure-parts",
    title: "Parts of Scorers and Benchmarks",
    // After the chart, where it stood in the list.
    order: 394,
    states: MEASURE_PARTS_STATES,
  },
];
