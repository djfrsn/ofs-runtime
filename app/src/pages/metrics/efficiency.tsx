/**
 * The Efficiency tab of Metrics, laid out as the design's board of it: what a merged pull request
 * and a completed task cost, over the tasks that finished in the range. A merge is known where a
 * factory's landing stage recorded it; where none did, the numbers say so and none is made up.
 */
import { modelName } from "../../kit/model-name.ts";
import { aboutCost, boundedText, isLowerBound } from "../../data/cost.ts";
import { shownPull } from "../../data/pulls.ts";
import { Grid, Item } from "../../kit/layout.tsx";
import { MetricNote } from "../../kit/metric.tsx";
import { type AmountRow, AmountRows } from "../../kit/metric-money.tsx";
import {
  type FigureCell,
  type FigureColumn,
  FigureTable,
} from "../../kit/metric-table.tsx";
import { hoursText, numberText } from "../../kit/format.ts";
import { workerName } from "../../kit/stage-words.ts";
import { WeekPlot } from "../../kit/week-plot.tsx";
import { titledOf } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import {
  eachText,
  type Headline,
  HeadlineCard,
  SpendCard,
  stateOf,
  type SpendShown,
  tasksPlace,
  tasksWords,
  weeksOf,
  workedText,
} from "./spend-parts.tsx";
import type { ExpensiveData, SpendData } from "./spend-reads.ts";
import {
  agentTimeText,
  amountText,
  caveatOf,
  footnote,
  tickText,
  timeCaveatOf,
  usageText,
} from "./spend-words.ts";

/** How many of the numbers are the board's; the ones after them have a row of their own. */
const ON_THE_BOARD = 3;

const PER_THOUSAND =
  "How many merged PRs $1,000 pays for at the current cost per PR.";

const NO_MERGE = "No merge is recorded in this range.";

function headlines(data: SpendData): Headline[] {
  const { merged, completed, previous, agentTime } = data;
  const none = merged.tasks.length === 0;
  const done = completed.tasks.length;
  return [
    {
      id: "mergedCost",
      label: "Cost per merged PR",
      about: aboutCost(
        "Average agent cost of each PR merged in this range.",
        merged.each,
        merged.cost,
      ),
      value: eachText(merged.each, merged.cost),
      compared: [merged.each, previous?.merged.each ?? null],
      note: none ? "No merge recorded" : undefined,
      caveat: caveatOf(merged.cost),
      holds: ["shift", "caveat"],
    },
    {
      id: "mergedPerThousand",
      label: "PRs merged per $1K",
      about:
        merged.perThousand !== null && isLowerBound(merged.cost)
          ? `${PER_THOUSAND} Some turns reported no cost, so the real number may be lower.`
          : PER_THOUSAND,
      value: boundedText(
        merged.perThousand === null
          ? null
          : numberText(Math.round(merged.perThousand)),
        merged.cost,
        "≤",
      ),
      note: none
        ? "Per $1,000 of reported cost"
        : `${tasksWords(merged.tasks.length, "merged PR")} in the range`,
    },
    {
      id: "agentHours",
      label: "Agent hours / merged PR",
      about: "Average agent working time behind each merged PR.",
      value: merged.agentMsEach === null ? null : hoursText(merged.agentMsEach),
      note: "Agent turn time behind each merge",
    },
    {
      id: "agentTime",
      label: "Agent hours",
      // What a turn without a time does to it is on its chip: a third sentence is too many.
      about:
        "Total agent working time in this range. Agents working at the same time each count in full.",
      value: agentTimeText(agentTime),
      note: workedText(agentTime.days, done),
      caveat: timeCaveatOf(agentTime),
    },
    {
      id: "completedCost",
      label: "Cost per completed task",
      about: aboutCost(
        "Average agent cost of each task completed in this range.",
        completed.each,
        completed.cost,
      ),
      value: eachText(completed.each, completed.cost),
      compared: [completed.each, previous?.completed.each ?? null],
      note:
        done === 0
          ? "No task completed"
          : `${tasksWords(done, "completed task")}`,
    },
  ];
}

/** The colours of the rows of each card, in the order the board gives them. */
const BY_AUTOMATION = [1, 3, 4, 2, 5];
const BY_WORKER = [1, 2, 3, 4, 5];

const seriesOf = (order: readonly number[], index: number) =>
  order[index % order.length] ?? 1;

function automationRows(shown: SpendShown): AmountRow[] {
  const { byAutomation } = shown.data;
  const most = Math.max(
    0,
    ...byAutomation.map(({ merged }) => merged.each ?? 0),
  );
  return byAutomation.map(({ automation, merged }, index) => ({
    id: automation ?? "",
    name: automation ?? "Manual tasks",
    amount: eachText(merged.each, merged.cost) ?? "not reported",
    share: most === 0 ? 0 : (merged.each ?? 0) / most,
    look: merged.each === null ? "none" : undefined,
    series: seriesOf(BY_AUTOMATION, index),
    to: tasksPlace(shown.factory, merged.tasks),
  }));
}

function workerRows(shown: SpendShown): AmountRow[] {
  const { byWorker } = shown.data;
  const most = Math.max(0, ...byWorker.map(({ each }) => each ?? 0));
  return byWorker.map(({ worker, tasks, cost, each }, index) => ({
    id: worker,
    name: workerName(worker),
    known: worker,
    aside: tasksWords(tasks.length),
    amount: eachText(each, cost) ?? "not reported",
    share: most === 0 ? 0 : (each ?? 0) / most,
    look: each === null ? "none" : undefined,
    series: seriesOf(BY_WORKER, index),
  }));
}

const COLUMNS: readonly FigureColumn[] = [
  { id: "pr", label: "PR", share: 30 },
  { id: "task", label: "Task", share: 24 },
  { id: "model", label: "Model", share: 16 },
  { id: "tokens", label: "Tokens", share: 18 },
  { id: "cost", label: "Cost", end: true, share: 12 },
];

function pullRequestCell(row: ExpensiveData, now: string): FigureCell {
  const { pullRequest, merged } = row;
  if (pullRequest === undefined)
    return { kind: "quiet", text: "No pull request" };
  const { pull = { ...pullRequest, state: merged ? "merged" : "open" } } = row;
  return { kind: "pull", pull: shownPull(pull, now) };
}

function mostCell({ model, models }: ExpensiveData): FigureCell {
  if (model === undefined) return { kind: "quiet", text: "not recorded" };
  return {
    kind: "line",
    mono: modelName(model) === model,
    text: modelName(model),
    known: model,
    aside: models > 1 ? `+${models - 1}` : undefined,
  };
}

const expensiveRow = (factory: string, row: ExpensiveData, now: string) => ({
  id: row.taskId,
  cells: {
    pr: pullRequestCell(row, now),
    task: {
      kind: "title",
      of: titledOf({ ...row, id: row.taskId }),
      to: { kind: "inside", path: taskAddress(factory, row.taskId) },
    },
    model: mostCell(row),
    tokens: { kind: "quiet", text: usageText(row.cost) ?? "not recorded" },
    cost: { kind: "amount", text: amountText(row.cost) },
  } satisfies Record<string, FigureCell>,
});

export function EfficiencyTab({ shown }: { readonly shown: SpendShown }) {
  const { data, factory } = shown;
  const items = headlines(data);
  const weeks = weeksOf(data, ({ merged }) => ({
    value: merged.each,
    said: eachText(merged.each, merged.cost) ?? "none merged",
    count: String(merged.tasks.length),
  }));
  return (
    <>
      {[items.slice(0, ON_THE_BOARD), items.slice(ON_THE_BOARD)].map((row) => (
        <Grid key={row[0]?.id} columns={row.length} gap="medium">
          {row.map((item) => (
            <HeadlineCard key={item.id} item={item} shown={shown} />
          ))}
        </Grid>
      ))}
      <Grid columns={24} gap="medium" wraps>
        <Item span={24}>
          <SpendCard
            own
            title="Cost per merged PR"
            under="Weekly, by the week the task finished in"
            shown={shown}
            action={
              <MetricNote
                text={
                  isLowerBound(data.merged.cost)
                    ? "A lower bound: reported cost only."
                    : "Reported cost."
                }
              />
            }
          >
            <WeekPlot
              title="Cost per merged PR by week"
              kind="line"
              weeks={weeks}
              valued="Cost per merged PR"
              counted="Merged PRs"
              tick={tickText}
              state={stateOf(shown)}
              empty={NO_MERGE}
            />
          </SpendCard>
        </Item>
        <Item span={12}>
          <SpendCard
            title="Cost per merged PR by automation"
            under="Where the work came from"
            shown={shown}
          >
            <AmountRows
              label="Cost per merged PR by automation"
              rows={automationRows(shown)}
              empty={NO_MERGE}
            />
          </SpendCard>
        </Item>
        <Item span={12}>
          <SpendCard
            title="Cost per merged PR by worker"
            under="What each worker's turns reported, for each merged PR"
            shown={shown}
          >
            <AmountRows
              label="Cost per merged PR by worker"
              rows={workerRows(shown)}
              empty={NO_MERGE}
            />
          </SpendCard>
        </Item>
        <Item span={24}>
          <SpendCard
            title="Most expensive tasks"
            under="Finished tasks by reported cost, with the model that reported the most of it"
            shown={shown}
          >
            <FigureTable
              label="Most expensive tasks"
              columns={COLUMNS}
              rows={data.expensive.map((row) =>
                expensiveRow(factory, row, data.now),
              )}
              empty="No task that finished in this range has a cost."
            />
          </SpendCard>
        </Item>
      </Grid>
      <MetricNote text={footnote(data.completed.cost)} />
    </>
  );
}
