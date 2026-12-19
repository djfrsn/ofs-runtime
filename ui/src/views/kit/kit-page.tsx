/**
 * The kit (`#/kit`): every component of the kit in each of its states, on one page, so a theme
 * author sees the whole surface at once. Switch the theme in the header to compare.
 */
import { type ReactNode, useState } from "react";
import { TASK_STATUSES } from "../../format.ts";
import { Callout, ErrorBox } from "../../kit/alert.tsx";
import { Badge, CountBadge, StatusBadge } from "../../kit/badge.tsx";
import { Button } from "../../kit/button.tsx";
import {
  Card,
  CardFooter,
  CardHeader,
  CardTitle,
  Panel,
} from "../../kit/card.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { KeyValueList } from "../../kit/key-value.tsx";
import { SegmentedControl } from "../../kit/segmented.tsx";
import { StatGrid, StatTile } from "../../kit/stat-tile.tsx";
import { Table } from "../../kit/table.tsx";
import {
  Disclosure,
  Note,
  SectionTitle,
  TextBlock,
  ViewTitle,
} from "../../kit/text.tsx";
import { costText } from "../../format.ts";
import { GateCard } from "../shared/gate-card.tsx";
import { RetryCommand } from "../shared/retry-command.tsx";
import { CostFigure, FactoryCard } from "../overview/factory-card.tsx";
import {
  SAMPLE_COSTS,
  SAMPLE_FACTORIES,
  SAMPLE_FREE_GATE,
  SAMPLE_GATE,
  SAMPLE_NOW,
  SAMPLE_ROWS,
  type SampleRow,
} from "./samples.ts";

function Specimen(props: {
  readonly name: string;
  readonly children: ReactNode;
}) {
  return (
    <div data-slot="specimen" className="flex flex-col gap-xs">
      <p className="m-0 font-mono text-xs text-faint">{props.name}</p>
      <div className="flex flex-wrap items-center gap-sm">{props.children}</div>
    </div>
  );
}

function Group(props: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={props.id} className="grid gap-md">
      <SectionTitle id={props.id}>{props.title}</SectionTitle>
      {props.children}
    </section>
  );
}

const SWATCHES = [
  ["page", "bg-page"],
  ["surface", "bg-surface"],
  ["surface-alt", "bg-surface-alt"],
  ["line", "bg-line"],
  ["line-strong", "bg-line-strong"],
  ["ink", "bg-ink"],
  ["ink-2", "bg-ink-2"],
  ["muted", "bg-muted"],
  ["faint", "bg-faint"],
  ["accent", "bg-accent"],
  ["accent-ink", "bg-accent-ink"],
  ["accent-tint", "bg-accent-tint"],
  ["accent-line", "bg-accent-line"],
] as const;

const SIZES = [
  ["xs", "text-xs"],
  ["sm", "text-sm"],
  ["base", "text-base"],
  ["md", "text-md"],
  ["lg", "text-lg"],
  ["xl", "text-xl"],
] as const;

function Tokens() {
  return (
    <Group id="kit-tokens" title="Tokens">
      <Specimen name="colour">
        {SWATCHES.map(([name, className]) => (
          <span
            key={name}
            className="flex flex-col items-center gap-3xs text-xs"
          >
            <span
              aria-hidden="true"
              className={`size-10 rounded-sm border-hair border-line ${className}`}
            />
            {name}
          </span>
        ))}
      </Specimen>
      <Specimen name="type scale">
        {SIZES.map(([name, className]) => (
          <span key={name} className={className}>
            {name} Aa
          </span>
        ))}
        <code className="text-sm">code: ofs answer g-1 yes</code>
      </Specimen>
    </Group>
  );
}

function Badges() {
  return (
    <Group id="kit-badges" title="Badges">
      <Specimen name="Badge">
        <Badge>neutral</Badge>
        <Badge tone="accent" icon="person">
          person
        </Badge>
        <Badge tone="outline" mono>
          yes
        </Badge>
        <Badge tone="neutral" icon="code">
          not a person
        </Badge>
        <CountBadge count={3} what="open gates" />
        <CountBadge count={0} what="failed tasks" />
      </Specimen>
      <Specimen name="StatusBadge">
        {TASK_STATUSES.map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
        <StatusBadge status="running" stale />
      </Specimen>
      <Specimen name="StatusBadge with meaning">
        <StatusBadge status="failed" meaning />
      </Specimen>
    </Group>
  );
}

function Controls() {
  const [range, setRange] = useState<"today" | "7d" | "30d" | "all">("7d");
  const [presses, setPresses] = useState(0);
  return (
    <Group id="kit-controls" title="Controls">
      <Specimen name="Button">
        <Button onPress={() => setPresses((n) => n + 1)}>
          Pressed {presses} times
        </Button>
        <Button variant="quiet" icon="chevron" onPress={() => setPresses(0)}>
          Reset
        </Button>
        <Button disabled onPress={() => setPresses(0)}>
          Disabled
        </Button>
        <Button pressed onPress={() => setPresses(0)}>
          Toggled on
        </Button>
      </Specimen>
      <Specimen name="SegmentedControl">
        <SegmentedControl
          label="Range"
          value={range}
          onChange={setRange}
          segments={[
            { value: "today", label: "Today" },
            { value: "7d", label: "7 days" },
            { value: "30d", label: "30 days" },
            { value: "all", label: "All" },
          ]}
        />
      </Specimen>
      <Specimen name="CommandBox">
        <div className="w-full max-w-180">
          <CommandBox command="ofs answer g-sample yes" />
          <CommandBox command={`ofs run --factory web-app "<request>"`} />
        </div>
      </Specimen>
    </Group>
  );
}

const COLUMNS = [
  {
    key: "id",
    header: "Task",
    cell: (row: SampleRow) => <a href={`#/task/${row.id}`}>{row.id}</a>,
  },
  { key: "title", header: "Request", cell: (row: SampleRow) => row.title },
  {
    key: "cost",
    header: "Cost",
    hint: "The sum of the agent turns' reported cost",
    numeric: true,
    cell: (row: SampleRow) => costText(row.cost).main,
  },
];

function Structure() {
  return (
    <Group id="kit-structure" title="Structure">
      <div className="grid gap-md lg:grid-cols-2">
        <Card labelledBy="kit-card-plain">
          <CardHeader>
            <CardTitle id="kit-card-plain">Card</CardTitle>
            <span className="text-sm text-muted">plain</span>
          </CardHeader>
          <p className="m-0 mt-xs">A framed thing: a factory, a task.</p>
          <CardFooter>
            <CostFigure label="today" cost={SAMPLE_COSTS.partly} />
            <CostFigure label="7 days" cost={SAMPLE_COSTS.unreported} />
          </CardFooter>
        </Card>
        <Card labelledBy="kit-card-attention" tone="attention">
          <CardHeader>
            <CardTitle id="kit-card-attention">Card</CardTitle>
            <span className="text-sm text-muted">
              attention: needs a person
            </span>
          </CardHeader>
          <Note icon="person">
            Only a person answers, in their own terminal.
          </Note>
        </Card>
      </div>
      <Panel labelledBy="kit-panel">
        <SectionTitle id="kit-panel">Panel</SectionTitle>
        <KeyValueList
          items={[
            { term: "Status", value: <StatusBadge status="waiting_gate" /> },
            {
              term: "Duration",
              value: "3h 05m",
              hint: "Wall time, waiting included",
            },
            { term: "Branch", value: <code>ofs/t-a1</code> },
          ]}
        />
      </Panel>
      <Table
        caption="Table: three tasks"
        columns={COLUMNS}
        rows={SAMPLE_ROWS}
        rowKey={(row) => row.id}
        empty="No task."
      />
      <Table
        caption="Table with no rows"
        columns={COLUMNS}
        rows={[]}
        rowKey={(row) => row.id}
        empty="No task matches the filter."
      />
      <StatGrid label="Stat tiles">
        <StatTile value="14" label="completed" href="#/kit" />
        <StatTile value="1" label="at a gate" attention />
        <StatTile value="0" label="cancelled" zero />
      </StatGrid>
    </Group>
  );
}

function Messages() {
  return (
    <Group id="kit-messages" title="Messages">
      <EmptyState
        title="Empty state"
        text="What is missing, and the command that fixes it."
        commands={["ofs register <path-to-factory>"]}
      />
      <ErrorBox title="Error box" message="404 Not Found: no task t-zz" />
      <Callout>
        <p className="m-0">
          <strong>Callout:</strong> 2 queued tasks will not move until a runtime
          process runs them.
        </p>
      </Callout>
      <Callout tone="attention">
        <p className="m-0">Callout, attention tone.</p>
      </Callout>
      <Disclosure summary="Disclosure: what the stage presented">
        <TextBlock>
          {"Text kept as written.\n<script>alert(1)</script> stays text."}
        </TextBlock>
      </Disclosure>
    </Group>
  );
}

function Compositions() {
  return (
    <Group id="kit-compositions" title="Compositions from the views">
      <GateCard gate={SAMPLE_GATE} now={SAMPLE_NOW} />
      <GateCard gate={SAMPLE_FREE_GATE} now={SAMPLE_NOW} />
      <RetryCommand taskId="t-c3" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-md">
        {SAMPLE_FACTORIES.map((factory) => (
          <FactoryCard key={factory.id} factory={factory} />
        ))}
      </div>
    </Group>
  );
}

export function KitPage() {
  return (
    <>
      <ViewTitle>Kit</ViewTitle>
      <p className="m-0 mt-xs max-w-180 text-muted">
        Every component of the kit in each of its states. Switch the theme in
        the header to see the same surface in another look; each part carries a
        data-slot name a theme can target.
      </p>
      <Tokens />
      <Badges />
      <Controls />
      <Structure />
      <Messages />
      <Compositions />
    </>
  );
}
