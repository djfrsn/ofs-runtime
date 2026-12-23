import { useState } from "react";
import type { BenchState } from "../workbench/bench.tsx";
import { Chip, StatusPill } from "./pill.tsx";
import {
  FactCode,
  FactRows,
  Notice,
  OverCard,
  PathList,
  QuietMark,
  RecordHead,
  RequestBubble,
  SideCard,
  SideTabs,
} from "./record.tsx";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";
import { Text } from "./text.tsx";

const facts = (
  <FactRows
    rows={[
      {
        label: "Status",
        value: <StatusPill state="warn" word="Waiting" bare />,
      },
      { label: "Stage", value: <FactCode text="build › implement" /> },
      { label: "Started", value: "18m ago" },
    ]}
  />
);

/** The tabs of a side card, with the one that is chosen kept as a page keeps it. */
function Tabs({ name }: { readonly name: string }) {
  const [shown, setShown] = useState("facts");
  return (
    <SideCard>
      <SideTabs
        label={name}
        shown={shown}
        onShow={setShown}
        tabs={[
          { id: "later", label: "Not built" },
          { id: "facts", label: "Facts", content: facts },
        ]}
      />
    </SideCard>
  );
}

export const RECORD_STATES: readonly BenchState[] = [
  {
    name: "head",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title="search-index"
        rename="Rename"
        marks={
          <>
            <StatusPill state="warn" word="Waiting on you" bare />
            <Chip text="Manual" />
          </>
        }
        facts="Started by sam in a terminal · 18m ago"
      />
    ),
  },
  {
    name: "head, long text",
    draw: () => (
      <RecordHead
        back={{ text: "Tasks", to: TASKS }}
        title={UNBROKEN}
        marks={<Chip text="Manual" />}
        facts={LONG}
      />
    ),
  },
  {
    name: "request",
    draw: () => <RequestBubble label="The request" text={LONG} />,
  },
  {
    name: "facts in tabs",
    draw: (surface) => <Tabs name={`About this, on ${surface}`} />,
  },
  {
    name: "path",
    draw: (surface) => (
      <SideCard title={`Path, on ${surface}`}>
        <PathList
          steps={[
            { id: "a", name: "Start", depth: 0, state: "done" },
            { id: "b", name: "build", depth: 0, state: "done" },
            { id: "c", name: "implement", depth: 1, state: "run" },
            { id: "d", name: "review", depth: 1, state: "wait" },
            { id: "e", name: "check", depth: 1, state: "fail" },
            { id: "f", name: "hold", depth: 1, state: "held" },
            { id: "g", name: UNBROKEN, depth: 0, state: "ahead" },
          ]}
        />
      </SideCard>
    ),
  },
  {
    name: "notice: failed",
    draw: (surface) => (
      <Notice
        tone="fail"
        label={`Failed, on ${surface}`}
        title={
          <>
            Failed at <code>unit-tests</code>
          </>
        }
      >
        {LONG}
      </Notice>
    ),
  },
  {
    name: "notice: quiet",
    draw: (surface) => (
      <Notice tone="quiet" label={`Cancelled, on ${surface}`} title="Cancelled">
        The work was stopped.
      </Notice>
    ),
  },
  {
    name: "card over the columns",
    draw: (surface) => (
      <OverCard
        title={`Mark resolved, on ${surface}`}
        beside={<QuietMark icon="eye" text="Read only" />}
      >
        <Text look="note" text={LONG} />
      </OverCard>
    ),
  },
];
