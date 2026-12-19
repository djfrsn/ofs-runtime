/**
 * One benchmark run: what it compared (its configurations, with the code pass rate and the
 * number of trials behind it, the cost and the mean duration), the chart of cost against pass
 * rate, every trial by configuration and task, the judge's work kept apart from the
 * configurations' cost, and the command that prints the run's report from disk.
 */
import type {
  BenchConfigurationView,
  BenchRunView,
} from "../../../../src/ui/server/api-types.ts";
import {
  benchCost,
  benchUsd,
  msText,
  pctText,
  plural,
  stamp,
} from "../../format.ts";
import { CommandBox } from "../../kit/command.tsx";
import { type Column, Table } from "../../kit/table.tsx";
import { Note, SectionTitle } from "../../kit/text.tsx";
import { CellGrid } from "./cell-grid.tsx";
import { CostChart } from "./cost-chart.tsx";
import { OutcomeMark } from "./marks.tsx";

/**
 * What the judge did: the verdicts it gave and what it cost, apart from the configurations' cost.
 * The two are counted apart, so a verdict whose adapter reported no cost is still a verdict and a
 * judge turn that gave no label still says what it spent.
 */
export function judgeText(run: BenchRunView): string {
  const { verdicts, costUsd, costReported } = run.judge;
  const model =
    run.judgeModel === undefined ? "" : ` on model ${run.judgeModel}`;
  const apart =
    " Kept apart from the configurations’ cost above, never counted in it.";
  const spent =
    costUsd === null
      ? "cost not reported"
      : `cost ${benchUsd(costUsd)} over ${plural(costReported, "judge turn")} that reported one`;
  if (verdicts === 0) {
    return costUsd === null
      ? `No judge verdict was recorded in this run${model}, and no judge turn reported a cost.`
      : `No judge verdict was recorded in this run${model}, but its judge turns ${spent}.${apart}`;
  }
  return `${plural(verdicts, "verdict")}${model}, ${spent}.${apart}`;
}

function PassRate(props: { readonly c: BenchConfigurationView }) {
  const { c } = props;
  if (c.notRunReason !== undefined) {
    return (
      <>
        <OutcomeMark kind="not-run" word="not run" />
        <span className="mt-3xs block text-left text-sm font-normal break-words text-muted">
          {c.notRunReason}
        </span>
      </>
    );
  }
  return <>{`${c.pass}/${c.pass + c.fail} (${pctText(c.codePassRate)})`}</>;
}

function Cost(props: { readonly c: BenchConfigurationView }) {
  const { c } = props;
  return (
    <>
      <span className={c.costUsd === null ? "text-muted italic" : undefined}>
        {benchCost(c.costUsd)}
      </span>
      {c.costUsd !== null && c.costReported < c.ran ? (
        <span className="text-sm text-muted">
          {` (${c.costReported} of ${c.ran} trials)`}
        </span>
      ) : null}
    </>
  );
}

const COLUMNS: readonly Column<BenchConfigurationView>[] = [
  {
    key: "name",
    header: "Configuration",
    cell: (c) => <span className="font-mono">{c.name}</span>,
  },
  {
    key: "overrides",
    header: "Overrides",
    cell: (c) => <span className="text-sm text-muted">{c.overrides}</span>,
  },
  {
    key: "rate",
    header: "Code pass rate",
    hint: "pass / (pass + fail): trials the task's code checks decided; a trial that did not run is left out",
    numeric: true,
    cell: (c) => <PassRate c={c} />,
  },
  {
    key: "cost",
    header: "Cost (USD)",
    hint: "summed over the trials whose adapter reported a cost",
    numeric: true,
    cell: (c) => <Cost c={c} />,
  },
  {
    key: "duration",
    header: "Mean duration",
    hint: "the agent run of each trial, averaged",
    numeric: true,
    cell: (c) => msText(c.meanDurationMs),
  },
];

function RunHead(props: { readonly run: BenchRunView }) {
  const { run } = props;
  const span =
    (run.startedAt === undefined ? "" : ` · ${stamp(run.startedAt)}`) +
    (run.endedAt === undefined ? "" : ` to ${stamp(run.endedAt)}`);
  return (
    <div data-slot="bench-head">
      <SectionTitle id="bench-run-title" level={3} verbatim>
        <span>
          {`${run.suite.name} · `}
          <span className="font-mono">{run.runId}</span>
        </span>
      </SectionTitle>
      <p className="m-0 mb-3xs max-w-180 text-sm break-words text-muted">
        {`Suite ${run.suite.slug} of ${run.factory.name}, target ${run.target}, ${plural(run.trialsPerTask, "trial")} per task${span}`}
      </p>
      <p className="m-0 max-w-180 text-sm text-muted">
        Every outcome comes from the task’s code checks (exit codes); what an
        agent claims counts for nothing. The judge verdict is an LLM’s and is
        always unvalidated.
      </p>
    </div>
  );
}

export function RunDetail(props: { readonly run: BenchRunView }) {
  const { run } = props;
  const command = `ofs bench report ${run.runId} --factory ${run.factory.name}`;
  return (
    <section
      aria-labelledby="bench-run-title"
      data-slot="bench-run"
      data-run={run.runId}
      className="mt-md"
    >
      <RunHead run={run} />
      <SectionTitle level={4} slot="sub-title">
        Configurations
      </SectionTitle>
      <div data-bench="configurations">
        <Table
          caption={`Configurations of benchmark run ${run.runId}`}
          columns={COLUMNS}
          rows={run.configurations}
          rowKey={(c) => c.name}
          empty="The report names no configuration."
        />
      </div>
      <SectionTitle level={4} slot="sub-title">
        Cost against pass rate
      </SectionTitle>
      <CostChart run={run} />
      <SectionTitle level={4} slot="sub-title">
        Every trial, by configuration and task
      </SectionTitle>
      <CellGrid run={run} />
      <SectionTitle level={4} slot="sub-title">
        The judge
      </SectionTitle>
      <p
        data-slot="judge"
        data-bench="judge"
        className="m-0 max-w-180 text-sm text-ink-2"
      >
        {judgeText(run)}
      </p>
      <SectionTitle level={4} slot="sub-title">
        The report on disk
      </SectionTitle>
      <div data-slot="report-command" className="max-w-180">
        <p className="m-0 text-sm text-muted">
          {`The run's files are under factories/${run.factory.id}/bench/runs/${run.runId}/ in $OFS_HOME. Print its report in a terminal:`}
        </p>
        <CommandBox command={command} />
        <Note icon="code">
          Add --json for the report as JSON, or --out &lt;file.md&gt; to write
          it to a file.
        </Note>
      </div>
    </section>
  );
}
