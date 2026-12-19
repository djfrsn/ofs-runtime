/**
 * One registered factory: its repositories, its tasks by status (each number a link to the task
 * list filtered to them), its open gates, and its cost today and over 7 days. A cost no turn
 * reported says "not reported", never "$0.00".
 */
import type {
  CostView,
  FactoryCardView,
  TaskStatus,
} from "../../../../src/ui/server/api-types.ts";
import { costText, plural, statusLabel, TASK_STATUSES } from "../../format.ts";
import { Card, CardFooter, CardHeader, CardTitle } from "../../kit/card.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { cx } from "../../kit/cx.ts";
import { Icon, StatusIcon } from "../../kit/icons.tsx";
import { StatGrid, StatTile } from "../../kit/stat-tile.tsx";
import { VisuallyHidden } from "../../kit/text.tsx";

/** The order the counts are shown in: what moves first, what is over last. */
const COUNT_ORDER: readonly TaskStatus[] = [
  "running",
  "queued",
  "waiting_gate",
  "failed",
  "completed",
  "cancelled",
];

export function CostFigure(props: {
  readonly label: string;
  readonly cost: CostView;
}) {
  const text = costText(props.cost);
  return (
    <span
      data-slot="cost"
      className="inline-flex flex-wrap items-baseline gap-2xs"
    >
      <span className="text-muted">{props.label}</span>
      <span
        data-slot="cost-value"
        data-missing={text.missing ? "true" : undefined}
        title={text.note ?? undefined}
        className={cx(
          "tabular-nums",
          text.missing ? "text-muted italic" : "font-semibold",
        )}
      >
        {text.main}
      </span>
      {text.note !== null && !text.missing ? (
        <span data-slot="cost-note" className="text-sm text-muted">
          {text.note}
        </span>
      ) : null}
    </span>
  );
}

function Counts(props: { readonly factory: FactoryCardView }) {
  const { factory } = props;
  const base = `#/tasks?factory=${encodeURIComponent(factory.id)}`;
  return (
    <StatGrid label={`Tasks of ${factory.name} by status`}>
      {COUNT_ORDER.map((status) => {
        const count = factory.counts[status];
        return (
          <StatTile
            key={status}
            value={String(count)}
            href={`${base}&status=${status}`}
            zero={count === 0}
            attention={status === "waiting_gate"}
            label={
              <>
                <StatusIcon status={status} size={12} />
                {statusLabel(status)}
                <VisuallyHidden> in {factory.name}</VisuallyHidden>
              </>
            }
          />
        );
      })}
    </StatGrid>
  );
}

export function FactoryCard(props: { readonly factory: FactoryCardView }) {
  const { factory } = props;
  const titleId = `fc-${factory.id}`;
  const total = TASK_STATUSES.reduce((sum, s) => sum + factory.counts[s], 0);
  return (
    <Card labelledBy={titleId}>
      <CardHeader>
        <span className="flex items-baseline gap-sm">
          <CardTitle id={titleId} verbatim>
            <a
              href={`#/tasks?factory=${encodeURIComponent(factory.id)}`}
              className="no-underline hover:underline"
            >
              {factory.name}
            </a>
          </CardTitle>
          <span className="font-mono text-sm text-muted">
            {plural(total, "task")}
          </span>
        </span>
        <a
          href={`#/factory/${encodeURIComponent(factory.id)}`}
          className="inline-flex items-center gap-3xs text-sm"
        >
          <Icon name="map" size={12} />
          Map
          <VisuallyHidden> of {factory.name}</VisuallyHidden>
        </a>
      </CardHeader>
      <p
        data-slot="factory-repositories"
        className="m-0 mt-3xs mb-sm font-mono text-sm break-all text-muted"
      >
        {factory.repositories.length > 0
          ? factory.repositories.join("  ")
          : "no repositories"}
      </p>
      {factory.fresh === true ? (
        <div data-slot="factory-fresh">
          <p className="m-0 text-muted">
            No task yet. Start one in a terminal:
          </p>
          <CommandBox
            command={`ofs run --factory ${factory.name} "<request>"`}
          />
        </div>
      ) : (
        <Counts factory={factory} />
      )}
      <CardFooter>
        <span
          className={
            factory.openGates > 0
              ? "font-semibold text-accent-ink"
              : "text-muted"
          }
        >
          {plural(factory.openGates, "open gate")}
        </span>
        <CostFigure label="today" cost={factory.cost.today} />
        <CostFigure label="7 days" cost={factory.cost.week} />
      </CardFooter>
    </Card>
  );
}
