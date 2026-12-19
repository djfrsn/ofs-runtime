/**
 * Kit page: the cases a theme has got wrong before, side by side, so a theme author sees each one:
 * data in a title that a theme must not transform, a section heading that wraps, an attention card
 * and a callout under a large corner, a long status in a narrow cell.
 */
import { Callout } from "../../kit/alert.tsx";
import { Badge, CountBadge, StatusBadge } from "../../kit/badge.tsx";
import { Card, CardHeader, CardTitle } from "../../kit/card.tsx";
import { type Column, Table } from "../../kit/table.tsx";
import { SectionTitle, Verbatim } from "../../kit/text.tsx";
import { Group, Specimen } from "./kit-parts.tsx";

interface LongRow {
  readonly id: string;
}

const LONG_COLUMNS: readonly Column<LongRow>[] = [
  {
    key: "status",
    header: "Status",
    className: "w-36",
    cell: () => <StatusBadge status="running" stale wrap />,
  },
  {
    key: "id",
    header: "Task",
    cell: (row) => <span className="font-mono">{row.id}</span>,
  },
];

export function ThemeChecks() {
  return (
    <Group id="kit-checks" title="Cases a theme must get right">
      <Specimen name="Data in a title keeps its case: Verbatim, verbatim titles, mono badges">
        <SectionTitle id="kit-check-id" level={3}>
          <span>
            Task <Verbatim>t-2s5u97</Verbatim> and proposal{" "}
            <Verbatim>p-8760b27c-1</Verbatim>
          </span>
        </SectionTitle>
        <Badge tone="outline" mono>
          ofs answer g-1 yes
        </Badge>
      </Specimen>
      <div className="grid max-w-120 gap-md">
        <Card labelledBy="kit-check-card" tone="attention">
          <CardHeader>
            <CardTitle id="kit-check-card" verbatim>
              web-app/review
            </CardTitle>
          </CardHeader>
          <p className="m-0 mt-xs">
            An attention card: its heavy rule stays straight under any corner.
          </p>
        </Card>
        <Callout tone="attention">
          <p className="m-0">A callout in the attention tone.</p>
        </Callout>
      </div>
      <div className="max-w-100">
        <SectionTitle id="kit-check-wrap">
          A section heading long enough to wrap onto a second line in a narrow
          column
          <CountBadge count={12} what="open gates" />
        </SectionTitle>
      </div>
      <div className="max-w-100">
        <Table
          caption="A long status in a narrow cell wraps inside it"
          columns={LONG_COLUMNS}
          rows={[{ id: "t-9bkqq7" }]}
          rowKey={(row) => row.id}
          empty="No task."
        />
      </div>
    </Group>
  );
}
