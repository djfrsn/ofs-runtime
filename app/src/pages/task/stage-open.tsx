/** A stage of what happened, opened in place: the visit at a glance, and the way to it in depth. */
import { useQuery } from "@tanstack/react-query";
import { modelName } from "../../kit/model-name.ts";
import {
  AttemptLine,
  StageWorkers,
  WorkedFor,
  WorkerLine,
} from "../../kit/stage-list.tsx";
import {
  GlanceLate,
  GlanceLine,
  GlanceTotals,
  StageGlance,
} from "../../kit/stage-open.tsx";
import { useServices } from "../../shell/services.ts";
import { type VisitDepthData, visitQuery } from "./depth-reads.ts";
import { usageText } from "./event-words.ts";
import { taskPlaceAddress } from "./place.ts";
import { blueprintQuery, type TaskData, type VisitData } from "./reads.ts";
import type { Entry } from "./rows.ts";
import { costText } from "./words.ts";

/** The address of the thread of a visit's worker; none for a stage no worker is at. */
export const threadOf = (task: TaskData, n: number | undefined) =>
  n === undefined || task.stageVisits[n - 1]?.worker === undefined
    ? undefined
    : taskPlaceAddress(task.factory.id, task.id, { stage: n });

/** How long a visit's work took: the way to the visit's own page. */
export function Worked(props: {
  readonly entry: Extract<Entry, { kind: "worked" }>;
  readonly task: TaskData;
}) {
  const { entry, task } = props;
  return (
    <WorkedFor
      text={entry.text}
      to={taskPlaceAddress(task.factory.id, task.id, { stage: entry.n })}
    />
  );
}

const plural = (count: number, one: string) =>
  `${count.toLocaleString("en-US")} ${one}${count === 1 ? "" : "s"}`;

/** In words, how a check of a visit went, from what the task's own answer says of it. */
export function checkGlance(check: VisitData["checks"][number]): string {
  const tried =
    check.runs !== undefined && check.runs > 1
      ? ` · tried ${check.runs === 2 ? "twice" : `${check.runs} times`}`
      : "";
  if (!check.passed) return `failed${tried}`;
  return check.failedBefore === true
    ? `passed after failing${check.runs === 2 ? " once" : ""}${tried}`
    : "passed";
}

/** One line of the glance: its words, and what they count, a line each. */
interface Glanced {
  readonly text: string;
  readonly more?: string;
}

/** As many commands as are read at a look, and as much of each. */
const COMMANDS = 5;
const COMMAND_LENGTH = 80;

const cut = (text: string) =>
  text.length > COMMAND_LENGTH ? `${text.slice(0, COMMAND_LENGTH)}…` : text;

/** The requests of a visit in one line: how many were denied, with which behind it. */
function deniedGlance(depth: VisitDepthData): Glanced {
  if (depth.denied === 0)
    return {
      text:
        depth.allowed === 0
          ? "No request needed a decision"
          : `No request was denied · ${depth.allowed.toLocaleString("en-US")} allowed`,
    };
  const shown = depth.permissions
    .filter(({ decision }) => decision === "denied")
    .slice(0, COMMANDS)
    .map((one) =>
      cut(
        one.command === undefined || one.command === ""
          ? one.tool || (one.toolKind ?? "a tool")
          : one.command.replace(/\s+/g, " "),
      ),
    );
  const left = depth.denied - shown.length;
  return {
    text: `${plural(depth.denied, "request")} denied`,
    more: [
      ...shown,
      ...(left > 0
        ? [`${left.toLocaleString("en-US")} more on the stage's page`]
        : []),
    ]
      .map((line, _at, all) => (all.length === 1 ? line : `• ${line}`))
      .join("\n"),
  };
}

/** What the task's own answer says of the visit at once, and what the visit's own read adds. */
function Glance(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly visit: VisitData;
}) {
  const { task, n, visit } = props;
  const { ask } = useServices();
  const factory = task.factory.id;
  // The blueprint is read by the page already: this asks for nothing.
  const { data: blueprint } = useQuery(blueprintQuery(ask, factory));
  const { data: depth, isError } = useQuery(
    visitQuery(ask, factory, task.id, n),
  );
  const most =
    blueprint?.stages.find(({ name }) => name === visit.stage)?.maxVisits ??
    depth?.maxVisits;
  const on = [visit.adapter, visit.model && modelName(visit.model)]
    .filter(Boolean)
    .join(" · ");
  const denied = depth ? deniedGlance(depth) : undefined;
  const totals = [
    plural(visit.turns, "turn"),
    usageText(visit.cost.inputTokens, visit.cost.outputTokens)?.concat(
      " tokens",
    ),
    costText(visit.cost),
  ].filter((part) => part !== undefined);
  return (
    <StageGlance>
      <GlanceLine
        text={[
          on === "" ? undefined : `Ran on ${on}`,
          `visit ${visit.visit}${most === undefined ? "" : ` of ${most}`}`,
        ]
          .filter((part) => part !== undefined)
          .join(" · ")}
      />
      {visit.checks.map((check) => (
        <GlanceLine
          key={check.name}
          mark={check.passed ? "ok" : "fail"}
          code={check.name}
          text={checkGlance(check)}
        />
      ))}
      {denied !== undefined ? (
        <GlanceLine
          mark={denied.more === undefined ? undefined : "lock"}
          text={<GlanceLate>{denied.text}</GlanceLate>}
          more={denied.more}
        />
      ) : depth === null || isError ? (
        <GlanceLine text="Requests and commits: not available" />
      ) : (
        <GlanceLine waiting="Loading the requests of the visit" />
      )}
      <GlanceTotals
        text={
          <>
            {totals.join(" · ")}
            {depth && (
              <GlanceLate>
                {` · ${plural(depth.commits.length, "commit")}`}
              </GlanceLate>
            )}
          </>
        }
        link="Open stage"
        to={taskPlaceAddress(factory, task.id, { stage: n })}
      />
    </StageGlance>
  );
}

/** The workers of a visit, under its stage; the line opens the visit at a glance. */
export function Workers(props: {
  readonly entry: Extract<Entry, { kind: "workers" }>;
  readonly task: TaskData;
  /** It is the newest, or its stage was opened. */
  readonly open: boolean;
}) {
  const { entry, task, open } = props;
  // The attempts say more than the one line of the worker, where there are any to show.
  return (
    <StageWorkers
      text={entry.text}
      open={open}
      more={<Glance task={task} n={entry.n} visit={entry.visit} />}
    >
      {entry.attempts.length === 0
        ? entry.workers.map((worker) => (
            <WorkerLine
              key={worker.name}
              {...worker}
              to={threadOf(task, entry.n)}
            />
          ))
        : entry.attempts.map(({ output, ...attempt }) => (
            <AttemptLine
              key={attempt.attempt}
              {...attempt}
              output={output ? "Show output" : undefined}
            />
          ))}
    </StageWorkers>
  );
}
