import { type BenchSection, type BenchState } from "../workbench/bench.tsx";
import type { ScaleMarks } from "./guarantee-scale.tsx";
import {
  GuaranteeFact,
  GuaranteeFoot,
  GuaranteeLater,
  GuaranteeProblem,
  type GuaranteeEnd,
  type GuaranteeRow,
  Guarantees,
  GuaranteeStack,
  GuaranteeTable,
} from "./guarantees.tsx";
import type { LineFact } from "./line-facts.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

const SLOW: ScaleMarks = {
  bound: "Limit",
  before: { value: 41, text: "41 ms" },
  limit: { value: 43, text: "43 ms" },
  now: { value: 53, text: "53 ms" },
};

const KEPT: GuaranteeRow = {
  id: "index-size",
  notes: ["The index fits in memory."],
  kind: "Budget",
  limit: { text: "≤ 1.5 MB" },
  before: "1.42 MB",
  now: { text: "1.44 MB" },
  end: "kept",
  result: "Kept",
  word: "Kept",
  line: "Budget · limit ≤ 1.5 MB · 1.42 MB → ",
};

const PASSED: GuaranteeRow = {
  id: "old-links",
  notes: ["Every address that was sent still opens."],
  kind: "Replay",
  limit: { text: "Must pass", under: "within 30 s" },
  before: "Passed",
  now: { text: "Passed", under: "in 3.24 s" },
  end: "kept",
  result: "Kept",
  word: "Kept",
  line: "Replay · must pass within 30 s · Passed → ",
};

const BROKEN: GuaranteeRow = {
  id: "search-p95",
  notes: ["A search answers at once."],
  kind: "Budget",
  limit: { text: "≤ 43 ms" },
  before: "41 ms",
  now: { text: "53 ms" },
  end: "broken",
  result: "Broke · 10 ms over",
  word: "Broke",
  line: "Budget · limit ≤ 43 ms · 41 ms → ",
  found: {
    title: "53 ms is 10 ms over the limit",
    text: "Bring it back to 43 ms or less.",
    marks: SLOW,
    next: (
      <>
        Sent back to <code>implement</code> with these numbers.
      </>
    ),
    acts: (
      <GuaranteeLater
        icon="bars"
        text="Compare measurements"
        about="of search-p95"
      />
    ),
  },
};

const UNKNOWN: GuaranteeRow = {
  ...BROKEN,
  now: { text: "—" },
  end: "unknown",
  result: "Not measured",
  word: "Not measured",
  found: {
    title: "No number came back",
    text: "The measure did not end within 600 seconds.",
    acts: (
      <GuaranteeLater icon="again" text="Measure again" about="search-p95" />
    ),
  },
};

const LONG_ROW: GuaranteeRow = {
  ...BROKEN,
  id: UNBROKEN,
  notes: [LONG, `None before: ${LONG}`],
  limit: { text: "≥ 2,000,000 search results" },
  before: undefined,
  now: { text: "1,234,567.25 search results" },
  result: "Broke · 765,432.75 under",
  found: {
    title: LONG,
    text: LONG,
    marks: {
      bound: "Limit",
      limit: { value: 2_000_000, text: "2,000,000" },
      now: { value: 1_234_567.25, text: "1,234,567.25" },
    },
    next: LONG,
  },
};

const MANY = [
  BROKEN,
  ...Array.from({ length: 24 }, (_, at) => ({
    ...(at % 2 === 0 ? KEPT : PASSED),
    id: `promise-${at + 1}`,
  })),
];

/** The run of the checks among the rows of what happened. */
function Checked(props: {
  readonly surface: string;
  readonly end: GuaranteeEnd;
  readonly pill: string;
  readonly counts?: readonly LineFact[];
  readonly rows: readonly GuaranteeRow[];
  readonly closed?: boolean;
  readonly stacked?: boolean;
}) {
  const open = props.closed !== true;
  return (
    <StageList label={`${props.pill}, on ${props.surface}`}>
      <Guarantees
        end={props.end}
        title="2 guarantees kept"
        pill={props.pill}
        facts={[
          ...(props.counts ?? []),
          { label: "Checked after", value: <code>implement</code> },
          { label: "When", value: "3m ago" },
        ]}
        from={
          <>
            From <code>check guarantees</code>
            <GuaranteeLater
              link
              text="Open in editor"
              about="the file with the guarantees"
            />
          </>
        }
        open={open}
        onOpenChange={() => undefined}
        stacked={props.stacked}
      >
        {props.stacked ? (
          <GuaranteeStack rows={props.rows} />
        ) : (
          <GuaranteeTable rows={props.rows} before />
        )}
        <GuaranteeFoot>
          Before is commit <code>1a2b3c4</code>.
        </GuaranteeFoot>
      </Guarantees>
    </StageList>
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "all kept",
    draw: (surface) => (
      <Checked
        surface={surface}
        end="kept"
        pill="2 kept"
        rows={[KEPT, PASSED]}
        closed
      />
    ),
  },
  {
    name: "all kept, open",
    draw: (surface) => (
      <Checked
        surface={`open ${surface}`}
        end="kept"
        pill="2 kept"
        counts={[{ label: "Kept", value: 2 }]}
        rows={[KEPT, PASSED]}
      />
    ),
  },
  {
    name: "one broke",
    draw: (surface) => (
      <Checked
        surface={surface}
        end="broken"
        pill="1 broke"
        counts={[
          { label: "Kept", value: 2 },
          { label: "Broke", value: 1 },
        ]}
        rows={[BROKEN, KEPT, PASSED]}
      />
    ),
  },
  {
    name: "one not measured",
    draw: (surface) => (
      <Checked
        surface={surface}
        end="unknown"
        pill="1 not measured"
        counts={[
          { label: "Kept", value: 1 },
          { label: "Not measured", value: 1 },
        ]}
        rows={[UNKNOWN, KEPT]}
      />
    ),
  },
  {
    name: "nothing was checked",
    draw: (surface) => (
      <StageList label={`Nothing was checked, on ${surface}`}>
        <Guarantees
          end="unknown"
          title="Guarantees"
          pill="Nothing was checked"
          facts={[{ label: "When", value: "9m ago" }]}
          from={
            <>
              From <code>check guarantees</code>
            </>
          }
          open
          onOpenChange={() => undefined}
        >
          <GuaranteeProblem
            title="Nothing was checked"
            lines={[
              "guarantees.yaml: guarantees/2: must have the key 'says'",
              "guarantees.yaml: two guarantees have the id index-size",
            ]}
            next="The task failed."
          />
        </Guarantees>
      </StageList>
    ),
  },
  {
    name: "stacked",
    draw: (surface) => (
      <Checked
        surface={`stacked ${surface}`}
        end="broken"
        pill="1 broke"
        counts={[
          { label: "Broke", value: 1 },
          { label: "Kept", value: 2 },
        ]}
        rows={[BROKEN, KEPT, PASSED]}
        stacked
      />
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <Checked
        surface={`long ${surface}`}
        end="broken"
        pill="1 broke"
        counts={[
          { label: "Kept", value: 1 },
          { label: "Broke", value: 1 },
        ]}
        rows={[LONG_ROW, KEPT]}
      />
    ),
  },
  {
    name: "long text, stacked",
    draw: (surface) => (
      <Checked
        surface={`long and stacked ${surface}`}
        end="broken"
        pill="1 broke"
        counts={[
          { label: "Broke", value: 1 },
          { label: "Kept", value: 1 },
        ]}
        rows={[LONG_ROW, KEPT]}
        stacked
      />
    ),
  },
  {
    name: "many",
    draw: (surface) => (
      <Checked
        surface={`many ${surface}`}
        end="broken"
        pill="1 broke"
        counts={[
          { label: "Kept", value: 24 },
          { label: "Broke", value: 1 },
        ]}
        rows={MANY}
      />
    ),
  },
  {
    name: "among the facts",
    draw: () => (
      <>
        <GuaranteeFact end="broken" text="1 broke" more="5 kept" />
        <br />
        <GuaranteeFact end="kept" text="6 kept" />
        <br />
        <GuaranteeFact end="unknown" text="Nothing was checked" />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "guarantees", title: "Guarantees", order: 398, states: STATES },
];
