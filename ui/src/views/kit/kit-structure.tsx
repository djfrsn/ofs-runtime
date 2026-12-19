/** Kit page: cards, panels, tables and stat tiles. */
import { costText } from "../../format.ts";
import { StatusBadge } from "../../kit/badge.tsx";
import {
  Card,
  CardFooter,
  CardHeader,
  CardTitle,
  Panel,
} from "../../kit/card.tsx";
import { KeyValueList } from "../../kit/key-value.tsx";
import { StatGrid, StatTile } from "../../kit/stat-tile.tsx";
import { Table } from "../../kit/table.tsx";
import { Note, SectionTitle } from "../../kit/text.tsx";
import { CostFigure } from "../overview/factory-card.tsx";
import { Group } from "./kit-parts.tsx";
import { SortedTable } from "./kit-table.tsx";
import { SAMPLE_COSTS, SAMPLE_ROWS, type SampleRow } from "./samples.ts";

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

export function Structure() {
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
        <SectionTitle id="kit-panel-part" level={3}>
          Section title, level 3
        </SectionTitle>
        <SectionTitle level={4}>Section title, level 4</SectionTitle>
        <p className="m-0 text-sm">A part inside a part.</p>
        <SectionTitle level={4} eyebrow>
          Eyebrow: a part's label
        </SectionTitle>
        <p className="m-0 text-sm">Transitions, checks, permissions.</p>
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
      <SortedTable />
      <StatGrid label="Stat tiles">
        <StatTile value="14" label="completed" href="#/kit" />
        <StatTile value="1" label="at a gate" attention />
        <StatTile value="0" label="cancelled" zero />
      </StatGrid>
      <StatGrid label="Stat tiles whose columns follow the space" columns="fit">
        <StatTile
          labelFirst
          label="Rework rate"
          value="12%"
          href="#/kit"
          link="value"
          linkLabel="Rework rate: 12%. Show the tasks behind it."
          note="0.4 rework per task"
          sample="of 7 tasks that finished"
          definition="A task is reworked when a stage runs again after a check failed."
        />
        <StatTile
          labelFirst
          label="Cost per task"
          value="not reported"
          missing
          why="No agent turn in this range reported a cost."
          sample="of 0 tasks with a reported cost"
          definition="The reported cost of the finished tasks, over their number."
        />
        <StatTile
          labelFirst
          label="Failed"
          value="0"
          zero
          sample="of 7 tasks that finished"
        />
      </StatGrid>
    </Group>
  );
}
