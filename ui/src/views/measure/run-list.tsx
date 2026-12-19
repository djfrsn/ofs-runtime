/**
 * The benchmark runs of every factory, newest first: each a link to `#/measure?run=<run-id>`,
 * with its suite, its factory, when it started and how much it holds. The run on show is marked
 * (`aria-current`, a heavier rule and a word), and a run whose report cannot be read stays in the
 * list with the reason. Tab reaches each link and Enter opens it: they are plain links.
 */
import type { BenchRunRowView } from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { Badge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import { stamp } from "./measure-format.ts";

function RunRow(props: {
  readonly run: BenchRunRowView;
  readonly shown: boolean;
}) {
  const { run, shown } = props;
  return (
    <li
      data-slot="run-row"
      data-shown={shown ? "true" : undefined}
      className={cx(
        "rule-l frame-t border-line px-md py-xs first:border-t-0",
        shown ? "border-l-ink bg-surface-alt" : "border-l-transparent",
      )}
    >
      <div className="flex flex-wrap items-baseline gap-x-xs gap-y-3xs">
        <a
          href={`#/measure?run=${encodeURIComponent(run.runId)}`}
          aria-current={shown ? "true" : undefined}
          data-slot="run-link"
          className={cx("font-mono", shown && "font-semibold")}
        >
          {run.runId}
        </a>
        <span className="text-sm text-muted">
          {run.suite} · {run.factory.name}
        </span>
        <span className="text-sm text-muted">
          {run.startedAt === undefined
            ? "· when it ran is not recorded"
            : `· ${stamp(run.startedAt)}`}
        </span>
        {run.problem === undefined ? (
          <span className="text-sm text-muted">
            {`· ${plural(run.configurations, "configuration")}, ${plural(run.tasks, "task")}, ${plural(run.trials, "trial")}`}
          </span>
        ) : (
          <Badge tone="outline">report unreadable</Badge>
        )}
        {shown ? (
          <span data-slot="run-shown" className="ml-auto text-sm text-ink-2">
            shown below
          </span>
        ) : null}
      </div>
      {run.problem === undefined ? null : (
        <p className="m-0 mt-3xs text-sm break-words text-muted">
          {run.problem}
        </p>
      )}
    </li>
  );
}

export function RunList(props: {
  readonly runs: readonly BenchRunRowView[];
  readonly shownId: string | null;
}) {
  return (
    <ul
      aria-label="Benchmark runs, newest first"
      data-slot="run-list"
      className="m-0 mb-md list-none overflow-hidden rounded-table frame border-line bg-surface p-0"
    >
      {props.runs.map((run) => (
        <RunRow
          key={`${run.factory.id}/${run.runId}`}
          run={run}
          shown={run.runId === props.shownId}
        />
      ))}
    </ul>
  );
}
