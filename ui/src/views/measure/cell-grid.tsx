/**
 * Every trial of a run, as a table of configuration (rows) by task (columns). Each cell holds
 * that pair's trials with the outcome the task's code checks decided, the time and the cost. A
 * trial that did not run says "not run" with the reason, by a symbol and a word of its own, so a
 * provider that refused is never read as a failure; a cost the adapter did not report says so.
 *
 * The kit's Table cannot hold this: its headers are text only, it has no row headers, and its
 * caption is always shown. So the grid is its own table, framed like the kit's.
 */
import type {
  BenchCellView,
  BenchRunView,
  BenchTrialView,
} from "../../../../src/ui/web/api-types.ts";
import { VisuallyHidden } from "../../kit/text.tsx";
import { OutcomeMark, outcomeKind } from "./marks.tsx";
import { benchCost, msText } from "./measure-format.ts";

/** A trial under another in the same cell is set off by a rule. */
const TRIAL = "[&+&]:frame-t [&+&]:border-line [&+&]:pt-xs";

function TrialLabel(props: {
  readonly trial: number;
  readonly several: boolean;
}) {
  return props.several ? (
    <span className="text-sm text-muted">trial {props.trial}: </span>
  ) : null;
}

function Trial(props: {
  readonly trial: BenchTrialView;
  readonly several: boolean;
}) {
  const { trial } = props;
  const kind = outcomeKind(trial.ran, trial.outcome);
  if (kind === "not-run") {
    return (
      <div data-slot="bench-trial" data-outcome={kind} className={TRIAL}>
        <TrialLabel trial={trial.trial} several={props.several} />
        <OutcomeMark kind={kind} word="not run" />
        <p className="m-0 mt-3xs text-sm break-words text-muted">
          {trial.reason ??
            `the report says ${trial.outcome} and that nothing was measured`}
        </p>
      </div>
    );
  }
  return (
    <div data-slot="bench-trial" data-outcome={kind} className={TRIAL}>
      <TrialLabel trial={trial.trial} several={props.several} />
      <OutcomeMark kind={kind} word={trial.outcome} />
      {trial.reason === undefined ? null : (
        <p className="m-0 mt-3xs text-sm break-words text-ink-2">
          {trial.reason}
        </p>
      )}
      <p data-slot="bench-usage" className="m-0 mt-3xs text-sm text-muted">
        <VisuallyHidden>time </VisuallyHidden>
        {msText(trial.durationMs)}
        {" · "}
        <VisuallyHidden>cost </VisuallyHidden>
        {benchCost(trial.costUsd)}
      </p>
      {trial.judge === undefined ? null : (
        <p className="m-0 mt-3xs text-sm text-muted">judge: {trial.judge}</p>
      )}
    </div>
  );
}

function CellBody(props: { readonly cell: BenchCellView | undefined }) {
  const trials = props.cell?.trials ?? [];
  if (trials.length === 0) {
    return (
      <div data-slot="bench-trial" data-outcome="not-run">
        <OutcomeMark kind="not-run" word="not run" />
        <p className="m-0 mt-3xs text-sm text-muted">
          the report holds no trial of this configuration and task
        </p>
      </div>
    );
  }
  return (
    <div className="grid gap-xs">
      {trials.map((trial) => (
        <Trial key={trial.trial} trial={trial} several={trials.length > 1} />
      ))}
    </div>
  );
}

export function CellGrid(props: { readonly run: BenchRunView }) {
  const { run } = props;
  const byKey = new Map(
    run.cells.map((cell) => [`${cell.configuration}\n${cell.task}`, cell]),
  );
  const cellClass = "frame-t border-line p-cell align-top";
  return (
    <div
      data-slot="table-frame"
      className="overflow-x-auto rounded-table frame border-line bg-surface"
    >
      <table
        data-slot="bench-grid"
        data-bench="cells"
        className="w-full border-collapse text-left"
      >
        <caption className="sr-only">
          Every trial of benchmark run {run.runId}, by configuration and task
        </caption>
        <thead className="bg-table-head">
          <tr>
            <th
              scope="col"
              className="p-cell align-bottom text-sm font-semibold text-ink-2"
            >
              Configuration
            </th>
            {run.tasks.map((task) => (
              <th
                key={task.slug}
                scope="col"
                className="p-cell align-bottom text-sm font-semibold text-ink-2"
              >
                <span className="font-mono">{task.slug}</span>
                {task.title === "" ? null : (
                  <span className="block font-normal text-muted">
                    {task.title}
                  </span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {run.configurations.map((configuration) => (
            <tr key={configuration.name} data-slot="table-row">
              <th
                scope="row"
                className={`${cellClass} font-mono font-semibold`}
              >
                {configuration.name}
              </th>
              {run.tasks.map((task) => (
                <td
                  key={task.slug}
                  data-slot="bench-cell"
                  className={`${cellClass} min-w-40`}
                >
                  <CellBody
                    cell={byKey.get(`${configuration.name}\n${task.slug}`)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
